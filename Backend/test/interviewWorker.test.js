import assert from "node:assert/strict";
import test from "node:test";
import { createWorkerClient } from "../src/workers/interviewWorker.js";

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

test("worker client uses SUPABASE_SECRET_KEY from the backend environment", () => {
  const client = withWorkerEnvironment({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SECRET_KEY: "test-secret-key",
  }, createWorkerClient);

  assert.ok(client);
});

test("worker client still accepts the legacy service-role key", () => {
  const client = withWorkerEnvironment({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  }, createWorkerClient);

  assert.ok(client);
});

test("worker client reports missing Supabase credentials", () => {
  assert.throws(
    () => withWorkerEnvironment({}, createWorkerClient),
    /SUPABASE_URL and SUPABASE_SECRET_KEY/,
  );
});
