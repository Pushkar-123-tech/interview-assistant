import { randomUUID } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "../utils/supabase.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..", "..", "..");
const analyzerScript = path.join(projectRoot, "ml_training", "resume_extraction", "resume_analyzer.py");
const virtualEnvPython = path.join(
  projectRoot,
  ".venv",
  process.platform === "win32" ? "Scripts" : "bin",
  process.platform === "win32" ? "python.exe" : "python",
);
const installHint = process.platform === "win32"
  ? ".venv\\Scripts\\python.exe -m pip install -r ml_training\\resume_extraction\\requirements.txt"
  : ".venv/bin/python -m pip install -r ml_training/resume_extraction/requirements.txt";
const resumeReviewsSetupMessage =
  "The resume_reviews table is missing from this Supabase project. Run Backend/sql/resume_reviews.sql in its SQL Editor, then retry.";

const isResumeReviewsTableMissing = (error) =>
  error?.code === "PGRST205" ||
  /could not find the table ['"]?public\.resume_reviews/i.test(error?.message || "");

const runAnalyzer = (filePath, jobDescription = "") => new Promise((resolve, reject) => {
  const python = process.env.PYTHON_PATH || (existsSync(virtualEnvPython) ? virtualEnvPython : "python");
  const child = spawn(python, [analyzerScript, "--file", filePath, "--job-description", jobDescription], {
    cwd: projectRoot,
    windowsHide: true,
  });

  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.on("error", (error) => reject(new Error(`Unable to start Python (${python}): ${error.message}`)));
  child.on("close", (code) => {
    if (code !== 0) {
      let analyzerError;
      try {
        analyzerError = JSON.parse(stdout).error;
      } catch {
        analyzerError = null;
      }
      reject(new Error(analyzerError || stderr.trim() || `Resume analyser exited with code ${code}`));
      return;
    }
    try {
      resolve(JSON.parse(stdout));
    } catch {
      reject(new Error(`Invalid analyser response: ${stdout || stderr}`));
    }
  });
});

const getAuthenticatedClient = async (req) => {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    return { error: { status: 401, message: "Sign in to access your resume reviews." } };
  }

  try {
    const { data, error: authError } = await supabase.auth.getUser(token);
    if (authError || !data.user) {
      return { error: { status: 401, message: "Your session is invalid. Please sign in again." } };
    }

    return {
      userId: data.user.id,
      client: createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
      }),
    };
  } catch (error) {
    console.error("Resume review authentication failed:", error);
    return { error: { status: 500, message: "Unable to verify your session." } };
  }
};

export const listResumeReviews = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0) {
    return res.status(400).json({ success: false, message: "Invalid resume review page." });
  }

  try {
    const { data, count, error } = await client
      .from("resume_reviews")
      .select("id, file_name, created_at, analysis", { count: "exact" })
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error("Resume review list failed:", error);
      if (isResumeReviewsTableMissing(error)) {
        return res.status(503).json({ success: false, message: resumeReviewsSetupMessage });
      }
      return res.status(500).json({ success: false, message: "Unable to load resume reviews." });
    }

    return res.json({ success: true, reviews: data, total: count ?? 0 });
  } catch (error) {
    console.error("Resume review list failed:", error);
    return res.status(500).json({ success: false, message: "Unable to load resume reviews." });
  }
};

export const getResumeReview = async (req, res) => {
  const { client, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  try {
    const { data, error } = await client
      .from("resume_reviews")
      .select("id, file_name, created_at, resume_text, job_description, analysis")
      .eq("id", req.params.id)
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      console.error("Resume review detail failed:", error);
      if (isResumeReviewsTableMissing(error)) {
        return res.status(503).json({ success: false, message: resumeReviewsSetupMessage });
      }
      return res.status(500).json({ success: false, message: "Unable to load resume review details." });
    }
    if (!data) {
      return res.status(404).json({ success: false, message: "Resume review not found." });
    }

    return res.json({ success: true, review: data });
  } catch (error) {
    console.error("Resume review detail failed:", error);
    return res.status(500).json({ success: false, message: "Unable to load resume review details." });
  }
};

export const analyzeResume = async (req, res) => {
  const { client: userSupabase, userId, error: authError } = await getAuthenticatedClient(req);
  if (authError) {
    return res.status(authError.status).json({ success: false, message: authError.message });
  }

  if (!req.file) {
    return res.status(400).json({ success: false, message: "Resume file is required." });
  }

  const extension = path.extname(req.file.originalname).toLowerCase();
  if (![".pdf", ".docx"].includes(extension)) {
    return res.status(400).json({ success: false, message: "Only PDF and DOCX files are supported." });
  }

  const requestStartedAt = Date.now();
  const temporaryFile = path.join(os.tmpdir(), `edi-resume-${randomUUID()}${extension}`);

  try {
    await fs.writeFile(temporaryFile, req.file.buffer);
    const jobDescription = req.body.jobDescription || "";
    const analysisStartedAt = Date.now();
    const { resumeText, ...analysis } = await runAnalyzer(temporaryFile, jobDescription);
    const analysisMs = Date.now() - analysisStartedAt;
    const saveStartedAt = Date.now();
    const { data: review, error: saveError } = await userSupabase
      .from("resume_reviews")
      .insert({
        user_id: userId,
        file_name: req.file.originalname,
        resume_text: resumeText,
        job_description: jobDescription,
        analysis,
      })
      .select("id, created_at")
      .single();

    if (saveError) {
      console.error("Resume review save failed:", saveError);
      if (isResumeReviewsTableMissing(saveError)) {
        return res.status(503).json({ success: false, message: resumeReviewsSetupMessage });
      }
      return res.status(500).json({
        success: false,
        message: "Resume analysis completed, but the review could not be saved.",
        details: saveError.message,
      });
    }

    return res.json({
      success: true,
      reviewId: review.id,
      fileName: req.file.originalname,
      ...analysis,
      processing: {
        totalMs: Date.now() - requestStartedAt,
        analysisMs,
        saveMs: Date.now() - saveStartedAt,
      },
    });
  } catch (error) {
    console.error("Resume analysis failed:", error);
    const needsEnvironmentSetup = /Unable to start Python|No module named|cannot import name|ImportError|DLL load failed|WinError|No such file or directory/i
      .test(error.message);
    return res.status(500).json({
      success: false,
      message: `Resume analysis failed: ${error.message}`,
      ...(needsEnvironmentSetup && { hint: `Install the ML dependencies with ${installHint}` }),
    });
  } finally {
    await fs.rm(temporaryFile, { force: true }).catch(() => {});
  }
};
