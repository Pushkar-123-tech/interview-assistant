import { randomUUID } from "node:crypto";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "../utils/supabase.js";
import {
  appendConversationTurn,
  buildInitialInterviewState,
  chunkKnowledgeText,
  embedTextsWithUsage,
  extractResumeText,
  generateAdaptiveQuestion,
  prepareInterviewProfile,
  sanitizeTelemetry,
} from "../services/interviewAI.js";
import {
  buildUnscoredInterviewResult,
  hasSubstantiveAnswer,
} from "../services/interviewScoring.js";

const setupMessage =
  "Interview storage is not initialized. Run Backend/sql/interviews.sql and Backend/sql/adaptive_interviews.sql in your Supabase SQL Editor, then retry.";

const isMissingTable = (error) =>
  error?.code === "PGRST204" ||
  error?.code === "PGRST205" ||
  error?.code === "PGRST202" ||
  /could not find the table ['"]?public\.(interview_sessions|interview_answers|interview_knowledge_chunks|interview_jobs)/i.test(error?.message || "");

const getAuthenticatedClient = async (req) => {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    return { error: { status: 401, message: "Sign in to access your interviews." } };
  }

  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      return { error: { status: 401, message: "Your session is invalid. Please sign in again." } };
    }

    return {
      userId: data.user.id,
      client: createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
      }),
    };
  } catch (error) {
    console.error("Interview authentication failed:", error);
    return { error: { status: 500, message: "Unable to verify your session." } };
  }
};

const getInterviewDeletionClient = (authenticatedClient) => {
  const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secretKey) return authenticatedClient;

  return createClient(process.env.SUPABASE_URL, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
};

const replyWithDatabaseError = (res, error, action) => {
  console.error(`Interview ${action} failed:`, error);
  if (isMissingTable(error)) {
    return res.status(503).json({ success: false, message: setupMessage });
  }
  return res.status(500).json({ success: false, message: `Unable to ${action} interview data.` });
};

const getSession = async (client, userId, interviewId) => client
  .from("interview_sessions")
  .select("id, user_id, configuration, questions, status, result, profile, evaluation_rubric, session_state, processing_error, started_at, completed_at, created_at, duration_seconds")
  .eq("id", interviewId)
  .eq("user_id", userId)
  .maybeSingle();

const logInterviewMetric = async (client, interviewId, jobType, latencyMs, usage = {}, errorCode = null) => {
  const { error } = await client.rpc("log_interview_metric", {
    p_interview_id: interviewId,
    p_job_type: jobType,
    p_latency_ms: Math.max(0, latencyMs),
    p_input_tokens: Number(usage.prompt_tokens || usage.total_tokens) || 0,
    p_output_tokens: Number(usage.completion_tokens) || 0,
    p_error_code: errorCode,
  });
  if (error) console.error("Interview system metric could not be persisted:", error.message);
};

const countWords = (text) => text.trim().split(/\s+/).filter(Boolean).length;

export const buildResult = (questions, answers, startedAt, completedAt) => {
  const answerByIndex = new Map(answers.map((answer) => [answer.question_index, answer]));
  const answered = questions.map((question, index) => {
    const answer = answerByIndex.get(index);
    const text = answer?.answer?.trim() || "";
    return {
      question,
      answer: text,
      durationSeconds: Number(answer?.duration_seconds || 0),
      wordCount: text ? countWords(text) : 0,
    };
  });
  const answeredQuestions = answered.filter((answer) => answer.wordCount > 0);
  const totalWords = answered.reduce((total, answer) => total + answer.wordCount, 0);
  const averageWordsPerAnswer = answeredQuestions.length
    ? Math.round(totalWords / answeredQuestions.length)
    : 0;
  const timedAnswers = answeredQuestions.filter((answer) => answer.durationSeconds > 0);
  const averageResponseSeconds = timedAnswers.length
    ? Math.round(timedAnswers.reduce((total, answer) => total + answer.durationSeconds, 0) / timedAnswers.length)
    : null;
  const averageWordsPerMinute = timedAnswers.length
    ? Math.round(
      timedAnswers.reduce(
        (total, answer) => total + answer.wordCount / (answer.durationSeconds / 60),
        0,
      ) / timedAnswers.length,
    )
    : null;
  const completionRate = questions.length
    ? Math.round((answeredQuestions.length / questions.length) * 100)
    : 0;
  const answerDepth = Math.min(100, averageWordsPerAnswer);
  const score = answeredQuestions.length
    ? Math.round((completionRate + answerDepth) / 2)
    : null;

  return {
    score,
    answeredQuestions: answeredQuestions.length,
    totalQuestions: questions.length,
    totalWords,
    averageWordsPerAnswer,
    averageResponseSeconds,
    averageWordsPerMinute,
    completionRate,
    answerDepth,
    answers: answered,
    durationSeconds: Math.max(0, Math.round((completedAt - new Date(startedAt).getTime()) / 1000)),
  };
};

