const wordCount = (text) => text.trim().split(/\s+/).filter(Boolean).length;
const finiteNumber = (value) => Number.isFinite(value) ? value : null;

export const normalizeInterviewReport = (interview, savedAnswers = []) => {
  const report = interview.result || {};
  const questions = Array.isArray(interview.questions) ? interview.questions : [];
  const reportAnswers = Array.isArray(report.answers) ? report.answers : [];
  const answerCount = savedAnswers.reduce((count, answer) => {
    const index = Number(answer.question_index);
    return Number.isInteger(index) && index >= 0 ? Math.max(count, index + 1) : count;
  }, 0);
  const totalQuestions = Math.max(questions.length, reportAnswers.length, answerCount);
  const answersByIndex = new Map(savedAnswers.map((answer) => [Number(answer.question_index), answer]));
  const answers = Array.from({ length: totalQuestions }, (_, index) => {
    const reportAnswer = reportAnswers[index] || {};
    const storedAnswer = answersByIndex.get(index);
    const answer = typeof storedAnswer?.answer === "string" && storedAnswer.answer.trim()
      ? storedAnswer.answer
      : typeof reportAnswer.answer === "string" ? reportAnswer.answer : "";
    const durationSeconds = finiteNumber(reportAnswer.durationSeconds) ??
      finiteNumber(Number(storedAnswer?.duration_seconds)) ??
      0;

    return {
      ...reportAnswer,
      question: reportAnswer.question || questions[index] || "",
      answer,
      durationSeconds,
      wordCount: wordCount(answer),
    };
  });
  const answeredQuestions = answers.filter((answer) => answer.wordCount > 0);
  const timedAnswers = answeredQuestions.filter((answer) => answer.durationSeconds > 0);
  const totalWords = answers.reduce((total, answer) => total + answer.wordCount, 0);
  const averageResponseSeconds = timedAnswers.length
    ? Math.round(timedAnswers.reduce((total, answer) => total + answer.durationSeconds, 0) / timedAnswers.length)
    : finiteNumber(report.averageResponseSeconds);
  const averageWordsPerMinute = timedAnswers.length
    ? Math.round(timedAnswers.reduce(
      (total, answer) => total + (answer.wordCount / answer.durationSeconds) * 60,
      0,
    ) / timedAnswers.length)
    : finiteNumber(report.averageWordsPerMinute);
  const reportReviews = Array.isArray(report.questionReviews) ? report.questionReviews : [];
  const questionReviews = Array.from(
    { length: Math.max(answers.length, reportReviews.length) },
    (_, index) => {
      const review = reportReviews[index] || {};
      const answer = answers[index];
      if (!answer?.wordCount) {
        return {
          ...review,
          question: answer?.question || review.question || "",
          answer: "",
          whatWentWell: "No answer was recorded; this question was not scored.",
          missedPoints: [],
          idealSampleAnswer: "No sample answer was generated for an unanswered question.",
        };
      }
      return {
        ...review,
        question: review.question || answer?.question || "",
        answer: review.answer || answer?.answer || "",
        whatWentWell: review.whatWentWell || "Automated evaluation details are not available for this interview.",
        missedPoints: Array.isArray(review.missedPoints) ? review.missedPoints : [],
        idealSampleAnswer: review.idealSampleAnswer || "No sample answer was saved.",
      };
    },
  );
  const hasAnsweredQuestions = answeredQuestions.length > 0;

  return {
    ...report,
    score: hasAnsweredQuestions ? report.score ?? report.overallScore ?? null : null,
    overallScore: hasAnsweredQuestions ? report.overallScore ?? null : null,
    reportStatus: hasAnsweredQuestions
      ? report.reportStatus
      : "insufficient_answers",
    categoryBreakdown: hasAnsweredQuestions
      ? Array.isArray(report.categoryBreakdown) ? report.categoryBreakdown : []
      : [],
    answers,
    questionReviews,
    turnEvaluations: Array.isArray(report.turnEvaluations) && report.turnEvaluations.length
      ? report.turnEvaluations
      : interview.session_state?.turn_evaluations || [],
    answeredQuestions: answeredQuestions.length,
    totalQuestions,
    totalWords,
    averageWordsPerAnswer: answeredQuestions.length
      ? Math.round(totalWords / answeredQuestions.length)
      : 0,
    averageResponseSeconds,
    averageWordsPerMinute,
    completionRate: totalQuestions
      ? Math.round((answeredQuestions.length / totalQuestions) * 100)
      : 0,
    durationSeconds: finiteNumber(report.durationSeconds) ??
      finiteNumber(interview.duration_seconds),
  };
};
