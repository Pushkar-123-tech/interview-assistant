import { randomUUID } from "node:crypto";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "../utils/supabase.js";

const STORAGE_BUCKET = "resume-analysis-uploads";
const resumeJobsSetupMessage =
  "Resume analysis storage is not initialized. Run Backend/sql/resume_analysis_jobs.sql in its SQL Editor, then retry.";
const resumeReviewsSetupMessage =
  "Resume review storage is not initialized. Run Backend/sql/resume_reviews.sql in its SQL Editor, then retry.";
const isResumeJobsSetupError = (error) =>
  error?.code === "PGRST205" ||
  /could not find the table ['"]?public\.resume_analysis_jobs/i.test(error?.message || "");
const isResumeReviewsSetupError = (error) =>
  error?.code === "PGRST205" ||
  /could not find the table ['"]?public\.resume_reviews/i.test(error?.message || "");

const getAuthenticatedClient = async (req) => {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    return { error: { status: 401, message: "Sign in to analyze your resume." } };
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
    console.error("Resume analysis authentication failed:", error);
    return { error: { status: 500, message: "Unable to verify your session." } };
  }
};

const removeUploadedFile = async (client, storagePath) => {
  const { error } = await client.storage.from(STORAGE_BUCKET).remove([storagePath]);
  if (error) console.error("Unable to clean up an unqueued resume upload:", error.message);
};

export const enqueueResumeAnalysis = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }
  if (!req.file) {
    return res.status(400).json({ success: false, message: "Resume file is required." });
  }

  const extension = path.extname(req.file.originalname).toLowerCase();
  const contentTypes = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  };
  if (!contentTypes[extension]) {
    return res.status(400).json({ success: false, message: "Only PDF and DOCX files are supported." });
  }

  const targetRole = typeof req.body?.targetRole === "string" ? req.body.targetRole.trim() : "";
  const jobDescription = typeof req.body?.jobDescription === "string" ? req.body.jobDescription.trim() : "";
  if (targetRole.length > 120 || jobDescription.length > 10000) {
    return res.status(400).json({ success: false, message: "The role or job description is too long." });
  }

  const storagePath = `${userId}/${randomUUID()}${extension}`;
  const { error: uploadError } = await client.storage.from(STORAGE_BUCKET).upload(
    storagePath,
    req.file.buffer,
    { contentType: contentTypes[extension], upsert: false },
  );
  if (uploadError) {
    console.error("Resume analysis upload failed:", uploadError);
    if (/bucket not found/i.test(uploadError.message || "")) {
      return res.status(503).json({ success: false, message: resumeJobsSetupMessage });
    }
    return res.status(500).json({ success: false, message: "Unable to store the uploaded resume securely." });
  }

  try {
    const { data: job, error } = await client
      .from("resume_analysis_jobs")
      .insert({
        user_id: userId,
        file_name: req.file.originalname.slice(0, 255),
        target_role: targetRole,
        job_description: jobDescription,
        storage_path: storagePath,
      })
      .select("id, status, stage, progress, created_at")
      .single();

    if (error) {
      console.error("Resume analysis job enqueue failed:", error);
      await removeUploadedFile(client, storagePath);
      if (isResumeJobsSetupError(error)) {
        return res.status(503).json({ success: false, message: resumeJobsSetupMessage });
      }
      return res.status(500).json({ success: false, message: "Unable to queue resume analysis." });
    }

    return res.status(202).json({
      success: true,
      jobId: job.id,
      status: job.status,
      stage: job.stage,
      progress: job.progress,
    });
  } catch (error) {
    console.error("Resume analysis job enqueue failed:", error);
    await removeUploadedFile(client, storagePath);
    return res.status(500).json({ success: false, message: "Unable to queue resume analysis." });
  }
};

const getJobForUser = async (client, userId, query) => {
  const { data, error } = await query.eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data;
};

const toPublicJob = (job) => ({
  id: job.id,
  status: job.status,
  stage: job.stage,
  progress: job.progress,
  createdAt: job.created_at,
  updatedAt: job.updated_at,
  error: job.status === "failed" ? job.last_error : null,
  reviewId: job.review_id,
});

export const getResumeAnalysisJob = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  try {
    const job = await getJobForUser(
      client,
      userId,
      client.from("resume_analysis_jobs")
        .select("id, status, stage, progress, last_error, review_id, created_at, updated_at")
        .eq("id", req.params.id),
    );
    if (!job) {
      return res.status(404).json({ success: false, message: "Resume analysis job not found." });
    }

    let review = null;
    if (job.review_id) {
      const { data, error } = await client
        .from("resume_reviews")
        .select("id, file_name, target_role, created_at, analysis")
        .eq("id", job.review_id)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw error;
      review = data;
    }

    return res.json({ success: true, job: toPublicJob(job), review });
  } catch (error) {
    console.error("Resume analysis job lookup failed:", error);
    if (isResumeJobsSetupError(error)) {
      return res.status(503).json({ success: false, message: resumeJobsSetupMessage });
    }
    if (isResumeReviewsSetupError(error)) {
      return res.status(503).json({ success: false, message: resumeReviewsSetupMessage });
    }
    return res.status(500).json({ success: false, message: "Unable to load resume analysis status." });
  }
};

export const getActiveResumeAnalysisJob = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  try {
    const { data, error } = await client
      .from("resume_analysis_jobs")
      .select("id, status, stage, progress, last_error, review_id, created_at, updated_at")
      .eq("user_id", userId)
      .in("status", ["queued", "running"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;

    return res.json({ success: true, job: data ? toPublicJob(data) : null });
  } catch (error) {
    console.error("Active resume analysis lookup failed:", error);
    if (isResumeJobsSetupError(error)) {
      return res.status(503).json({ success: false, message: resumeJobsSetupMessage });
    }
    return res.status(500).json({ success: false, message: "Unable to load active resume analysis." });
  }
};

export const deleteResumeReview = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  try {
    const { data, error } = await client
      .from("resume_reviews")
      .delete()
      .eq("id", req.params.id)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return res.status(404).json({ success: false, message: "Resume review not found." });
    }

    return res.json({ success: true, deletedId: data.id });
  } catch (error) {
    console.error("Resume review deletion failed:", error);
    if (isResumeReviewsSetupError(error)) {
      return res.status(503).json({ success: false, message: resumeReviewsSetupMessage });
    }
    return res.status(500).json({ success: false, message: "Unable to delete this resume review." });
  }
};

export const deleteAllResumeReviews = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  try {
    const { data, error } = await client
      .from("resume_reviews")
      .delete()
      .eq("user_id", userId)
      .select("id");
    if (error) throw error;

    return res.json({ success: true, deletedCount: data?.length || 0 });
  } catch (error) {
    console.error("Resume review history deletion failed:", error);
    if (isResumeReviewsSetupError(error)) {
      return res.status(503).json({ success: false, message: resumeReviewsSetupMessage });
    }
    return res.status(500).json({ success: false, message: "Unable to clear resume review history." });
  }
};
