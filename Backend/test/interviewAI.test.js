import assert from "node:assert/strict";
import test from "node:test";
import {
  appendConversationTurn,
  buildInitialInterviewState,
  chunkKnowledgeText,
  embedTextsWithUsage,
  generateAdaptiveQuestion,
  generateInterviewReport,
  sanitizeTelemetry,
} from "../src/services/interviewAI.js";

test("initial state has bounded interview topics and the required session fields", () => {
  const state = buildInitialInterviewState({
    sessionId: "session-1",
    domain: "Technical",
    difficulty: "Intermediate",
    topics: ["APIs", "Databases", "APIs"],
    durationMinutes: 20,
    maxQuestions: 10,
  });

  assert.equal(state.session_id, "session-1");
  assert.equal(state.difficulty_level, "medium");
  assert.deepEqual(state.pending_topics, ["APIs", "Databases"]);
  assert.equal(state.max_duration_minutes, 20);
  assert.equal(state.question_count, 1);
  assert.equal(state.max_questions, 10);
  assert.deepEqual(state.conversation_history, []);
  assert.deepEqual(state.turn_evaluations, []);
});

test("knowledge chunking preserves source attribution and caps chunk size", () => {
  const text = "A".repeat(2100);
  const chunks = chunkKnowledgeText([{ source: "resume", text }], 800, 100);

  assert.ok(chunks.length > 2);
  assert.ok(chunks.every((chunk) => chunk.source === "resume" && chunk.content.length <= 800));
  assert.equal(chunks[0].content.slice(-100), chunks[1].content.slice(0, 100));
});

test("conversation memory keeps only six recent turns and compacts older turns", () => {
  let state = buildInitialInterviewState({
    sessionId: "session-2",
    domain: "Technical",
    difficulty: "easy",
    topics: [],
    durationMinutes: 15,
    maxQuestions: 10,
  });

  for (let questionIndex = 0; questionIndex < 8; questionIndex += 1) {
    state = appendConversationTurn(state, {
      questionIndex,
      question: `Question ${questionIndex}`,
      answer: `Answer ${questionIndex}`,
    });
  }

  assert.equal(state.conversation_history.length, 6);
  assert.equal(state.conversation_history[0].questionIndex, 2);
  assert.match(state.conversation_summary, /Question 1/);
});

test("telemetry is clamped and drops non-numeric or unsupported values", () => {
  assert.deepEqual(sanitizeTelemetry({
    wordsPerMinute: 900,
    fillerWordCount: -2,
    eyeContactRatio: 1.2,
    rawVideo: "should not be forwarded",
  }), {
    wordsPerMinute: 400,
    fillerWordCount: 0,
    pauseDurationSeconds: null,
    eyeContactRatio: 1,
    headPoseStability: null,
    facialEngagement: null,
  });
});

test("Gemini embeddings use retrieval task types and the configured vector dimensions", async () => {
  const keys = [
    "AI_PROVIDER",
    "GEMINI_API_KEY",
    "GEMINI_EMBEDDING_MODEL",
    "AI_EMBEDDING_DIMENSIONS",
  ];
  const previousEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;
  let request;

  try {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_EMBEDDING_MODEL = "gemini-embedding-001";
    process.env.AI_EMBEDDING_DIMENSIONS = "3";
    globalThis.fetch = async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return {
        ok: true,
        json: async () => ({
          embeddings: [{ values: [0.1, 0.2, 0.3] }],
          usageMetadata: { promptTokenCount: 8 },
        }),
      };
    };

    const result = await embedTextsWithUsage(["interview question"], "RETRIEVAL_QUERY");

    assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents");
    assert.equal(request.options.headers["x-goog-api-key"], "test-gemini-key");
    assert.equal(request.options.headers.Authorization, undefined);
    assert.equal(request.body.requests[0].taskType, "RETRIEVAL_QUERY");
    assert.equal(request.body.requests[0].outputDimensionality, 3);
    assert.deepEqual(result.vectors, [[0.1, 0.2, 0.3]]);
    assert.equal(result.usage.prompt_tokens, 8);
  } finally {
    globalThis.fetch = previousFetch;
    for (const key of keys) {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    }
  }
});

