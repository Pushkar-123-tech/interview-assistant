import { existsSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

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
const MAX_STDOUT_BYTES = 8 * 1024 * 1024;

export const runResumeAnalyzer = (filePath, jobDescription = "") => new Promise((resolve, reject) => {
  const python = process.env.PYTHON_PATH || (existsSync(virtualEnvPython) ? virtualEnvPython : "python");
  const child = spawn(python, [analyzerScript, "--file", filePath, "--job-description", jobDescription], {
    cwd: projectRoot,
    windowsHide: true,
  });

  const stdoutChunks = [];
  let stdoutBytes = 0;
  let outputExceeded = false;
  child.stdout.on("data", (chunk) => {
    const bytes = Buffer.from(chunk);
    const remaining = MAX_STDOUT_BYTES - stdoutBytes;
    if (bytes.length > remaining) {
      stdoutChunks.push(bytes.subarray(0, remaining));
      stdoutBytes = MAX_STDOUT_BYTES;
      outputExceeded = true;
      child.kill();
      return;
    }
    stdoutChunks.push(bytes);
    stdoutBytes += bytes.length;
  });
  child.stderr.resume();
  child.on("error", (error) => {
    reject(new Error(`Unable to start Python (${python}): ${error.message}`));
  });
  child.on("close", (code) => {
    const stdout = Buffer.concat(stdoutChunks).toString("utf8");
    if (outputExceeded) {
      reject(new Error("Resume analysis returned an unexpectedly large response."));
      return;
    }
    if (code !== 0) {
      let analyzerError;
      try {
        analyzerError = JSON.parse(stdout).error;
      } catch {
        analyzerError = null;
      }
      if (/no readable text/i.test(analyzerError || "")) {
        reject(new Error("No readable text was found in the uploaded resume."));
      } else if (/no module named/i.test(analyzerError || "")) {
        reject(new Error("Resume parser dependencies are missing."));
      } else {
        reject(new Error(`Resume analyser exited with code ${code}.`));
      }
      return;
    }
    try {
      resolve(JSON.parse(stdout));
    } catch {
      reject(new Error("Resume analyser returned an invalid response."));
    }
  });
});

export const getResumeAnalyzerInstallHint = () => installHint;
