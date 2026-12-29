import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  CircleAlert,
  Clock3,
  LoaderCircle,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { completeInterview, getInterviewResult } from "../services/interviewService";

const formatElapsed = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
};

const processingPhases = {
  queued: "Waiting for the report worker",
  loading_answers: "Loading your saved answers",
  generating_report: "Analyzing answers and camera signals",
  saving_report: "Saving your personalized report",
  completed: "Your report is ready",
};
const processingSteps = ["queued", "loading_answers", "generating_report", "saving_report"];

const InterviewProcessing = () => {
  const navigate = useNavigate();
  const [error, setError] = useState(() =>
    sessionStorage.getItem("activeInterviewId") ? "" : "No interview session was found to process.");
  const [processingFailed, setProcessingFailed] = useState(false);
  const [pollAttempt, setPollAttempt] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [reportProgress, setReportProgress] = useState(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const startedAt = Date.now();
    const interval = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [pollAttempt]);

  useEffect(() => {
    let active = true;
    let timer;
    const interviewId = sessionStorage.getItem("activeInterviewId");
    if (!interviewId) return () => { active = false; };

    const poll = async () => {
      try {
        const { interview } = await getInterviewResult(interviewId);
        if (!active) return;
        setError("");
        setReportProgress(interview.session_state?.report_progress || null);
        if (interview.status === "completed") {
          navigate(`/interview/complete/${encodeURIComponent(interviewId)}`, { replace: true });
          return;
        }
        if (interview.status === "failed") {
          setProcessingFailed(true);
          setError(interview.processing_error || "The report could not be generated.");
          return;
        }
        if (interview.status !== "processing") {
          setError("The interview is not queued for report processing.");
          return;
        }
        timer = setTimeout(poll, 1800);
      } catch (requestError) {
        if (active) {
          setError(requestError.message || "Unable to check report processing status.");
          timer = setTimeout(poll, 3000);
        }
      }
    };
    poll();

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [navigate, pollAttempt]);

  const expectedDurationSeconds = Math.max(1, Number(reportProgress?.expectedDurationSeconds) || 30);
  const reportedPercent = Math.min(99, Math.max(0, Number(reportProgress?.percent) || 5));
  const isTakingLonger = elapsedSeconds >= expectedDurationSeconds;
  const estimatedPercent = Math.min(89, Math.round((elapsedSeconds / expectedDurationSeconds) * 89));
  const progressPercent = Math.max(reportedPercent, estimatedPercent);
  const estimatedRemainingSeconds = Math.max(0, expectedDurationSeconds - elapsedSeconds);
  const phaseLabel = processingPhases[reportProgress?.phase] || processingPhases.queued;
  const activeStep = Math.max(0, processingSteps.indexOf(reportProgress?.phase));

  const retryReport = async () => {
    const interviewId = sessionStorage.getItem("activeInterviewId");
    if (!interviewId) return;
    try {
      setRetrying(true);
      await completeInterview(interviewId);
      setProcessingFailed(false);
      setError("");
      setPollAttempt((attempt) => attempt + 1);
    } catch (requestError) {
      setError(requestError.message || "Unable to retry report processing.");
    } finally {
      setRetrying(false);
    }
  };

  return (
    <main
      className="min-h-screen bg-[#F7F3EB] px-4 py-6 text-[#08142E] sm:px-6 lg:px-10"
      style={{
        backgroundImage: "linear-gradient(rgba(15,23,42,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(15,23,42,0.025) 1px, transparent 1px)",
        backgroundSize: "34px 34px",
      }}
    >
      <div className="mx-auto max-w-5xl">
        <header className="mb-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center bg-[#02081F] text-sm font-black text-white">
              IA
            </div>
            <div>
              <p className="text-sm font-black tracking-[-0.035em]">Interview Assistant</p>
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#8A94A5]">Personalized report</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="flex items-center gap-2 border border-[#D8D2C7] bg-[#FFFDF8] px-4 py-2.5 text-xs font-bold uppercase tracking-[0.12em] transition hover:border-[#FF5A1F] hover:text-[#FF5A1F]"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Dashboard
          </button>
        </header>

        <section className="overflow-hidden border border-[#D8D2C7] bg-[#FFFDF8] shadow-[0_12px_40px_rgba(8,20,46,0.06)]">
          <div className="grid lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="p-6 sm:p-9 lg:p-12">
              <div className="mb-7 flex items-center gap-3">
                <span className={`flex h-11 w-11 items-center justify-center ${
                  error ? "bg-[#FFF0E9] text-[#C44218]" : "bg-[#FFF0E9] text-[#FF5A1F]"
                }`} aria-hidden="true">
                  {error
                    ? <CircleAlert size={21} />
                    : <LoaderCircle size={21} className="animate-spin" />}
                </span>
                <p className="text-[10px] font-bold uppercase tracking-[0.26em] text-[#E94716]">
                  {error ? "Report status" : "Your interview is complete"}
                </p>
              </div>

              <h1 className="max-w-2xl text-3xl font-black leading-tight tracking-[-0.045em] sm:text-4xl lg:text-5xl">
                {error ? "Your report needs another try." : "Turning your answers into a plan."}
              </h1>
              <p className="mt-4 max-w-xl text-sm leading-7 text-[#64748B]" role={error ? "alert" : "status"}>
                {error || "We’re reviewing your saved answers and preparing practical feedback for your next interview."}
              </p>

              {error ? (
                <div className="mt-7 border-l-[3px] border-[#FF5A1F] bg-[#FFF5EE] p-4">
                  <p className="text-xs font-bold uppercase tracking-[0.15em] text-[#B83B15]">
                    {processingFailed ? "Report generation failed" : "Unable to check report status"}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-[#64748B]">
                    {processingFailed
                      ? "Your interview answers are saved. Retry the report after confirming the interview worker is running."
                      : "Your interview is still saved. Return to the dashboard or try checking again."}
                  </p>
                  <div className="mt-5 flex flex-wrap gap-3">
                    {processingFailed && (
                      <button
                        type="button"
                        onClick={retryReport}
                        disabled={retrying}
                        className="flex items-center gap-2 bg-[#02081F] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#FF4B16] disabled:cursor-wait disabled:opacity-60"
                      >
                        <RefreshCw size={15} className={retrying ? "animate-spin" : ""} aria-hidden="true" />
                        {retrying ? "Re-queueing report..." : "Retry report"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate("/dashboard")}
                      className="border border-[#D8D2C7] bg-[#FFFDF8] px-5 py-3 text-sm font-semibold transition hover:border-[#FF5A1F] hover:text-[#E94716]"
                    >
                      Return to dashboard
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mt-8">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[#08142E]" role="status">{phaseLabel}</p>
                      <p className="text-xs font-semibold tabular-nums text-[#64748B]">
                        {isTakingLonger
                          ? "Taking longer than expected"
                          : `About ${progressPercent}% complete`}
                      </p>
                    </div>
                    <div
                      className="h-2 overflow-hidden bg-[#E8E3D8]"
                      role="progressbar"
                      aria-label="Estimated report progress"
                      aria-valuemin={isTakingLonger ? undefined : 0}
                      aria-valuemax={isTakingLonger ? undefined : 100}
                      aria-valuenow={isTakingLonger ? undefined : progressPercent}
                      aria-valuetext={isTakingLonger
                        ? `Report is still processing. ${formatElapsed(elapsedSeconds)} elapsed.`
                        : undefined}
                    >
                      <div
                        className={isTakingLonger
                          ? "report-progress-indeterminate h-full bg-[#FF5A1F]"
                          : "h-full bg-[#FF5A1F] transition-[width] duration-700"}
                        style={isTakingLonger ? undefined : { width: `${progressPercent}%` }}
                      />
                    </div>
                  </div>

                  <ol className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {processingSteps.map((step, index) => {
                      const complete = index < activeStep;
                      const active = index === activeStep;
                      return (
                        <li
                          key={step}
                          className={`border p-3 ${
                            active
                              ? "border-[#FF5A1F] bg-[#FFF5EE]"
                              : complete
                                ? "border-[#D8D2C7] bg-[#F7F3EB]"
                                : "border-[#E7E2D8] bg-[#FFFDF8]"
                          }`}
                        >
                          <span className={`flex h-6 w-6 items-center justify-center text-[10px] font-bold ${
                            complete || active ? "bg-[#02081F] text-white" : "bg-[#E8E3D8] text-[#64748B]"
                          }`}>
                            {complete ? <Check size={13} aria-label="Complete" /> : `0${index + 1}`}
                          </span>
                          <span className={`mt-3 block text-[10px] font-bold uppercase tracking-[0.1em] ${
                            active ? "text-[#E94716]" : "text-[#64748B]"
                          }`}>
                            {processingPhases[step]}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                  {isTakingLonger && (
                    <p className="mt-4 text-xs leading-5 text-[#64748B]" role="status">
                      {reportProgress?.phase === "queued"
                        ? "Your report is queued. Make sure the backend interview worker is running."
                        : "AI response times can vary. Keep this page open while the report finishes."}
                    </p>
                  )}
                  <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-[#E7E2D8] pt-5 text-xs text-[#64748B]">
                    <p className="flex items-center gap-2">
                      <Clock3 size={15} aria-hidden="true" />
                      Elapsed <span className="font-bold tabular-nums text-[#08142E]">{formatElapsed(elapsedSeconds)}</span>
                    </p>
                    <p className="flex items-center gap-2">
                      <Sparkles size={15} className="text-[#FF5A1F]" aria-hidden="true" />
                      {estimatedRemainingSeconds
                        ? `Estimated ${formatElapsed(estimatedRemainingSeconds)} remaining`
                        : "Still working"}
                    </p>
                  </div>
                  <p className="mt-4 text-[10px] leading-5 text-[#8A94A5]">
                    Progress and time remaining are estimates and may change while your report is being generated.
                  </p>
                </>
              )}
            </div>

            <aside className="flex flex-col justify-between border-t border-[#D8D2C7] bg-[#F7F3EB] p-6 sm:p-8 lg:border-l lg:border-t-0">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#E94716]">What happens next</p>
                <div className="mt-5 space-y-5">
                  <div className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center bg-[#02081F] text-xs font-bold text-white">1</span>
                    <p className="text-sm leading-6 text-[#64748B]">Your saved answers are matched with the interview rubric.</p>
                  </div>
                  <div className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center bg-[#02081F] text-xs font-bold text-white">2</span>
                    <p className="text-sm leading-6 text-[#64748B]">Feedback and category scores are prepared.</p>
                  </div>
                  <div className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center bg-[#FF5A1F] text-xs font-bold text-white">3</span>
                    <p className="text-sm leading-6 text-[#64748B]">Your report will open automatically when it’s ready.</p>
                  </div>
                </div>
              </div>
              <div className="mt-8 border-t border-[#D8D2C7] pt-5">
                <p className="text-xs font-bold text-[#08142E]">Your interview is saved</p>
                <p className="mt-1 text-xs leading-5 text-[#64748B]">You can safely leave and find this session in dashboard history.</p>
              </div>
            </aside>
          </div>
        </section>
      </div>
    </main>
  );
};

export default InterviewProcessing;