export const createInterview = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  const {
    configuration,
    questions,
    enableQuestionApi = true,
  } = req.body || {};
  if (!configuration || typeof configuration !== "object" || Array.isArray(configuration)) {
    return res.status(400).json({ success: false, message: "Interview configuration is required." });
  }
  const role = typeof configuration?.role === "string" ? configuration.role.trim() : "";
  const durationMinutes = Number(configuration.duration);
  const questionCount = Number(configuration.questions);
  if (!role || role.length > 120 || !Array.isArray(questions) || questions.length < 1 || questions.length > 20 ||
      questions.some((question) => typeof question !== "string" || !question.trim() || question.length > 500) ||
      (typeof configuration.jobDescription === "string" && configuration.jobDescription.length > 10000) ||
      typeof enableQuestionApi !== "boolean" ||
      ![15, 20, 30, 45].includes(durationMinutes) ||
      (Number.isFinite(questionCount) && questionCount !== questions.length) ||
      (configuration.type && !["Technical", "HR", "Behavioral", "Mixed"].includes(configuration.type))) {
    return res.status(400).json({ success: false, message: "A role and 1–20 valid interview questions are required." });
  }

  const resume = configuration.resume && typeof configuration.resume === "object"
    ? {
      name: typeof configuration.resume.fileName === "string"
        ? configuration.resume.fileName.slice(0, 255)
        : typeof configuration.resume.name === "string"
          ? configuration.resume.name.slice(0, 255)
          : "",
      size: Math.min(10 * 1024 * 1024, Math.max(0, Number(configuration.resume.size) || 0)),
      type: typeof configuration.resume.type === "string" ? configuration.resume.type.slice(0, 120) : "",
      storagePath: typeof configuration.resume.storagePath === "string" &&
        configuration.resume.storagePath.startsWith(`${userId}/`)
        ? configuration.resume.storagePath
        : null,
    }
    : null;
  const savedConfiguration = {
    role,
    type: typeof configuration.type === "string" ? configuration.type.slice(0, 40) : "Mixed",
    experience: typeof configuration.experience === "string" ? configuration.experience.slice(0, 40) : "",
    difficulty: typeof configuration.difficulty === "string" ? configuration.difficulty.slice(0, 40) : "",
    durationMinutes,
    questionCount: questions.length,
    useResume: Boolean(configuration.useResume),
    useJobDescription: Boolean(configuration.useJobDescription),
    voiceInterview: Boolean(configuration.voiceInterview),
    cameraAnalysis: Boolean(configuration.cameraAnalysis),
    enableQuestionApi,
    jobDescription: configuration.useJobDescription && typeof configuration.jobDescription === "string"
      ? configuration.jobDescription.trim()
      : "",
    resume,
  };

  try {
    let resumeText = "";
    if (enableQuestionApi && savedConfiguration.useResume && resume?.storagePath) {
      const { data: resumeFile, error: downloadError } = await client.storage
        .from("interview-resumes")
        .download(resume.storagePath);
      if (downloadError) return replyWithDatabaseError(res, downloadError, "load");
      resumeText = await extractResumeText(
        Buffer.from(await resumeFile.arrayBuffer()),
        resume.name,
      );
    }

    const profileStartedAt = Date.now();
    const profileAndRubric = enableQuestionApi
      ? await prepareInterviewProfile({
        role,
        domain: savedConfiguration.type,
        experience: savedConfiguration.experience,
        resumeText,
        jobDescription: savedConfiguration.useJobDescription ? savedConfiguration.jobDescription : "",
      })
      : {
        profile: {
          skills: [],
          projects: [],
          experienceLevel: savedConfiguration.experience || "Unspecified",
          potentialWeakAreas: [],
        },
        pendingTopics: questions.map((question, index) =>
          `Question ${index + 1}: ${question.slice(0, 100)}`),
        rubric: [
          "Technical Depth",
          "System Design",
          "Problem Solving",
          "Communication",
          "Confidence",
        ].map((category) => ({
          category,
          criteria: ["Role relevance", "Clear reasoning"],
        })),
        usage: {},
      };
    const knowledgeChunks = enableQuestionApi
      ? chunkKnowledgeText([
        resumeText && { source: "resume", text: resumeText },
        savedConfiguration.useJobDescription && savedConfiguration.jobDescription && {
          source: "job_description",
          text: savedConfiguration.jobDescription,
        },
        {
          source: "domain",
          text: [
            `Role: ${role}`,
            `Interview domain: ${savedConfiguration.type}`,
            `Focus topics: ${profileAndRubric.pendingTopics.join("; ")}`,
            `Evaluation rubric: ${profileAndRubric.rubric.map((item) =>
              `${item.category}: ${item.criteria.join(", ")}`).join("; ")}`,
          ].join("\n"),
        },
      ].filter(Boolean))
      : [];
    let embeddings = [];
    let embeddingUsage = {};
    let embeddingStartedAt = Date.now();
    if (enableQuestionApi) {
      embeddingStartedAt = Date.now();
      const embeddingResult = await embedTextsWithUsage(
        knowledgeChunks.map((chunk) => chunk.content),
      );
      embeddings = embeddingResult.vectors;
      embeddingUsage = embeddingResult.usage;
    }
    const sessionState = buildInitialInterviewState({
      sessionId: randomUUID(),
      domain: savedConfiguration.type,
      difficulty: savedConfiguration.difficulty,
      topics: profileAndRubric.pendingTopics,
      durationMinutes,
      maxQuestions: questions.length,
    });

    const { data, error } = await client
      .from("interview_sessions")
      .insert({
        id: sessionState.session_id,
        user_id: userId,
        configuration: savedConfiguration,
        questions: questions.map((question) => question.trim()),
        profile: profileAndRubric.profile,
        evaluation_rubric: profileAndRubric.rubric,
        session_state: sessionState,
      })
      .select("id, started_at")
      .single();

    if (error) return replyWithDatabaseError(res, error, "create");

    if (knowledgeChunks.length) {
      const { error: indexError } = await client
        .from("interview_knowledge_chunks")
        .insert(knowledgeChunks.map((chunk, index) => ({
          interview_id: data.id,
          user_id: userId,
          source: chunk.source,
          content: chunk.content,
          embedding: embeddings[index],
        })));
      if (indexError) return replyWithDatabaseError(res, indexError, "index");
      await logInterviewMetric(client, data.id, "pre_interview_profile",
        Date.now() - profileStartedAt, profileAndRubric.usage);
      await logInterviewMetric(client, data.id, "knowledge_index",
        Date.now() - embeddingStartedAt, {
          prompt_tokens: embeddingUsage.prompt_tokens || embeddingUsage.total_tokens,
        });
    }

    return res.status(201).json({ success: true, interview: data });
  } catch (error) {
    console.error("Interview preparation failed:", error);
    return res.status(error.status === 429 ? 429 : 503).json({
      success: false,
      message: error.message || "Unable to prepare this interview. Check the AI provider configuration and retry.",
    });
  }
};

