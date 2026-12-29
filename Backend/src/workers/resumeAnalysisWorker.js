import "dotenv/config";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { runResumeAnalyzer } from "../services/resumeAnalyzer.js";

const STORAGE_BUCKET = "resume-analysis-uploads";
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export const createResumeWorkerClient = () => {
  const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!process.env.SUPABASE_URL || !secretKey) {
    throw new Error(
      "SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) are required to run the resume worker.",
    );
  }
  return createClient(process.env.SUPABASE_URL, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
};

const updateJob = async (client, id, updates) => {
  const { error } = await client
    .from("resume_analysis_jobs")
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
};

const logMetric = async (client, job, startedAt, analysisMs, saveMs, errorCode = null) => {
  const { error } = await client.from("resume_analysis_logs").insert({
    job_id: job.id,
    latency_ms: Math.max(0, Date.now() - startedAt),
    analysis_ms: Math.max(0, analysisMs),
    save_ms: Math.max(0, saveMs),
    error_code: errorCode,
  });
  if (error) console.error("Resume analysis metric could not be persisted:", error.message);
};

const removeUploadedFile = async (client, job) => {
  if (job.upload_deleted_at) return;
  const { error } = await client.storage.from(STORAGE_BUCKET).remove([job.storage_path]);
  if (error) {
    console.error(`Resume upload cleanup failed for job ${job.id}:`, error.message);
    return;
  }
  await updateJob(client, job.id, { upload_deleted_at: new Date().toISOString() });
};

const cleanupTerminalUploads = async (client) => {
  const { data: jobs, error } = await client
    .from("resume_analysis_jobs")
    .select("id, storage_path, upload_deleted_at")
    .in("status", ["completed", "failed"])
    .is("upload_deleted_at", null)
    .limit(10);
  if (error) throw error;

  for (const job of jobs || []) {
    await removeUploadedFile(client, job);
  }
};

const userFacingError = (error) => {
  if (/no readable text/i.test(error?.message || "")) {
    return "No readable text was found. Use a text-based PDF or DOCX file.";
  }
  if (/Unable to start Python|parser dependencies are missing|No module named|ImportError|DLL load failed/i.test(error?.message || "")) {
    return "Resume analysis is temporarily unavailable because the parser is not configured.";
  }
  return "Resume analysis failed. Check the file and try again.";
};

const findExistingReview = async (client, jobId) => {
  const { data, error } = await client
    .from("resume_reviews")
    .select("id")
    .eq("analysis_job_id", jobId)
    .maybeSingle();
  if (error) throw error;
  return data;
};