test("Gemini structured questions request JSON and normalize usage", async () => {
  const keys = ["AI_PROVIDER", "GEMINI_API_KEY", "GEMINI_MODEL"];
  const previousEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;
  let request;

  try {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_MODEL = "gemini-test-model";
    globalThis.fetch = async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  question: "How would you scale this service?",
                  topic: "System design",
                  decision: "STEP_UP",
                  difficulty: "hard",
                }),
              }],
            },
          }],
          usageMetadata: {
            promptTokenCount: 24,
            candidatesTokenCount: 12,
            totalTokenCount: 36,
          },
        }),
      };
    };

    const result = await generateAdaptiveQuestion({
      answer: "I would use a cache and horizontal scaling.",
      currentQuestion: "How would you scale an API?",
      state: {
        domain: "Software engineering",
        difficulty_level: "medium",
        covered_topics: [],
        pending_topics: ["System design"],
        current_followup_depth: 0,
        current_topic: "System design",
        conversation_summary: "",
        conversation_history: [],
        turn_evaluations: [],
      },
      profile: { skills: [] },
      rubric: [],
      chunks: [],
      telemetry: {},
      draftQuestion: "Could you also describe the database trade-off?",
    });

    assert.match(request.url, /models\/gemini-test-model:generateContent$/);
    assert.equal(request.options.headers["x-goog-api-key"], "test-gemini-key");
    assert.equal(request.body.generationConfig.responseMimeType, "application/json");
    assert.ok(request.body.systemInstruction.parts[0].text);
    assert.equal(
      JSON.parse(request.body.contents[0].parts[0].text).draftQuestion,
      "Could you also describe the database trade-off?",
    );
    assert.equal(result.decision, "STEP_UP");
    assert.deepEqual(result.usage, {
      prompt_tokens: 24,
      completion_tokens: 12,
      total_tokens: 36,
    });
  } finally {
    globalThis.fetch = previousFetch;
    for (const key of keys) {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    }
  }
});

test("Gemini report generation retries with schema guidance after an invalid report", async () => {
  const keys = ["AI_PROVIDER", "GEMINI_API_KEY", "GEMINI_MODEL"];
  const previousEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;
  const requests = [];
  const categories = [
    "Technical Depth",
    "System Design",
    "Problem Solving",
    "Communication",
    "Confidence",
  ];
  const report = {
    overallScore: 80,
    categoryBreakdown: categories.map((category) => ({ category, score: 80, summary: "Good evidence." })),
    questionReviews: [{
      question: "How do you test an API?",
      answer: "I test successful responses and important failure cases.",
      whatWentWell: "The response identifies the core testing goal.",
      missedPoints: [],
      idealSampleAnswer: "Test expected behavior and important failures.",
    }],
    communicationMetrics: {
      wordsPerMinute: null,
      fillerWordCount: 0,
      pauseDurationSeconds: null,
      summary: "No communication telemetry was available.",
    },
    bodyLanguageMetrics: {
      eyeContactRatio: null,
      headPoseStability: null,
      facialEngagement: null,
      summary: "No body-language telemetry was available.",
    },
    improvementPlan7Days: Array.from({ length: 7 }, (_, index) => ({
      day: index + 1,
      focus: "Practice API testing.",
      activity: "Write one focused test.",
    })),
  };

  try {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_MODEL = "gemini-test-model";
    globalThis.fetch = async (url, options) => {
      const request = { url, body: JSON.parse(options.body) };
      requests.push(request);
      const output = requests.length === 1
        ? { ...report, categoryBreakdown: report.categoryBreakdown.slice(0, 4) }
        : report;
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }],
          usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 30, totalTokenCount: 50 },
        }),
      };
    };

    const result = await generateInterviewReport({
      configuration: { role: "Developer" },
      questions: ["How do you test an API?"],
      answers: [{
        question: "How do you test an API?",
        answer: "I test successful responses and important failure cases.",
      }],
      state: { turn_evaluations: [] },
      telemetry: {},
    });

    assert.equal(result.report.overallScore, 80);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].body.generationConfig.responseMimeType, "application/json");
    assert.equal(requests[0].body.generationConfig.maxOutputTokens, 8192);
    assert.deepEqual(
      requests[0].body.generationConfig.responseSchema.properties.categoryBreakdown.items.properties.category.enum,
      categories,
    );
    assert.match(
      requests[1].body.contents[0].parts[0].text,
      /categoryBreakdown must contain exactly one valid entry/,
    );
  } finally {
    globalThis.fetch = previousFetch;
    for (const key of keys) {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    }
  }
});

test("Gemini quota errors return a short actionable provider error", async () => {
  const keys = ["AI_PROVIDER", "GEMINI_API_KEY"];
  const previousEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;

  try {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-gemini-key";
    globalThis.fetch = async () => ({
      ok: false,
      status: 429,
      json: async () => ({
        error: {
          status: "RESOURCE_EXHAUSTED",
          message: "Quota exceeded: internal provider diagnostic detail.",
        },
      }),
    });

    await assert.rejects(
      embedTextsWithUsage(["resume chunk"]),
      (error) => {
        assert.equal(error.code, "AI_PROVIDER_QUOTA_EXCEEDED");
        assert.equal(error.status, 429);
        assert.match(error.message, /aistudio\.google\.com\/rate-limit/);
        assert.doesNotMatch(error.message, /internal provider diagnostic/);
        return true;
      },
    );
  } finally {
    globalThis.fetch = previousFetch;
    for (const key of keys) {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    }
  }
});
