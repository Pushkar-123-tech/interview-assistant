import assert from "node:assert/strict";
import test from "node:test";
import { getProfile } from "../src/controllers/profileController.js";

test("profile lookup returns authenticated user details when no users row exists", async () => {
  const tables = [];
  const req = {
    params: { id: "user-123" },
    user: {
      id: "user-123",
      email: "jamie@example.com",
      user_metadata: { first_name: "Jamie", last_name: "Doe" },
    },
    supabase: {
      from(table) {
        tables.push(table);
        const query = {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() { return { data: null, error: null }; },
        };
        return query;
      },
    },
  };
  const response = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  await getProfile(req, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.user.id, "user-123");
  assert.equal(response.body.user.name, "Jamie Doe");
  assert.equal(response.body.user.email, "jamie@example.com");
  assert.equal(response.body.user.profile_completed, false);
  assert.deepEqual(response.body.user.profile, {});
  assert.deepEqual(tables, ["users", "user_profiles"]);
});
