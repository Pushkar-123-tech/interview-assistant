import assert from "node:assert/strict";
import test from "node:test";
import { buildResult } from "../src/controllers/interviewController.js";

test("an interview with no substantive answers has no local score", () => {
  const result = buildResult(
    ["Explain caching.", "How do you test an API?"],
    [
      { question_index: 0, answer: "  ", duration_seconds: 10 },
      { question_index: 1, answer: "\n", duration_seconds: 5 },
    ],
    "2026-12-29T10:00:00.000Z",
    "2026-12-29T10:02:00.000Z",
  );

  assert.equal(result.answeredQuestions, 0);
  assert.equal(result.completionRate, 0);
  assert.equal(result.score, null);
});
