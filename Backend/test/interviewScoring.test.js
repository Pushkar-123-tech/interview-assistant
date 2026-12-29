import assert from "node:assert/strict";
import test from "node:test";
import {
  buildUnscoredInterviewResult,
  getAnsweredInterviewEntries,
  hasSubstantiveAnswer,
} from "../src/services/interviewScoring.js";

test("only substantive answers are sent for interview grading", () => {
  const entries = getAnsweredInterviewEntries(
    ["Question one", "Question two", "Question three"],
    [
      { question_index: 0, answer: "  ", duration_seconds: 4 },
      { question_index: 1, answer: "A real response.", duration_seconds: 12 },
    ],
  );

  assert.deepEqual(entries, [{
    questionIndex: 1,
    question: "Question two",
    answer: "A real response.",
    durationSeconds: 12,
  }]);
  assert.equal(hasSubstantiveAnswer([{ answer: "A real response." }]), true);
  assert.equal(hasSubstantiveAnswer([{ answer: " \n " }]), false);
});

test("an interview with no substantive answers has no score or category grades", () => {
  const result = buildUnscoredInterviewResult({
    score: 76,
    overallScore: 76,
    categoryBreakdown: [{ category: "Technical Depth", score: 90 }],
    answers: [{ question: "Explain caching.", answer: "" }],
  });

  assert.equal(result.score, null);
  assert.equal(result.overallScore, null);
  assert.equal(result.reportStatus, "insufficient_answers");
  assert.deepEqual(result.categoryBreakdown, []);
  assert.match(result.questionReviews[0].whatWentWell, /not scored/i);
});
