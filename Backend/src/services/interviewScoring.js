export const hasSubstantiveAnswer = (answers) =>
  Array.isArray(answers) &&
  answers.some((answer) => typeof answer?.answer === "string" && answer.answer.trim().length > 0);

export const getAnsweredInterviewEntries = (questions, answers) => {
  const answersByIndex = new Map(
    (Array.isArray(answers) ? answers : []).map((answer) => [Number(answer.question_index), answer]),
  );

  return (Array.isArray(questions) ? questions : [])
    .map((question, questionIndex) => {
      const savedAnswer = answersByIndex.get(questionIndex);
      const answer = typeof savedAnswer?.answer === "string" ? savedAnswer.answer.trim() : "";
      return {
        questionIndex,
        question,
        answer,
        durationSeconds: Number(savedAnswer?.duration_seconds) || 0,
      };
    })
    .filter((entry) => entry.answer.length > 0);
};

export const buildUnscoredInterviewResult = (result) => {
  const answers = Array.isArray(result?.answers) ? result.answers : [];
  return {
    ...result,
    score: null,
    overallScore: null,
    reportStatus: "insufficient_answers",
    categoryBreakdown: [],
    questionReviews: answers.map((item) => ({
      question: item.question || "",
      answer: "",
      whatWentWell: "No answer was recorded; this question was not scored.",
      missedPoints: [],
      idealSampleAnswer: "No sample answer was generated for an unanswered question.",
    })),
  };
};