export const uploadInterviewResume = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }
  if (!req.file) {
    return res.status(400).json({ success: false, message: "Choose a resume file to upload." });
  }

  const extension = path.extname(req.file.originalname).toLowerCase();
  const contentTypes = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  };
  if (!contentTypes[extension]) {
    return res.status(400).json({ success: false, message: "Only PDF and DOCX resumes are supported." });
  }

  const storagePath = `${userId}/${randomUUID()}${extension}`;
  try {
    const { error } = await client.storage
      .from("interview-resumes")
      .upload(storagePath, req.file.buffer, {
        contentType: contentTypes[extension],
        upsert: false,
      });

    if (error) {
      console.error("Interview resume upload failed:", error);
      if (error.message?.includes("Bucket not found")) {
        return res.status(503).json({
          success: false,
          message: "The private interview-resumes storage bucket is missing. Run Backend/sql/interviews.sql in Supabase, then retry.",
        });
      }
      return res.status(500).json({ success: false, message: "Unable to save the uploaded resume." });
    }

    return res.status(201).json({
      success: true,
      resume: {
        storagePath,
        fileName: req.file.originalname,
        size: req.file.size,
        type: contentTypes[extension],
      },
    });
  } catch (error) {
    console.error("Interview resume upload failed:", error);
    return res.status(500).json({ success: false, message: "Unable to save the uploaded resume." });
  }
};

