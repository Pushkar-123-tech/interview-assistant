import assert from "node:assert/strict";
import test from "node:test";
import { normalizeInterviewReport } from "./normalizeInterviewReport.js";

test("restores historical question answers and evaluator logs from stored session data", () => {
  const report = normalizeInterviewReport({
    questions: ["Explain caching.", "How do you test a UI?"],
    result: { score: 76 },
    duration_seconds: 95,
    session_state: {
      turn_evaluations: [{ questionIndex: 0, feedback: "Use a concrete example." }],
    },
  }, [
    { question_index: 0, answer: "Caching avoids repeated work.", duration_seconds: 20 },
    { question_index: 1, answer: "I test user flows.", duration_seconds: 30 },
  ]);

  assert.equal(report.totalQuestions, 2);
  assert.equal(report.answeredQuestions, 2);
  assert.equal(report.completionRate, 100);
  assert.equal(report.totalWords, 8);
  assert.equal(report.answers[0].question, "Explain caching.");
  assert.equal(report.answers[0].answer, "Caching avoids repeated work.");
  assert.equal(report.questionReviews[1].answer, "I test user flows.");
  assert.equal(report.turnEvaluations[0].feedback, "Use a concrete example.");
  assert.equal(report.durationSeconds, 95);
});

test("preserves saved reviews while filling missing report answers from the answer table", () => {
  const report = normalizeInterviewReport({
    questions: ["Describe your approach."],
    result: {
      overallScore: 81,
      answers: [{ question: "Describe your approach.", answer: "" }],
      questionReviews: [{ question: "Describe your approach.", whatWentWell: "Clear structure." }],
    },
  }, [
    { question_index: 0, answer: "I start by clarifying requirements.", duration_seconds: 15 },
  ]);

  assert.equal(report.score, 81);
  assert.equal(report.answers[0].answer, "I start by clarifying requirements.");
  assert.equal(report.questionReviews[0].whatWentWell, "Clear structure.");
  assert.equal(report.questionReviews[0].answer, "I start by clarifying requirements.");
  assert.equal(report.averageResponseSeconds, 15);
});

test("keeps the testing-mode marker and calculates a local summary from saved answers", () => {
  const report = normalizeInterviewReport({
    questions: ["What did you build?"],
    result: { score: 72, reportSkipped: true },
  }, [
    { question_index: 0, answer: "I built and tested a scheduling service.", duration_seconds: 24 },
  ]);

  assert.equal(report.reportSkipped, true);
  assert.equal(report.score, 72);
  assert.equal(report.answeredQuestions, 1);
  assert.equal(report.answers[0].answer, "I built and tested a scheduling service.");
});

test("does not display historical grades or feedback when no answers were recorded", () => {
  const report = normalizeInterviewReport({
    questions: ["Explain caching."],
    result: {
      score: 88,
      overallScore: 88,
      categoryBreakdown: [{ category: "Technical Depth", score: 90 }],
      questionReviews: [{
        whatWentWell: "Excellent answer.",
        missedPoints: ["None"],
        idealSampleAnswer: "A sample answer.",
      }],
    },
  });

  assert.equal(report.score, null);
  assert.equal(report.overallScore, null);
  assert.equal(report.reportStatus, "insufficient_answers");
  assert.deepEqual(report.categoryBreakdown, []);
  assert.match(report.questionReviews[0].whatWentWell, /not scored/i);
});
