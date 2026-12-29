import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowLeft,
  Award,
  CalendarDays,
  ChevronDown,
  Clock3,
  FileText,
  Sparkles,
} from "lucide-react";
import { getInterviewResult } from "../services/interviewService";
import { normalizeInterviewReport } from "../services/normalizeInterviewReport";

const formatDuration = (seconds) => {
  if (seconds == null) return "Not recorded";
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
};

const InterviewComplete = () => {
  const { interviewId: routeInterviewId } = useParams();
  const interviewId = routeInterviewId || sessionStorage.getItem("activeInterviewId");

  return (
    <InterviewCompleteReport
      key={interviewId || "missing"}
      interviewId={interviewId}
    />
  );
};

const InterviewCompleteReport = ({ interviewId }) => {
  const navigate = useNavigate();
  const reportRef = useRef(null);
  const [interviewRecord, setInterviewRecord] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(Boolean(interviewId));
  const [error, setError] = useState(
    interviewId ? "" : "No saved interview result was found. Complete an interview to see your report.",
  );

  useEffect(() => {
    let active = true;
    if (!interviewId) {
      return undefined;
    }

    getInterviewResult(interviewId)
      .then(({ interview: savedInterview, answers }) => {
        if (active && savedInterview.status === "completed") {
          setInterviewRecord(savedInterview);
          setResult(normalizeInterviewReport(savedInterview, answers));
        } else if (active) {
          setError("This interview has not been completed yet.");
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [interviewId]);

  const metrics = result
    ? [
      {
        label: "Question coverage",
        value: `${result.answeredQuestions}/${result.totalQuestions}`,
        percentage: result.completionRate,
      },
      {
        label: "Average answer length",
        value: `${result.averageWordsPerAnswer} words`,
        percentage: Math.min(100, result.averageWordsPerAnswer),
      },
      {
        label: "Average response time",
        value: formatDuration(result.averageResponseSeconds),
        percentage: result.averageResponseSeconds == null
          ? 0
          : Math.min(100, Math.round((result.averageResponseSeconds / 120) * 100)),
      },
      {
        label: "Average speaking pace",
        value: result.communicationMetrics?.wordsPerMinute != null
          ? `${result.communicationMetrics.wordsPerMinute} wpm`
          : result.averageWordsPerMinute == null
          ? "Not recorded"
          : `${result.averageWordsPerMinute} wpm`,
        percentage: result.communicationMetrics?.wordsPerMinute != null
          ? Math.min(100, Math.round(result.communicationMetrics.wordsPerMinute / 2))
          : result.averageWordsPerMinute == null
          ? 0
          : Math.min(100, Math.round(result.averageWordsPerMinute / 2)),
      },
      ...(result.cameraMetrics
        ? [
          {
            label: "Face visible in camera samples",
            value: `${result.cameraMetrics.faceVisiblePercent}%`,
            percentage: result.cameraMetrics.faceVisiblePercent,
          },
          {
            label: "Camera-facing estimate",
            value: result.cameraMetrics.averageCameraFacingEstimate == null
              ? "No face samples"
              : `${result.cameraMetrics.averageCameraFacingEstimate}%`,
            percentage: result.cameraMetrics.averageCameraFacingEstimate ?? 0,
          },
          {
            label: "Looking away estimate",
            value: `${result.cameraMetrics.lookingAwayPercent}%`,
            percentage: result.cameraMetrics.lookingAwayPercent,
          },
          {
            label: "Head stability",
            value: result.cameraMetrics.averageHeadStability == null
              ? "No face samples"
              : `${result.cameraMetrics.averageHeadStability}%`,
            percentage: result.cameraMetrics.averageHeadStability ?? 0,
          },
          {
            label: "Facial engagement estimate",
            value: result.cameraMetrics.averageFacialEngagement == null
              ? "No face samples"
              : `${result.cameraMetrics.averageFacialEngagement}%`,
            percentage: result.cameraMetrics.averageFacialEngagement ?? 0,
          },
          {
            label: "Relative head movement",
            value: result.cameraMetrics.averageHeadMovement == null
              ? "No face samples"
              : `${result.cameraMetrics.averageHeadMovement}/100`,
            percentage: Math.min(100, result.cameraMetrics.averageHeadMovement ?? 0),
          },
          {
            label: "Behavioral signal estimate",
            value: result.cameraMetrics.behavioralStressIndicator == null
              ? "No face samples"
              : `${result.cameraMetrics.behavioralStressIndicator}%`,
            percentage: result.cameraMetrics.behavioralStressIndicator ?? 0,
          },
          {
            label: "Blinking",
            value: `${result.cameraMetrics.blinkCount} blinks · ${result.cameraMetrics.blinkRatePerMinute}/min`,
            percentage: Math.min(100, result.cameraMetrics.blinkRatePerMinute * 2),
          },
          {
            label: "Phone detection",
            value: result.cameraMetrics.phoneDetectionAvailable
              ? `${result.cameraMetrics.phoneWarningCount} warning${result.cameraMetrics.phoneWarningCount === 1 ? "" : "s"}`
              : "Unavailable",
            percentage: result.cameraMetrics.phoneDetectionAvailable
              ? Math.min(100, result.cameraMetrics.phoneWarningCount * 50)
              : 0,
          },
        ]
        : []),
      ...(result.audioMetrics
        ? [
          {
            label: "Speaking time",
            value: formatDuration(result.audioMetrics.speakingSeconds),
            percentage: result.durationSeconds
              ? Math.min(100, Math.round((result.audioMetrics.speakingSeconds / result.durationSeconds) * 100))
              : 0,
          },
          {
            label: "Long pauses detected",
            value: String(result.audioMetrics.longPauses),
            percentage: 0,
          },
        ]
        : []),
    ]
    : [];
  const questionReviews = result?.questionReviews || [];
  const interviewDate = interviewRecord?.completed_at ||
    interviewRecord?.started_at ||
    interviewRecord?.created_at;
  const overallScore = result?.overallScore ?? result?.score;
  const mainMetrics = metrics.slice(0, 4);
  const signalMetrics = metrics.slice(4);

  return (
    <main
      className="min-h-screen bg-[#F7F3EB] px-4 py-6 text-[#08142E] sm:px-6 lg:px-10"
      style={{
        backgroundImage: "linear-gradient(rgba(15,23,42,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(15,23,42,0.025) 1px, transparent 1px)",
        backgroundSize: "34px 34px",
      }}
    >
      <div className="mx-auto max-w-7xl">
        <header className="mb-8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center bg-[#02081F] text-sm font-black text-white">
              IA
            </div>
            <div>
              <p className="text-sm font-black tracking-[-0.035em]">Interview Assistant</p>
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#8A94A5]">Performance report</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="flex items-center gap-2 border border-[#D8D2C7] bg-[#FFFDF8] px-4 py-2.5 text-xs font-bold uppercase tracking-[0.12em] transition hover:border-[#FF5A1F] hover:text-[#E94716]"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Dashboard
          </button>
        </header>

        {loading ? (
          <section className="border border-[#D8D2C7] bg-[#FFFDF8] p-8 text-sm text-[#64748B]" role="status">
            Loading your saved report...
          </section>
        ) : error ? (
          <section className="border border-[#E7B8A5] bg-[#FFF5EE] p-8">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#E94716]">Report unavailable</p>
            <p className="mt-3 text-sm leading-6 text-[#64748B]" role="alert">{error}</p>
            <button
              type="button"
              onClick={() => navigate("/dashboard")}
              className="mt-6 bg-[#02081F] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#FF4B16]"
            >
              Return to dashboard
            </button>
          </section>
        ) : result && (
          <>
            {result.answeredQuestions === 0 && (
              <div className="mb-5 border border-[#E8C6B4] bg-[#FFF5EE] px-5 py-4 text-sm leading-6 text-[#71442F]" role="status">
                No answers were recorded, so this interview was not scored and no answer-based report was generated.
              </div>
            )}
            {result.reportSkipped && result.answeredQuestions > 0 && (
              <div className="mb-5 border border-[#E8C6B4] bg-[#FFF5EE] px-5 py-4 text-sm leading-6 text-[#71442F]" role="status">
                AI report generation was skipped for testing. This local summary uses saved answers and interview metrics only.
              </div>
            )}
            <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="border border-[#D8D2C7] bg-[#FFFDF8] p-6 sm:p-9 lg:p-11">
                <p className="mb-5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.25em] text-[#E94716]">
                  <span className="h-[2px] w-7 bg-[#FF5A1F]" />
                  {result.reportSkipped ? "Local summary · AI report skipped" : "Interview report · Complete"}
                </p>
                <h1 className="max-w-3xl text-3xl font-black leading-tight tracking-[-0.05em] sm:text-4xl lg:text-5xl">
                  {interviewRecord?.configuration?.displayName ||
                    interviewRecord?.configuration?.role ||
                    "Your interview"}<br />
                  <span className="text-[#FF5A1F]">performance review.</span>
                </h1>
                <p className="mt-5 max-w-2xl text-sm leading-7 text-[#64748B]">
                  {result.answeredQuestions === 0
                    ? "No score or answer-specific coaching is available because no answers were recorded."
                    : result.reportSkipped
                    ? "Review your practice activity, saved answers, and locally calculated metrics. No AI coaching report was requested."
                    : result.overallScore == null
                    ? "Review your practice activity, answer history, and a focused plan for your next session."
                    : "A practical review of your interview answers, strengths, and next steps."}
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#64748B]">
                  {interviewDate && (
                    <span className="flex items-center gap-2">
                      <CalendarDays size={14} className="text-[#FF5A1F]" aria-hidden="true" />
                      {new Intl.DateTimeFormat(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(interviewDate))}
                    </span>
                  )}
                  <span className="flex items-center gap-2">
                    <Clock3 size={14} className="text-[#FF5A1F]" aria-hidden="true" />
                    {formatDuration(result.durationSeconds)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  className="mt-8 inline-flex items-center gap-2 bg-[#02081F] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#FF4B16]"
                >
                  <FileText size={16} aria-hidden="true" />
                  Explore full analysis
                  <ArrowDown size={14} aria-hidden="true" />
                </button>
              </div>

              <aside className="relative flex flex-col justify-between overflow-hidden bg-[#02081F] p-7 text-white sm:p-9">
                <div className="absolute right-0 top-0 h-1 w-24 bg-[#FF5A1F]" />
                <div>
                  <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-[#FF8A61]">
                    <Award size={15} aria-hidden="true" />
                    {result.answeredQuestions === 0
                      ? "Not scored"
                      : result.reportSkipped
                        ? "Practice score"
                        : result.overallScore == null ? "Score unavailable" : "Overall score"}
                  </p>
                  <p className="mt-7 text-7xl font-black tracking-[-0.07em] text-[#FFFDF8] sm:text-8xl">
                    {overallScore ?? "—"}
                    {overallScore != null && (
                      <span className="ml-2 text-2xl font-semibold tracking-normal text-[#9AA3B1]">/100</span>
                    )}
                  </p>
                  <div className="mt-6 h-2 bg-white/15">
                    <div
                      className="h-full bg-[#FF5A1F]"
                      style={{ width: `${Math.min(100, Math.max(0, Number(overallScore) || 0))}%` }}
                    />
                  </div>
                  <p className="mt-4 text-xs leading-6 text-[#C6CED8]">
                    {result.answeredQuestions === 0
                      ? "A score requires at least one recorded answer."
                      : result.reportSkipped || result.overallScore == null
                      ? "Based on question coverage and answer length; it does not assess technical correctness."
                      : "AI-assisted coaching feedback based on your answers and interview rubric."}
                  </p>
                </div>
                {result.cameraMetrics && (
                  <p className="mt-8 border-t border-white/15 pt-4 text-[11px] leading-5 text-[#A7B3C5]">
                    Camera metrics are on-device estimates, not a medical or personality assessment. Frames were not uploaded.
                  </p>
                )}
              </aside>
            </section>

            <section className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {mainMetrics.map((metric) => (
                <article key={metric.label} className="border border-[#D8D2C7] bg-[#FFFDF8] p-4 sm:p-5">
                  <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#8A94A5]">{metric.label}</p>
                  <p className="mt-2 text-xl font-black tracking-tight text-[#08142E] sm:text-2xl">{metric.value}</p>
                  <div className="mt-3 h-1 bg-[#E8E3D8]">
                    <div
                      className="h-full bg-[#FF5A1F]"
                      style={{ width: `${Math.min(100, Math.max(0, metric.percentage || 0))}%` }}
                    />
                  </div>
                </article>
              ))}
            </section>

            {result.categoryBreakdown?.length > 0 && (
              <section ref={reportRef} className="mt-10 scroll-mt-6">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#E94716]">Performance snapshot</p>
                    <h2 className="mt-1 text-2xl font-black tracking-tight">Category breakdown</h2>
                  </div>
                  <p className="text-xs text-[#64748B]">Scores are coaching guidance, not a hiring decision.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {result.categoryBreakdown.map((category) => (
                    <article key={category.category} className="border border-[#D8D2C7] bg-[#FFFDF8] p-5">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-sm font-bold text-[#08142E]">{category.category}</h3>
                        <span className="text-lg font-black text-[#E94716]">{category.score}<span className="text-xs text-[#8A94A5]">/100</span></span>
                      </div>
                      <div className="mt-3 h-1.5 bg-[#E8E3D8]">
                        <div
                          className="h-full bg-[#FF5A1F]"
                          style={{ width: `${Math.min(100, Math.max(0, Number(category.score) || 0))}%` }}
                        />
                      </div>
                      <p className="mt-3 text-xs leading-6 text-[#64748B]">{category.summary}</p>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {signalMetrics.length > 0 && (
              <section className="mt-10">
                <div className="mb-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#E94716]">Optional signals</p>
                  <h2 className="mt-1 text-2xl font-black tracking-tight">Communication &amp; camera</h2>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {signalMetrics.map((metric) => (
                    <article key={metric.label} className="border border-[#D8D2C7] bg-[#FFFDF8] p-5">
                      <div className="flex justify-between gap-4 text-sm">
                        <span className="font-semibold">{metric.label}</span>
                        <span className="font-bold text-[#E94716]">{metric.value}</span>
                      </div>
                      <div className="mt-3 h-1.5 bg-[#E8E3D8]">
                        <div
                          className="h-full bg-[#FF5A1F]"
                          style={{ width: `${Math.min(100, Math.max(0, metric.percentage || 0))}%` }}
                        />
                      </div>
                    </article>
                  ))}
                </div>
                <p className="mt-3 text-[11px] leading-5 text-[#8A94A5]">
                  Visual and audio signals are estimates based on available device telemetry and should not be read as personality or clinical measures.
                </p>
              </section>
            )}

            <section className="mt-10 grid items-start gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
              <div>
                <div className="mb-4 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#E94716]">Answer review</p>
                    <h2 className="mt-1 text-2xl font-black tracking-tight">
                      {result.reportSkipped ? "Saved question answers" : "Question-by-question feedback"}
                    </h2>
                  </div>
                  <span className="text-xs font-semibold text-[#64748B]">{questionReviews.length} questions</span>
                </div>
                {questionReviews.length > 0 ? (
                  <div className="space-y-3">
                    {questionReviews.map((review, index) => {
                      const answer = result.answers?.[index];
                      const evaluation = result.turnEvaluations?.find((item) => item.questionIndex === index);
                      const telemetry = evaluation?.telemetry;
                      const scores = evaluation
                        ? ["accuracy", "clarity", "depth", "confidence"]
                          .filter((key) => Number.isFinite(evaluation[key]))
                          .map((key) => ({
                            label: key[0].toUpperCase() + key.slice(1),
                            value: evaluation[key],
                          }))
                        : [];
                      return (
                        <details
                          key={`${index}-${review.question}`}
                          open={index === 0}
                          className="group border border-[#D8D2C7] bg-[#FFFDF8]"
                        >
                          <summary className="flex cursor-pointer list-none items-start justify-between gap-4 p-4 sm:p-5">
                            <span>
                              <span className="block text-[9px] font-bold uppercase tracking-[0.18em] text-[#E94716]">
                                Question {String(index + 1).padStart(2, "0")} · {answer?.wordCount ?? 0} words
                                {answer?.durationSeconds ? ` · ${formatDuration(answer.durationSeconds)}` : ""}
                              </span>
                              <span className="mt-2 block text-sm font-bold leading-6 text-[#08142E]">{review.question}</span>
                            </span>
                            {evaluation && (
                              <span className="shrink-0 border border-[#E7E2D8] bg-[#F7F3EB] px-3 py-1 text-[10px] font-bold text-[#08142E]">
                                {evaluation.score}/100
                              </span>
                            )}
                            <ChevronDown
                              size={16}
                              className="mt-1 shrink-0 text-[#E94716] transition-transform group-open:rotate-180"
                              aria-hidden="true"
                            />
                          </summary>
                          <div className="border-t border-[#E7E2D8] p-4 sm:p-5">
                            <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#8A94A5]">Your answer</p>
                            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#475569]">
                              {review.answer || answer?.answer || "No answer was recorded."}
                            </p>
                            {!result.reportSkipped && scores.length > 0 && (
                              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                                {scores.map((score) => (
                                  <div key={score.label} className="border border-[#E7E2D8] bg-[#F7F3EB] p-3 text-xs">
                                    <p className="text-[#64748B]">{score.label}</p>
                                    <p className="mt-1 font-bold text-[#08142E]">{score.value}/100</p>
                                  </div>
                                ))}
                              </div>
                            )}
                            {!result.reportSkipped && evaluation?.strengths?.length > 0 && (
                              <div className="mt-4">
                                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#8A94A5]">Strengths</p>
                                <ul className="mt-2 space-y-1 text-sm leading-6 text-[#475569]">
                                  {evaluation.strengths.map((point) => <li key={point}>• {point}</li>)}
                                </ul>
                              </div>
                            )}
                            {!result.reportSkipped && (
                              <div className="mt-4 grid gap-4 md:grid-cols-2">
                                <div>
                                  <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#8A94A5]">What went well</p>
                                  <p className="mt-2 text-sm leading-6 text-[#475569]">{review.whatWentWell}</p>
                                </div>
                                <div>
                                  <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#8A94A5]">Points to strengthen</p>
                                  {review.missedPoints.length > 0 ? (
                                    <ul className="mt-2 space-y-1 text-sm leading-6 text-[#475569]">
                                      {review.missedPoints.map((point) => <li key={point}>• {point}</li>)}
                                    </ul>
                                  ) : <p className="mt-2 text-sm leading-6 text-[#475569]">No specific gaps were flagged.</p>}
                                </div>
                              </div>
                            )}
                            {!result.reportSkipped && evaluation?.feedback && (
                              <p className="mt-4 border-l-2 border-[#FF5A1F] bg-[#F7F3EB] p-3 text-sm leading-6 text-[#475569]">
                                {evaluation.feedback}
                              </p>
                            )}
                            {telemetry && (
                              <p className="mt-4 text-[11px] leading-5 text-[#8A94A5]">
                                Answer signals: {telemetry.wordsPerMinute ?? "—"} words/min · {telemetry.fillerWordCount ?? "—"} filler words · {telemetry.pauseDurationSeconds ?? "—"}s pauses
                              </p>
                            )}
                            {result.reportSkipped ? (
                              <p className="mt-4 text-xs text-[#8A94A5]">
                                AI coaching feedback was not requested for this interview.
                              </p>
                            ) : (
                              <div className="mt-5 border-t border-[#E7E2D8] pt-4">
                                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#E94716]">Example answer</p>
                                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#475569]">{review.idealSampleAnswer}</p>
                              </div>
                            )}
                          </div>
                        </details>
                      );
                    })}
                  </div>
                ) : (
                  <p className="border border-dashed border-[#D8D2C7] bg-[#FFFDF8] p-6 text-sm text-[#64748B]">
                    Question-by-question feedback is not available for this report.
                  </p>
                )}
              </div>

              {result.improvementPlan7Days?.length > 0 && (
                <aside className="border border-[#D8D2C7] bg-[#FFFDF8] p-5 sm:p-6">
                  <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#E94716]">
                    <Sparkles size={15} aria-hidden="true" />
                    Keep building
                  </p>
                  <h2 className="mt-2 text-xl font-black tracking-tight">Your 7-day plan</h2>
                  <p className="mt-2 text-xs leading-5 text-[#64748B]">Small, focused practice steps based on this session.</p>
                  <ol className="mt-5 space-y-2">
                    {result.improvementPlan7Days.map((item) => (
                      <li key={item.day} className="flex gap-3 border border-[#E7E2D8] bg-[#F7F3EB] p-3">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center bg-[#02081F] text-[10px] font-bold text-white">
                          {String(item.day).padStart(2, "0")}
                        </span>
                        <div>
                          <p className="text-xs font-bold text-[#08142E]">{item.focus}</p>
                          <p className="mt-1 text-xs leading-5 text-[#64748B]">{item.activity}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </aside>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
};

export default InterviewComplete;