export const saveInterviewAnswer = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  const {
    questionIndex,
    answer,
    durationSeconds = 0,
    evaluateAnswer = true,
  } = req.body || {};
  if (!Number.isInteger(questionIndex) || questionIndex < 0 || typeof answer !== "string" || answer.length > 20000 ||
      !Number.isFinite(durationSeconds) || durationSeconds < 0 || durationSeconds > 3600 ||
      typeof evaluateAnswer !== "boolean") {
    return res.status(400).json({ success: false, message: "The answer or response duration is invalid." });
  }

  try {
    const { data: interview, error: sessionError } = await getSession(client, userId, req.params.id);
    if (sessionError) return replyWithDatabaseError(res, sessionError, "load");
    if (!interview) return res.status(404).json({ success: false, message: "Interview not found." });
    if (interview.status !== "in_progress") {
      return res.status(409).json({ success: false, message: "This interview has already been completed." });
    }
    if (questionIndex >= interview.questions.length) {
      return res.status(400).json({ success: false, message: "The question index is outside this interview." });
    }

    const { data, error } = await client
      .from("interview_answers")
      .upsert({
        interview_id: interview.id,
        question_index: questionIndex,
        answer: answer.trim(),
        duration_seconds: durationSeconds,
        updated_at: new Date().toISOString(),
      }, { onConflict: "interview_id,question_index" })
      .select("question_index, answer, duration_seconds, updated_at")
      .single();

    if (error) return replyWithDatabaseError(res, error, "save");

    if (evaluateAnswer && answer.trim()) {
      const { error: jobError } = await client.rpc("enqueue_interview_job", {
        p_interview_id: interview.id,
        p_job_type: "evaluate_turn",
        p_dedupe_key: String(questionIndex),
        p_payload: {
          questionIndex,
          question: interview.questions[questionIndex],
          answer: answer.trim(),
          durationSeconds,
          telemetry: sanitizeTelemetry(req.body?.telemetry || {}),
        },
      });
      if (jobError) return replyWithDatabaseError(res, jobError, "queue evaluation for");
    }

    return res.json({ success: true, answer: data });
  } catch (error) {
    return replyWithDatabaseError(res, error, "save");
  }
};

