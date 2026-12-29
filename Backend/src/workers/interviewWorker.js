import "dotenv/config";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import {
  appendConversationTurn,
  evaluateInterviewTurn,
  generateInterviewReport,
  sanitizeTelemetry,
} from "../services/interviewAI.js";
import {
  buildUnscoredInterviewResult,
  getAnsweredInterviewEntries,
} from "../services/interviewScoring.js";

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export const createWorkerClient = () => {
  const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!process.env.SUPABASE_URL || !secretKey) {
    throw new Error(
      "SUPABASE_URL and SUPABASE_SECRET_KEY (or the legacy SUPABASE_SERVICE_ROLE_KEY) are required to run the interview worker.",
    );
  }
  return createClient(process.env.SUPABASE_URL, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
};

const logJobMetric = async (client, job, startedAt, usage = {}, errorCode = null) => {
  const { error } = await client.from("interview_system_logs").insert({
    interview_id: job.interview_id,
    job_type: job.job_type,
    latency_ms: Math.max(0, Date.now() - startedAt),
    input_tokens: Number(usage.prompt_tokens) || 0,
    output_tokens: Number(usage.completion_tokens) || 0,
    error_code: errorCode,
  });
  if (error) console.error("Interview system metric could not be persisted:", error.message);
};

const loadInterview = async (client, interviewId) => {
  const { data, error } = await client
    .from("interview_sessions")
    .select("id, configuration, questions, status, result, profile, evaluation_rubric, session_state")
    .eq("id", interviewId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("The interview for this background job no longer exists.");
  return data;
};

const completeJob = async (client, job) => {
  const { error } = await client
    .from("interview_jobs")
    .update({ status: "completed", locked_at: null, last_error: null, updated_at: new Date().toISOString() })
    .eq("id", job.id);
  if (error) throw error;
};

const updateReportProgress = async (client, interviewId, progress) => {
  const { data: session, error: sessionError } = await client
    .from("interview_sessions")
    .select("session_state")
    .eq("id", interviewId)
    .single();
  if (sessionError) throw sessionError;

  const sessionState = {
    ...(session.session_state || {}),
    report_progress: {
      ...progress,
      updatedAt: new Date().toISOString(),
    },
  };
  const { error } = await client
    .from("interview_sessions")
    .update({ session_state: sessionState })
    .eq("id", interviewId);
  if (error) throw error;
  return sessionState;
};

const getExpectedReportDurationSeconds = async (client) => {
  const { data, error } = await client
    .from("interview_system_logs")
    .select("latency_ms")
    .eq("job_type", "final_report")
    .is("error_code", null)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) {
    console.warn("Unable to estimate report processing time from previous jobs:", error.message);
    return 30;
  }
  if (!data?.length) return 30;

  const averageMilliseconds = data.reduce((total, item) => total + item.latency_ms, 0) / data.length;
  return Math.max(10, Math.round(averageMilliseconds / 1000));
};

const processTurnEvaluation = async (client, job, interview) => {
  if (typeof job.payload.answer !== "string" || !job.payload.answer.trim()) return;
  const index = Number(job.payload.questionIndex);
  const { evaluation, usage } = await evaluateInterviewTurn({
    question: job.payload.question,
    answer: job.payload.answer,
    rubric: interview.evaluation_rubric,
    telemetry: job.payload.telemetry,
  });
  const score = Math.round((evaluation.accuracy + evaluation.clarity + evaluation.depth + evaluation.confidence) / 4);
  const evaluatedTurn = {
    questionIndex: index,
    question: job.payload.question,
    answer: job.payload.answer,
    durationSeconds: job.payload.durationSeconds,
    telemetry: sanitizeTelemetry(job.payload.telemetry),
    evaluation: {
      ...evaluation,
      score,
      telemetry: sanitizeTelemetry(job.payload.telemetry),
    },
  };
  const { data: latestSession, error: latestError } = await client
    .from("interview_sessions")
    .select("session_state")
    .eq("id", interview.id)
    .single();
  if (latestError) throw latestError;
  let updatedState = appendConversationTurn(latestSession.session_state || interview.session_state, evaluatedTurn);
  updatedState.turn_evaluations = [
    ...(updatedState.turn_evaluations || []).filter((item) => item.questionIndex !== index),
    evaluatedTurn.evaluation,
  ].sort((left, right) => left.questionIndex - right.questionIndex);
  const currentDifficulty = updatedState.difficulty_level;
  if (score >= 75) {
    updatedState.difficulty_level = currentDifficulty === "easy" ? "medium" : "hard";
  } else if (score < 45) {
    updatedState.difficulty_level = currentDifficulty === "hard" ? "medium" : "easy";
  }
  const { error } = await client
    .from("interview_sessions")
    .update({ session_state: updatedState })
    .eq("id", interview.id);
  if (error) throw error;
  await logJobMetric(client, job, job.startedAt, usage);
};