export const processResumeAnalysisJob = async (client, job, analyzer = runResumeAnalyzer) => {
  const startedAt = Date.now();
  const extension = path.extname(job.file_name).toLowerCase();
  const temporaryFile = path.join(os.tmpdir(), `edi-resume-job-${job.id}${extension}`);
  let analysisMs = 0;
  let saveMs = 0;
  let terminal = false;

  try {
    const existingReview = await findExistingReview(client, job.id);
    if (existingReview) {
      await updateJob(client, job.id, {
        status: "completed",
        stage: "completed",
        progress: 100,
        review_id: existingReview.id,
        locked_at: null,
        last_error: null,
      });
      terminal = true;
      return;
    }

    await updateJob(client, job.id, { stage: "downloading", progress: 10 });
    const { data: file, error: downloadError } = await client.storage
      .from(STORAGE_BUCKET)
      .download(job.storage_path);
    if (downloadError) throw downloadError;
    if (!file) throw new Error("Resume upload was not found.");
    await fs.writeFile(temporaryFile, Buffer.from(await file.arrayBuffer()));

    await updateJob(client, job.id, { stage: "parsing", progress: 25 });
    const analysisStartedAt = Date.now();
    const { resumeText, ...analysis } = await analyzer(temporaryFile, job.job_description || "");
    analysisMs = Date.now() - analysisStartedAt;
    if (typeof resumeText !== "string" || !resumeText.trim()) {
      throw new Error("No readable text was found in the uploaded resume.");
    }

    await updateJob(client, job.id, { stage: "saving_report", progress: 85 });
    const saveStartedAt = Date.now();
    const processing = {
      totalMs: Date.now() - startedAt,
      analysisMs,
      saveMs: 0,
    };
    const { data: review, error: saveError } = await client
      .from("resume_reviews")
      .insert({
        user_id: job.user_id,
        analysis_job_id: job.id,
        file_name: job.file_name,
        target_role: job.target_role || "",
        resume_text: resumeText,
        job_description: job.job_description || "",
        analysis: { ...analysis, processing },
      })
      .select("id")
      .single();
    saveMs = Date.now() - saveStartedAt;

    let reviewId = review?.id;
    if (saveError?.code === "23505") {
      const priorReview = await findExistingReview(client, job.id);
      reviewId = priorReview?.id;
    } else if (saveError) {
      throw saveError;
    }
    if (!reviewId) throw new Error("Resume review could not be saved.");

    processing.totalMs = Date.now() - startedAt;
    processing.saveMs = saveMs;
    const { error: updateReviewError } = await client
      .from("resume_reviews")
      .update({ analysis: { ...analysis, processing } })
      .eq("id", reviewId);
    if (updateReviewError) throw updateReviewError;

    await updateJob(client, job.id, {
      status: "completed",
      stage: "completed",
      progress: 100,
      review_id: reviewId,
      locked_at: null,
      last_error: null,
    });
    terminal = true;
    await logMetric(client, job, startedAt, analysisMs, saveMs);
  } catch (error) {
    console.error(`Resume analysis job ${job.id} failed:`, error);
    const isNonRetryable = /no readable text|resume upload was not found/i.test(error?.message || "");
    const isTerminal = isNonRetryable || job.attempts >= job.max_attempts;
    const retryDelayMs = Math.min(60000, 1000 * (2 ** Math.max(0, job.attempts - 1)));
    await updateJob(client, job.id, {
      status: isTerminal ? "failed" : "queued",
      stage: isTerminal ? "failed" : "queued",
      progress: isTerminal ? 100 : 0,
      available_at: new Date(Date.now() + retryDelayMs).toISOString(),
      locked_at: null,
      last_error: isTerminal ? userFacingError(error) : null,
    });
    terminal = isTerminal;
    await logMetric(
      client,
      job,
      startedAt,
      analysisMs,
      saveMs,
      error?.code || "RESUME_ANALYSIS_FAILED",
    );
  } finally {
    await fs.rm(temporaryFile, { force: true }).catch((error) => {
      console.error(`Temporary resume cleanup failed for job ${job.id}:`, error.message);
    });
    if (terminal) await removeUploadedFile(client, job);
  }
};

export const runResumeWorker = async ({ client = createResumeWorkerClient(), pollIntervalMs = 1200 } = {}) => {
  let stopping = false;
  const stop = () => { stopping = true; };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.info("Resume analysis worker started.");

  while (!stopping) {
    try {
      await cleanupTerminalUploads(client);
      const { data: jobs, error } = await client.rpc("claim_resume_analysis_job");
      if (error) throw error;
      const job = jobs?.[0];
      if (job) {
        const heartbeat = setInterval(async () => {
          try {
            const timestamp = new Date().toISOString();
            const { error: heartbeatError } = await client
              .from("resume_analysis_jobs")
              .update({ locked_at: timestamp, updated_at: timestamp })
              .eq("id", job.id)
              .eq("status", "running");
            if (heartbeatError) {
              console.error(`Resume analysis lease refresh failed for job ${job.id}:`, heartbeatError.message);
            }
          } catch (heartbeatError) {
            console.error(`Resume analysis lease refresh failed for job ${job.id}:`, heartbeatError);
          }
        }, 4 * 60 * 1000);
        try {
          await processResumeAnalysisJob(client, job);
        } finally {
          clearInterval(heartbeat);
        }
        continue;
      }
    } catch (error) {
      console.error("Resume analysis worker iteration failed:", error);
    }
    await sleep(pollIntervalMs);
  }

  process.removeListener("SIGINT", stop);
  process.removeListener("SIGTERM", stop);
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runResumeWorker().catch((error) => {
    console.error("Resume analysis worker stopped:", error);
    process.exitCode = 1;
  });
}