export const getNextInterviewQuestion = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  const {
    questionIndex,
    answer,
    telemetry = {},
    previewOnly = false,
    draftQuestion,
  } = req.body || {};
  if (!Number.isInteger(questionIndex) || typeof answer !== "string" ||
      answer.length > 20000 || !telemetry || typeof telemetry !== "object" || Array.isArray(telemetry) ||
      typeof previewOnly !== "boolean" ||
      (draftQuestion !== undefined && (typeof draftQuestion !== "string" || draftQuestion.length > 500)) ||
      (previewOnly && answer.trim().split(/\s+/).filter(Boolean).length < 8)) {
    return res.status(400).json({ success: false, message: "The answer turn is invalid." });
  }

  const generationStartedAt = Date.now();
  let sessionId = null;
  try {
    const { data: interview, error } = await getSession(client, userId, req.params.id);
    if (error) return replyWithDatabaseError(res, error, "load");
    if (!interview) return res.status(404).json({ success: false, message: "Interview not found." });
    if (interview.status !== "in_progress") {
      return res.status(409).json({ success: false, message: "This interview is no longer active." });
    }

    const state = interview.session_state;
    sessionId = interview.id;
    const nextIndex = questionIndex + 1;
    if (!state || !Number.isInteger(state.max_questions) ||
        questionIndex < 0 || questionIndex !== state.question_count - 1 ||
        questionIndex >= interview.questions.length) {
      return res.status(409).json({ success: false, message: "The interview turn is out of sequence." });
    }
    const elapsedMinutes = state?.start_time
      ? (Date.now() - new Date(state.start_time).getTime()) / 60000
      : 0;
    if (nextIndex >= state.max_questions ||
        state.question_count >= state.max_questions ||
        elapsedMinutes >= state.max_duration_minutes) {
      return res.json({
        success: true,
        finished: true,
        closingStatement: "Thank you for your time today. Your interview is complete, and I am preparing your personalized feedback now.",
      });
    }

    const { vectors: [queryEmbedding], usage: queryUsage } = await embedTextsWithUsage([
      `${interview.questions[questionIndex]}\n${answer}`,
    ], "RETRIEVAL_QUERY");
    const { data: chunks, error: retrievalError } = await client.rpc(
      "match_interview_knowledge_chunks",
      {
        p_interview_id: interview.id,
        p_embedding: queryEmbedding,
        p_limit: 3,
      },
    );
    if (retrievalError) return replyWithDatabaseError(res, retrievalError, "retrieve interview context for");

    const nextTurn = await generateAdaptiveQuestion({
      answer,
      currentQuestion: interview.questions[questionIndex],
      state,
      profile: interview.profile,
      rubric: interview.evaluation_rubric,
      chunks: chunks || [],
      telemetry,
      draftQuestion,
    });
    if (previewOnly) {
      await logInterviewMetric(client, interview.id, "fast_path_question_preview",
        Date.now() - generationStartedAt, {
          prompt_tokens: (Number(queryUsage.prompt_tokens) || 0) + (Number(nextTurn.usage.prompt_tokens) || 0),
          completion_tokens: nextTurn.usage.completion_tokens,
        });
      return res.json({
        success: true,
        preview: true,
        question: nextTurn.question,
        decision: nextTurn.decision,
        difficulty: nextTurn.difficulty,
      });
    }

    const topics = [...state.pending_topics];
    if (nextTurn.topic && !topics.includes(nextTurn.topic)) topics.push(nextTurn.topic);
    const coveredTopics = ["SWITCH_TOPIC", "STEP_UP"].includes(nextTurn.decision)
      ? [...new Set([...state.covered_topics, state.current_topic].filter(Boolean))]
      : state.covered_topics;
    const nextState = {
      ...state,
      difficulty_level: nextTurn.difficulty,
      covered_topics: coveredTopics,
      pending_topics: topics.filter((topic) => topic !== nextTurn.topic),
      current_followup_depth: nextTurn.decision === "FOLLOW_UP"
        ? Math.min(2, state.current_followup_depth + 1)
        : 0,
      current_topic: nextTurn.topic,
      question_count: nextIndex + 1,
    };
    const updatedState = appendConversationTurn(nextState, {
      questionIndex,
      question: interview.questions[questionIndex],
      answer: answer.trim(),
      telemetry: sanitizeTelemetry(telemetry),
    });
    const updatedQuestions = [...interview.questions];
    updatedQuestions[nextIndex] = nextTurn.question;
    const { error: updateError } = await client
      .from("interview_sessions")
      .update({ questions: updatedQuestions, session_state: updatedState })
      .eq("id", interview.id)
      .eq("user_id", userId);
    if (updateError) return replyWithDatabaseError(res, updateError, "save next question for");
    await logInterviewMetric(client, interview.id, "fast_path_question",
      Date.now() - generationStartedAt, {
        prompt_tokens: (Number(queryUsage.prompt_tokens) || 0) + (Number(nextTurn.usage.prompt_tokens) || 0),
        completion_tokens: nextTurn.usage.completion_tokens,
      });

    return res.json({
      success: true,
      question: nextTurn.question,
      questionIndex: nextIndex,
      decision: nextTurn.decision,
      difficulty: nextTurn.difficulty,
      sessionState: updatedState,
    });
  } catch (error) {
    console.error("Adaptive question generation failed:", error);
    if (sessionId) {
      await logInterviewMetric(client, sessionId, "fast_path_question",
        Date.now() - generationStartedAt, {}, "AI_FAST_PATH_FAILED");
    }
    return res.status(error.status === 429 ? 429 : 503).json({
      success: false,
      message: error.message || "Unable to generate the next interview question.",
    });
  }
};