const processFinalReport = async (client, job, interview) => {
  const expectedDurationSeconds = await getExpectedReportDurationSeconds(client);
  await updateReportProgress(client, interview.id, {
    phase: "loading_answers",
    percent: 12,
    expectedDurationSeconds,
  });
  const { data: answers, error: answersError } = await client
    .from("interview_answers")
    .select("question_index, answer, duration_seconds")
    .eq("interview_id", interview.id)
    .order("question_index");
  if (answersError) throw answersError;
  const answerByIndex = new Map((answers || []).map((answer) => [answer.question_index, answer]));
  const reportAnswers = interview.questions.map((question, index) => ({
    question,
    answer: answerByIndex.get(index)?.answer || "",
    durationSeconds: answerByIndex.get(index)?.duration_seconds || 0,
  }));
  const answeredEntries = getAnsweredInterviewEntries(
    interview.questions,
    (answers || []).map((answer) => ({
      ...answer,
      answer: reportAnswers[answer.question_index]?.answer || "",
    })),
  );
  if (!answeredEntries.length) {
    const result = buildUnscoredInterviewResult({
      ...(interview.result || {}),
      answers: reportAnswers,
      answeredQuestions: 0,
      totalQuestions: interview.questions.length,
    });
    const sessionState = await updateReportProgress(client, interview.id, {
      phase: "insufficient_answers",
      percent: 100,
      expectedDurationSeconds,
    });
    const { error: updateError } = await client
      .from("interview_sessions")
      .update({ status: "completed", result, session_state: sessionState, processing_error: null })
      .eq("id", interview.id)
      .eq("status", "processing");
    if (updateError) throw updateError;
    await logJobMetric(client, job, job.startedAt);
    return result;
  }
  const answeredIndexes = new Set(answeredEntries.map((entry) => entry.questionIndex));
  const reportState = {
    ...(interview.session_state || {}),
    turn_evaluations: (interview.session_state?.turn_evaluations || [])
      .filter((evaluation) => answeredIndexes.has(evaluation.questionIndex)),
  };
  await updateReportProgress(client, interview.id, {
    phase: "generating_report",
    percent: 28,
    expectedDurationSeconds,
  });
  const { report, usage } = await generateInterviewReport({
    configuration: interview.configuration,
    questions: answeredEntries.map((entry) => entry.question),
    answers: answeredEntries.map(({ questionIndex, ...entry }) => entry),
    state: reportState,
    telemetry: job.payload,
  });
  await updateReportProgress(client, interview.id, {
    phase: "saving_report",
    percent: 92,
    expectedDurationSeconds,
  });
  let answeredReviewIndex = 0;
  const questionReviews = reportAnswers.map((answer) => {
    if (!answer.answer.trim()) {
      return {
        question: answer.question,
        answer: "",
        whatWentWell: "No answer was recorded; this question was not scored.",
        missedPoints: [],
        idealSampleAnswer: "No sample answer was generated for an unanswered question.",
      };
    }
    return {
      ...report.questionReviews[answeredReviewIndex++],
      question: answer.question,
      answer: answer.answer,
    };
  });
  const result = {
    ...interview.result,
    ...report,
    answers: reportAnswers,
    questionReviews,
    answeredQuestions: answeredEntries.length,
    totalQuestions: interview.questions.length,
    score: report.overallScore,
    reportStatus: "complete",
    turnEvaluations: reportState.turn_evaluations,
  };
  const sessionState = await updateReportProgress(client, interview.id, {
    phase: "completed",
    percent: 100,
    expectedDurationSeconds,
  });
  const { error: updateError } = await client
    .from("interview_sessions")
    .update({ status: "completed", result, session_state: sessionState, processing_error: null })
    .eq("id", interview.id)
    .eq("status", "processing");
  if (updateError) throw updateError;
  await logJobMetric(client, job, job.startedAt, usage);
  return result;
};

const failJob = async (client, job, error) => {
  const terminal = job.attempts >= job.max_attempts;
  const safeMessage = String(error?.message || "Background interview job failed.").slice(0, 500);
  const { error: updateError } = await client.from("interview_jobs").update({
    status: terminal ? "failed" : "queued",
    available_at: new Date(Date.now() + Math.min(60000, 1000 * (2 ** job.attempts))).toISOString(),
    locked_at: null,
    last_error: safeMessage,
    updated_at: new Date().toISOString(),
  }).eq("id", job.id);
  if (updateError) console.error("Unable to record failed interview job:", updateError.message);
  if (terminal && job.job_type === "final_report") {
    const { error: sessionError } = await client
      .from("interview_sessions")
      .update({ status: "failed", processing_error: safeMessage })
      .eq("id", job.interview_id)
      .eq("status", "processing");
    if (sessionError) console.error("Unable to record report processing failure:", sessionError.message);
  }
};

export const runInterviewWorker = async ({ client = createWorkerClient(), pollIntervalMs = 1200 } = {}) => {
  let stopping = false;
  const stop = () => { stopping = true; };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.info("Interview background worker started.");

  while (!stopping) {
    const { data: jobs, error } = await client.rpc("claim_interview_job");
    if (error) throw error;
    const job = jobs?.[0];
    if (!job) {
      await sleep(pollIntervalMs);
      continue;
    }

    job.startedAt = Date.now();
    try {
      const interview = await loadInterview(client, job.interview_id);
      if (job.job_type === "evaluate_turn") {
        await processTurnEvaluation(client, job, interview);
        await completeJob(client, job);
      } else if (job.job_type === "final_report") {
        await processFinalReport(client, job, interview);
        await completeJob(client, job);
      } else {
        throw new Error(`Unsupported interview job type: ${job.job_type}`);
      }
    } catch (error) {
      console.error(`Interview job ${job.id} failed:`, error);
      await logJobMetric(client, job, job.startedAt, {}, error.code || "INTERVIEW_JOB_FAILED");
      await failJob(client, job, error);
    }
  }
  process.removeListener("SIGINT", stop);
  process.removeListener("SIGTERM", stop);
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runInterviewWorker().catch((error) => {
    console.error("Interview worker stopped:", error);
    process.exitCode = 1;
  });
}
