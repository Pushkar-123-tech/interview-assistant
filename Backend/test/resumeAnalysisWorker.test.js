import assert from "node:assert/strict";
import test from "node:test";
import {
  createResumeWorkerClient,
  processResumeAnalysisJob,
} from "../src/workers/resumeAnalysisWorker.js";

const withWorkerEnvironment = (values, action) => {
  const keys = ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

  try {
    keys.forEach((key) => delete process.env[key]);
    Object.assign(process.env, values);
    return action();
  } finally {
    keys.forEach((key) => {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    });
  }
};

const createJobClient = () => {
  const jobUpdates = [];
  const reviewInserts = [];
  const reviewUpdates = [];
  const removedFiles = [];
  let existingReview = null;

  const query = (table) => {
    let operation = "";
    let payload;
    return {
      select() { operation = "select"; return this; },
      update(value) { operation = "update"; payload = value; return this; },
      insert(value) { operation = "insert"; payload = value; return this; },
      eq() { return this; },
      async maybeSingle() {
        return { data: table === "resume_reviews" ? existingReview : null, error: null };
      },
      async single() {
        reviewInserts.push(payload);
        existingReview = { id: "review-1" };
        return { data: { id: "review-1" }, error: null };
      },
      then(resolve, reject) {
        if (table === "resume_analysis_jobs" && operation === "update") {
          jobUpdates.push(payload);
        }
        if (table === "resume_reviews" && operation === "update") {
          reviewUpdates.push(payload);
        }
        return Promise.resolve({ data: null, error: null }).then(resolve, reject);
      },
    };
  };

  return {
    jobUpdates,
    reviewInserts,
    reviewUpdates,
    removedFiles,
    client: {
      from: query,
      storage: {
        from() {
          return {
            async download() {
              return {
                data: { arrayBuffer: async () => Buffer.from("resume file") },
                error: null,
              };
            },
            async remove(files) {
              removedFiles.push(...files);
              return { error: null };
            },
          };
        },
      },
    },
  };
};

const sampleJob = (overrides = {}) => ({
  id: "job-1",
  user_id: "user-1",
  file_name: "resume.pdf",
  target_role: "Engineer",
  job_description: "Required Python.",
  storage_path: "user-1/resume.pdf",
  attempts: 1,
  max_attempts: 3,
  ...overrides,
});

test("resume worker accepts the current Supabase secret key", () => {
  const client = withWorkerEnvironment({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SECRET_KEY: "test-secret-key",
  }, createResumeWorkerClient);

  assert.ok(client);
});

test("resume worker accepts the legacy service-role key", () => {
  const client = withWorkerEnvironment({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  }, createResumeWorkerClient);

  assert.ok(client);
});

test("resume worker reports missing Supabase credentials", () => {
  assert.throws(
    () => withWorkerEnvironment({}, createResumeWorkerClient),
    /SUPABASE_URL and SUPABASE_SECRET_KEY/,
  );
});

test("resume worker saves analysis then removes the private upload", async () => {
  const fake = createJobClient();
  await processResumeAnalysisJob(fake.client, sampleJob(), async () => ({
    resumeText: "Extracted resume text",
    atsScore: 75,
  }));

  assert.equal(fake.reviewInserts[0].analysis_job_id, "job-1");
  assert.equal(fake.reviewInserts[0].resume_text, "Extracted resume text");
  assert.equal(fake.reviewInserts[0].target_role, "Engineer");
  assert.equal(fake.reviewUpdates.length, 1);
  assert.ok(fake.jobUpdates.some((update) => update.status === "completed"));
  assert.deepEqual(fake.removedFiles, ["user-1/resume.pdf"]);
});

test("resume worker retries a failed scan and retains its upload", async () => {
  const fake = createJobClient();
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    await processResumeAnalysisJob(fake.client, sampleJob(), async () => {
      throw new Error("Temporary model failure.");
    });
  } finally {
    console.error = originalConsoleError;
  }

  assert.ok(fake.jobUpdates.some((update) => update.status === "queued"));
  assert.deepEqual(fake.removedFiles, []);
});

test("resume worker does not retry resumes without readable text", async () => {
  const fake = createJobClient();
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    await processResumeAnalysisJob(fake.client, sampleJob(), async () => {
      throw new Error("No readable text was found in the uploaded resume.");
    });
  } finally {
    console.error = originalConsoleError;
  }

  const terminalFailure = fake.jobUpdates.find((update) => update.status === "failed");
  assert.equal(terminalFailure.last_error, "No readable text was found. Use a text-based PDF or DOCX file.");
  assert.deepEqual(fake.removedFiles, ["user-1/resume.pdf"]);
});