export const completeInterview = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  const { generateReport = true } = req.body || {};
  if (typeof generateReport !== "boolean") {
    return res.status(400).json({ success: false, message: "Report generation option is invalid." });
  }

  try {
    const { data: interview, error: sessionError } = await getSession(client, userId, req.params.id);
    if (sessionError) return replyWithDatabaseError(res, sessionError, "load");
    if (!interview) return res.status(404).json({ success: false, message: "Interview not found." });
    if (interview.status === "completed") {
      return res.json({ success: true, result: interview.result });
    }
    if (interview.status === "processing") {
      if (!generateReport) {
        return res.status(409).json({
          success: false,
          message: "The report is already being processed and cannot be skipped.",
        });
      }
      const { error: jobError } = await client.rpc("enqueue_interview_job", {
        p_interview_id: interview.id,
        p_job_type: "final_report",
        p_dedupe_key: "final",
        p_payload: {
          cameraMetrics: interview.result?.cameraMetrics || null,
          audioMetrics: interview.result?.audioMetrics || null,
        },
      });
      if (jobError) return replyWithDatabaseError(res, jobError, "queue final report for");
      return res.json({ success: true, status: "processing", result: interview.result });
    }

    const { data: answers, error: answersError } = await client
      .from("interview_answers")
      .select("question_index, answer, duration_seconds")
      .eq("interview_id", interview.id);
    if (answersError) return replyWithDatabaseError(res, answersError, "load");

    const completedAt = Date.now();
    let result = buildResult(interview.questions, answers || [], interview.started_at, completedAt);
    result.reportSkipped = !generateReport;
    const shouldGenerateReport = generateReport && hasSubstantiveAnswer(result.answers);
    if (!hasSubstantiveAnswer(result.answers)) {
      result = buildUnscoredInterviewResult(result);
      result.reportSkipped = !generateReport;
    }
    const cameraMetrics = req.body?.cameraMetrics;
    if (cameraMetrics && Number.isInteger(cameraMetrics.sampleCount) && cameraMetrics.sampleCount > 0) {
      const cameraFacingEstimate = cameraMetrics.averageCameraFacingEstimate;
      const headStability = cameraMetrics.averageHeadStability;
      const facialEngagement = cameraMetrics.averageFacialEngagement;
      result.cameraMetrics = {
        sampleCount: Math.min(cameraMetrics.sampleCount, 1000000),
        faceVisiblePercent: Math.min(100, Math.max(0, Math.round(Number(cameraMetrics.faceVisiblePercent) || 0))),
        averageCameraFacingEstimate: typeof cameraFacingEstimate === "number" && Number.isFinite(cameraFacingEstimate)
          ? Math.min(100, Math.max(0, Math.round(cameraFacingEstimate)))
          : null,
        averageHeadStability: typeof headStability === "number" && Number.isFinite(headStability)
          ? Math.min(100, Math.max(0, Math.round(headStability)))
          : null,
        averageFacialEngagement: typeof facialEngagement === "number" && Number.isFinite(facialEngagement)
          ? Math.min(100, Math.max(0, Math.round(facialEngagement)))
          : null,
        averageHeadMovement: Number.isFinite(cameraMetrics.averageHeadMovement)
          ? Math.min(100, Math.max(0, Math.round(cameraMetrics.averageHeadMovement * 10) / 10))
          : null,
        behavioralStressIndicator: Number.isFinite(cameraMetrics.behavioralStressIndicator)
          ? Math.min(100, Math.max(0, Math.round(cameraMetrics.behavioralStressIndicator)))
          : null,
        lookingAwayPercent: Math.min(100, Math.max(0, Math.round(Number(cameraMetrics.lookingAwayPercent) || 0))),
        blinkCount: Math.max(0, Math.round(Number(cameraMetrics.blinkCount) || 0)),
        blinkRatePerMinute: Math.max(0, Math.round((Number(cameraMetrics.blinkRatePerMinute) || 0) * 10) / 10),
        phoneDetectionAvailable: cameraMetrics.phoneDetectionAvailable === true,
        phoneWarningCount: Math.min(2, Math.max(0, Math.round(Number(cameraMetrics.phoneWarningCount) || 0))),
      };
    }

    const audioMetrics = req.body?.audioMetrics;
    if (audioMetrics && Number.isFinite(audioMetrics.speakingSeconds) && Number.isFinite(audioMetrics.longPauses)) {
      result.audioMetrics = {
        speakingSeconds: Math.max(0, Math.round(audioMetrics.speakingSeconds)),
        longPauses: Math.max(0, Math.round(audioMetrics.longPauses)),
      };
    }

    const { error: updateError } = await client
      .from("interview_sessions")
      .update({
        status: shouldGenerateReport ? "processing" : "completed",
        result,
        session_state: {
          ...(interview.session_state || {}),
          report_progress: {
            phase: shouldGenerateReport
              ? "queued"
              : result.reportStatus === "insufficient_answers" ? "insufficient_answers" : "skipped",
            percent: shouldGenerateReport ? 5 : 100,
            expectedDurationSeconds: 30,
            updatedAt: new Date(completedAt).toISOString(),
          },
        },
        completed_at: new Date(completedAt).toISOString(),
        duration_seconds: result.durationSeconds,
      })
      .eq("id", interview.id)
      .eq("user_id", userId);

    if (updateError) return replyWithDatabaseError(res, updateError, "complete");
    if (!shouldGenerateReport) {
      return res.json({ success: true, status: "completed", result });
    }
    const { error: jobError } = await client.rpc("enqueue_interview_job", {
      p_interview_id: interview.id,
      p_job_type: "final_report",
      p_dedupe_key: "final",
      p_payload: { cameraMetrics: result.cameraMetrics || null, audioMetrics: result.audioMetrics || null },
    });
    if (jobError) return replyWithDatabaseError(res, jobError, "queue final report for");
    return res.json({ success: true, status: "processing", result });
  } catch (error) {
    return replyWithDatabaseError(res, error, "complete");
  }
};

