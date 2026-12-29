import { getCurrentSession } from "../../auth/services/authService";
import { deduplicateInFlightRequest } from "../../../lib/deduplicateInFlightRequest";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";
const API_ROOT = `${API_URL.replace(/\/$/, "")}/api`;
const inFlightRequests = new Map();
const inFlightResumeUploads = new Map();

const request = async (path, options = {}) => {
  const session = await getCurrentSession();
  if (!session?.access_token) {
    throw new Error("Please sign in again to access your interview data.");
  }

  const requestKey = JSON.stringify([
    session.user?.id || session.access_token,
    options.method || "GET",
    path,
    options.body || "",
  ]);

  return deduplicateInFlightRequest(inFlightRequests, requestKey, async () => {
    const response = await fetch(`${API_ROOT}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        ...(options.body && { "Content-Type": "application/json" }),
        ...options.headers,
      },
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.success) {
      throw new Error(data.message || "Unable to save interview data.");
    }

    return data;
  });
};

const questionTopics = {
  Technical: [
    "designing a reliable API",
    "choosing a data structure for a high-volume feature",
    "debugging a slow web application",
    "handling authentication and authorization",
    "keeping a database consistent during concurrent updates",
    "testing a complex frontend component",
    "improving accessibility in an existing product",
    "reviewing and safely deploying a code change",
    "protecting an application from common web threats",
    "working with a codebase you have not used before",
    "scaling a service as traffic increases",
    "handling failures between distributed services",
    "reducing unnecessary network requests",
    "designing a useful logging and monitoring strategy",
    "choosing between SQL and a document database",
    "managing state in a large user interface",
    "making a background job reliable",
    "improving a slow database query",
    "building a maintainable component architecture",
    "balancing delivery speed with code quality",
  ],
  Behavioral: [
    "a project where you had to solve an unfamiliar problem",
    "a time you received difficult feedback",
    "a disagreement with a teammate",
    "a mistake you made and how you corrected it",
    "a deadline that required careful prioritization",
    "a time you helped someone on your team succeed",
    "a project that did not go as planned",
    "a decision you made with incomplete information",
    "learning a new skill to complete a task",
    "explaining a complex idea to a non-technical audience",
    "taking ownership beyond your assigned work",
    "adapting after a project's requirements changed",
    "resolving a misunderstanding with a colleague",
    "managing several competing responsibilities",
    "using evidence to change your initial approach",
    "working effectively under pressure",
    "a result you are especially proud of",
    "giving constructive feedback",
    "a time you improved an existing process",
    "what you would do differently on a past project",
  ],
  HR: [
    "why you are interested in this role",
    "what you are looking for in your next team",
    "the strengths you would bring to this position",
    "a skill you are currently working to improve",
    "how you prefer to receive feedback",
    "the kind of work environment where you do your best work",
    "what motivates you in your day-to-day work",
    "how this role fits your longer-term goals",
    "how you decide which tasks to prioritize",
    "what you value most in a manager",
    "how you respond when expectations are unclear",
    "what you learned from your most recent project",
    "how you stay organized across several tasks",
    "what makes a team collaboration successful",
    "a professional goal you are working toward",
    "how you handle a change in priorities",
    "what you would like to learn in this role",
    "the impact you hope to make in your first months",
    "how you build trust with new teammates",
    "what questions you would ask before joining a team",
  ],
};

export const buildInterviewQuestions = (configuration) => {
  const role = configuration.role.trim();
  const questionCount = Math.min(20, Math.max(1, Number(configuration.questions) || 10));
  const selectedTopics = configuration.type === "Mixed"
    ? [...questionTopics.Technical, ...questionTopics.Behavioral, ...questionTopics.HR]
    : questionTopics[configuration.type] || questionTopics.Technical;
  const jobDescriptionQuestions = configuration.useJobDescription && configuration.jobDescription
    ? configuration.jobDescription
      .split(/(?<=[.!?])\s+|\n+/)
      .map((sentence) => sentence.trim().replace(/\s+/g, " "))
      .filter((sentence) => sentence.length >= 20)
      .slice(0, 5)
      .map((sentence) => `How would you apply this role requirement: "${sentence.slice(0, 300)}"?`)
    : [];
  const topics = [...jobDescriptionQuestions, ...selectedTopics];
  const difficulty = (configuration.difficulty || "Intermediate").toLowerCase();
  const experience = (configuration.experience || "your").toLowerCase();
  const prompts = [
    (topic) => `At ${difficulty} difficulty, how would you approach ${topic} as a ${role}?`,
    (topic) => `What trade-offs would you consider when working on ${topic} as a ${role}?`,
    (topic) => `Can you walk me through an example of ${topic}, drawing on experience at the ${experience} level as a ${role}?`,
    (topic) => `How would you measure success when dealing with ${topic} as a ${role}?`,
  ];

  return Array.from({ length: questionCount }, (_, index) => {
    if (index < jobDescriptionQuestions.length) return jobDescriptionQuestions[index];
    const topicIndex = index - jobDescriptionQuestions.length;
    const topic = topics[index % topics.length];
    return prompts[topicIndex % prompts.length](topic);
  });
};

export const createInterview = (configuration, questions, enableQuestionApi = true) =>
  request("/interviews", {
    method: "POST",
    body: JSON.stringify({ configuration, questions, enableQuestionApi }),
  });

export const uploadInterviewResume = (file) =>
  deduplicateInFlightRequest(inFlightResumeUploads, file, async () => {
    const session = await getCurrentSession();
    if (!session?.access_token) {
      throw new Error("Please sign in again before uploading a resume.");
    }

    const body = new FormData();
    body.append("resume", file);
    const response = await fetch(`${API_ROOT}/interviews/resume`, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}` },
      body,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.message || "Unable to save the uploaded resume.");
    }
    return data.resume;
  });

export const submitAnswer = (
  interviewId,
  questionIndex,
  answer,
  durationSeconds,
  telemetry = {},
  { evaluateAnswer = true } = {},
) =>
  request(`/interviews/${encodeURIComponent(interviewId)}/answers`, {
    method: "POST",
    body: JSON.stringify({ questionIndex, answer, durationSeconds, telemetry, evaluateAnswer }),
  });

export const getNextInterviewQuestion = (
  interviewId,
  questionIndex,
  answer,
  telemetry = {},
  { previewOnly = false, draftQuestion } = {},
) =>
  request(`/interviews/${encodeURIComponent(interviewId)}/next`, {
    method: "POST",
    body: JSON.stringify({ questionIndex, answer, telemetry, previewOnly, draftQuestion }),
  });

export const completeInterview = (interviewId, metrics = {}, { generateReport = true } = {}) =>
  request(`/interviews/${encodeURIComponent(interviewId)}/complete`, {
    method: "POST",
    body: JSON.stringify({ ...metrics, generateReport }),
  });

export const getInterviewResult = (interviewId) =>
  request(`/interviews/${encodeURIComponent(interviewId)}/result`);

export const getInterviewDashboardSummary = () => request("/interviews/summary");

export const getInterviewHistory = (limit = 20, offset = 0) =>
  request(`/interviews/history?limit=${limit}&offset=${offset}`);

export const renameInterview = (interviewId, displayName) =>
  request(`/interviews/${encodeURIComponent(interviewId)}`, {
    method: "PATCH",
    body: JSON.stringify({ displayName }),
  });

export const deleteInterview = (interviewId) =>
  request(`/interviews/${encodeURIComponent(interviewId)}`, {
    method: "DELETE",
  });

export const deleteInterviewHistory = () =>
  request("/interviews/history", { method: "DELETE" });
