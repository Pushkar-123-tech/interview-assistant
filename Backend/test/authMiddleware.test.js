import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL ||= "https://example.supabase.co";
process.env.SUPABASE_PUBLISHABLE_KEY ||= "test-publishable-key";

const { verifyToken } = await import("../src/middlewares/authMiddleware.js");
const {
  getProfile,
  upsertProfile,
  uploadProfileResume,
} = await import("../src/controllers/profileController.js");

const createResponse = () => ({
  statusCode: null,
  body: null,
  status(statusCode) {
    this.statusCode = statusCode;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("profile authentication rejects requests without a bearer token", async () => {
  const response = createResponse();
  let nextCalled = false;

  await verifyToken({ headers: {} }, response, () => {
    nextCalled = true;
  });

  assert.equal(response.statusCode, 401);
  assert.equal(response.body.success, false);
  assert.equal(nextCalled, false);
});

test("profile authentication rejects non-bearer authorization", async () => {
  const response = createResponse();
  let nextCalled = false;

  await verifyToken({ headers: { authorization: "Basic credentials" } }, response, () => {
    nextCalled = true;
  });

  assert.equal(response.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("profile lookup rejects a different user's id before querying storage", async () => {
  const response = createResponse();

  await getProfile(
    { params: { id: "another-user" }, user: { id: "signed-in-user" } },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.success, false);
});

test("profile update rejects a different user's id before querying storage", async () => {
  const response = createResponse();

  await upsertProfile(
    {
      body: { id: "another-user", profile: { fullName: "Not the owner" } },
      user: { id: "signed-in-user" },
    },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.success, false);
});

test("profile resume upload rejects missing files", async () => {
  const response = createResponse();

  await uploadProfileResume({ file: null }, response);

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.success, false);
});

test("profile resume upload rejects unsupported extensions", async () => {
  const response = createResponse();

  await uploadProfileResume(
    { file: { originalname: "resume.exe", mimetype: "application/pdf" } },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.success, false);
});