export const getInterviewResult = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  try {
    const { data: interview, error } = await getSession(client, userId, req.params.id);
    if (error) return replyWithDatabaseError(res, error, "load");
    if (!interview) return res.status(404).json({ success: false, message: "Interview not found." });

    const { data: answers, error: answersError } = await client
      .from("interview_answers")
      .select("question_index, answer, duration_seconds, updated_at")
      .eq("interview_id", interview.id)
      .order("question_index");
    if (answersError) return replyWithDatabaseError(res, answersError, "load");

    return res.json({ success: true, interview, answers: answers || [] });
  } catch (error) {
    return replyWithDatabaseError(res, error, "load");
  }
};

export const getInterviewDashboardSummary = async (req, res) => {
  const { client, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  try {
    const { data, error } = await client.rpc("get_interview_dashboard_summary");
    if (error) return replyWithDatabaseError(res, error, "load");

    const practiceDays = Array.isArray(data.practiceDays) ? data.practiceDays : [];
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    let streak = 0;
    let expectedDay = practiceDays[0] === today ? today : yesterday;
    for (const day of practiceDays) {
      if (day !== expectedDay) break;
      streak += 1;
      expectedDay = new Date(`${day}T00:00:00.000Z`);
      expectedDay.setUTCDate(expectedDay.getUTCDate() - 1);
      expectedDay = expectedDay.toISOString().slice(0, 10);
    }

    return res.json({
      success: true,
      summary: {
        totalInterviews: Number(data.totalInterviews || 0),
        averageScore: data.averageScore == null ? null : Number(data.averageScore),
        scoredInterviewCount: Number(data.scoredInterviewCount || 0),
        completedThisWeek: Number(data.completedThisWeek || 0),
        practiceStreak: streak,
        categoryPerformance: Array.isArray(data.categoryPerformance) ? data.categoryPerformance : [],
        recentInterviews: Array.isArray(data.recentInterviews) ? data.recentInterviews : [],
      },
    });
  } catch (error) {
    return replyWithDatabaseError(res, error, "load");
  }
};

export const getInterviewHistory = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0) {
    return res.status(400).json({ success: false, message: "Invalid interview history page." });
  }

  try {
    const { data, count, error } = await client
      .from("interview_sessions")
      .select("id, configuration, result, status, completed_at, started_at, created_at, duration_seconds", { count: "exact" })
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) return replyWithDatabaseError(res, error, "load");

    const interviews = (data || []).map((interview) => {
      const configuration = interview.configuration || {};
      const result = interview.result || {};
      const scoreValue = result.overallScore ??
        (result.reportSkipped === true || Array.isArray(result.categoryBreakdown)
          ? result.score
          : null);
      const score = scoreValue == null ? null : Number(scoreValue);
      return {
        id: interview.id,
        status: interview.status,
        title: typeof configuration.displayName === "string" ? configuration.displayName : "",
        role: configuration.role || "Mock interview",
        type: configuration.type || "Mixed",
        reportSkipped: result.reportSkipped === true,
        completedAt: interview.completed_at || interview.started_at || interview.created_at,
        score: Number.isFinite(score) && score >= 0 && score <= 100 ? score : null,
        durationSeconds: interview.duration_seconds,
        answeredQuestions: result.answeredQuestions ?? null,
        totalQuestions: result.totalQuestions ?? null,
        completionRate: result.completionRate ?? null,
        averageWordsPerAnswer: result.averageWordsPerAnswer ?? null,
      };
    });

    return res.json({ success: true, interviews, total: count ?? 0 });
  } catch (error) {
    return replyWithDatabaseError(res, error, "load");
  }
};

export const renameInterview = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  const displayName = typeof req.body?.displayName === "string"
    ? req.body.displayName.trim()
    : "";
  if (!displayName || displayName.length > 80) {
    return res.status(400).json({ success: false, message: "Interview name must be between 1 and 80 characters." });
  }

  try {
    const { data: interview, error: loadError } = await getSession(client, userId, req.params.id);
    if (loadError) return replyWithDatabaseError(res, loadError, "load");
    if (!interview) return res.status(404).json({ success: false, message: "Interview not found." });

    const configuration = { ...(interview.configuration || {}), displayName };
    const { error: updateError } = await client
      .from("interview_sessions")
      .update({ configuration })
      .eq("id", interview.id)
      .eq("user_id", userId);
    if (updateError) return replyWithDatabaseError(res, updateError, "rename");

    return res.json({ success: true, interview: { id: interview.id, title: displayName } });
  } catch (error) {
    return replyWithDatabaseError(res, error, "rename");
  }
};

export const deleteInterview = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  try {
    const deletionClient = getInterviewDeletionClient(client);
    const { data, error } = await deletionClient
      .from("interview_sessions")
      .delete()
      .eq("id", req.params.id)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();
    if (error) return replyWithDatabaseError(res, error, "delete");
    if (!data) return res.status(404).json({ success: false, message: "Interview not found." });

    return res.json({ success: true, deletedId: data.id });
  } catch (error) {
    return replyWithDatabaseError(res, error, "delete");
  }
};

export const deleteInterviewHistory = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  try {
    const deletionClient = getInterviewDeletionClient(client);
    const { count, error } = await deletionClient
      .from("interview_sessions")
      .delete({ count: "exact" })
      .eq("user_id", userId);
    if (error) return replyWithDatabaseError(res, error, "clear interview history");

    return res.json({ success: true, deletedCount: count || 0 });
  } catch (error) {
    return replyWithDatabaseError(res, error, "clear interview history");
  }
};
