import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Code2,
  MessageSquare,
  Pencil,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  deleteInterview,
  deleteInterviewHistory,
  getInterviewHistory,
  renameInterview,
} from "../../interview/services/interviewService";

const HISTORY_PAGE_SIZE = 20;

const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
};

const formatDuration = (seconds) => {
  if (!Number.isFinite(seconds)) return null;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
};

const clearActiveInterviewStorage = (interviewId) => {
  if (interviewId && sessionStorage.getItem("activeInterviewId") !== interviewId) return;
  [
    "activeInterviewId",
    "activeInterviewStartedAt",
    "activeInterviewQuestionApiId",
    "activeInterviewQuestionApiEnabled",
    "activeInterviewQuestionIndex",
  ].forEach((key) => sessionStorage.removeItem(key));
};

const RecentInterviews = ({ onHistoryChanged }) => {
  const [showAll, setShowAll] = useState(false);
  const [historyInterviews, setHistoryInterviews] = useState([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [actionError, setActionError] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [renamingInterview, setRenamingInterview] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const navigate = useNavigate();
  const visibleInterviews = showAll ? historyInterviews : historyInterviews.slice(0, 5);

  useEffect(() => {
    let active = true;

    const loadHistory = async () => {
      setHistoryLoading(true);
      setHistoryError("");
      try {
        const response = await getInterviewHistory(HISTORY_PAGE_SIZE, historyOffset);
        if (!active) return;
        setHistoryInterviews(response.interviews || []);
        setHistoryTotal(response.total || 0);
      } catch (requestError) {
        if (active) setHistoryError(requestError.message || "Unable to load interview history.");
      } finally {
        if (active) setHistoryLoading(false);
      }
    };

    loadHistory();
    return () => { active = false; };
  }, [historyOffset, historyRevision]);

  const openRename = (interview) => {
    setActionError("");
    setRenamingInterview(interview);
    setRenameValue(interview.title || interview.role || "");
  };

  const saveRename = async (event) => {
    event.preventDefault();
    if (!renamingInterview || !renameValue.trim()) return;

    try {
      setActionBusy(true);
      setActionError("");
      const { interview } = await renameInterview(renamingInterview.id, renameValue.trim());
      setHistoryInterviews((current) => current.map((item) =>
        item.id === renamingInterview.id ? { ...item, title: interview.title } : item));
      setRenamingInterview(null);
      onHistoryChanged?.();
    } catch (requestError) {
      setActionError(requestError.message || "Unable to rename this interview.");
    } finally {
      setActionBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;

    try {
      setActionBusy(true);
      setActionError("");
      if (pendingDelete.type === "all") {
        await deleteInterviewHistory();
        clearActiveInterviewStorage();
        setHistoryInterviews([]);
        setHistoryTotal(0);
        setHistoryOffset(0);
        setShowAll(false);
      } else {
        await deleteInterview(pendingDelete.interview.id);
        clearActiveInterviewStorage(pendingDelete.interview.id);
        setHistoryInterviews((current) => current.filter(
          (item) => item.id !== pendingDelete.interview.id,
        ));
        setHistoryTotal((total) => Math.max(0, total - 1));
        if (historyInterviews.length === 1 && historyOffset > 0) {
          setHistoryOffset(Math.max(0, historyOffset - HISTORY_PAGE_SIZE));
        } else {
          setHistoryRevision((revision) => revision + 1);
        }
      }
      setPendingDelete(null);
      onHistoryChanged?.();
    } catch (requestError) {
      setActionError(requestError.message || "Unable to delete interview history.");
    } finally {
      setActionBusy(false);
    }
  };

  const openInterview = (interview) => {
    const status = interview.status || "completed";
    sessionStorage.setItem("activeInterviewId", interview.id);
    if (status === "completed") {
      navigate(`/interview/complete/${encodeURIComponent(interview.id)}`);
    } else if (status === "in_progress") {
      navigate("/interview/room");
    } else {
      navigate("/interview/processing");
    }
  };

  const pageStart = historyTotal ? historyOffset + 1 : 0;
  const pageEnd = Math.min(historyOffset + historyInterviews.length, historyTotal);

  return (
    <section className="border border-[#D8D2C7] bg-[#FFFDF8] p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FF5A1F]">
            History
          </p>
          <h2 className="mt-1 text-xl font-black text-[#08142E]">
            Recent Interviews
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {historyTotal > 0 && (
            <button
              type="button"
              onClick={() => {
                setActionError("");
                setPendingDelete({ type: "all" });
              }}
              className="inline-flex items-center gap-1.5 border border-[#E8B8A5] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#B93817] transition hover:bg-[#FFF1EA]"
            >
              <Trash2 size={12} aria-hidden="true" />
              Clear all
            </button>
          )}
          {historyTotal > 5 && (
            <button
              type="button"
              onClick={() => {
                if (!showAll) setHistoryOffset(0);
                setShowAll((visible) => !visible);
              }}
              aria-expanded={showAll}
              className="inline-flex items-center gap-1 border border-[#D8D2C7] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#08142E] transition hover:border-[#FF5A1F] hover:text-[#FF5A1F]"
            >
              {showAll ? "Show fewer" : "View all"}
              <ArrowRight size={12} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="max-h-[30rem] space-y-2 overflow-y-auto overscroll-contain pr-1">
        {historyLoading ? (
          <p className="border border-[#E7E2D8] p-4 text-sm text-[#64748B]" role="status">
            Loading saved interviews...
          </p>
        ) : historyError ? (
          <p className="border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">
            {historyError}
          </p>
        ) : visibleInterviews.length === 0 ? (
          <p className="border border-dashed border-[#D8D2C7] p-6 text-center text-sm text-[#64748B]">
            Your saved interviews will appear here.
          </p>
        ) : visibleInterviews.map((interview) => {
          const Icon = interview.type === "Technical" ? Code2 : MessageSquare;
          const status = interview.status || "completed";
          const statusLabel = {
            in_progress: "In progress",
            processing: "Report processing",
            failed: "Report failed",
            completed: "Completed",
          }[status] || status;
          const title = interview.title || interview.role || "Mock interview";
          return (
            <article
              key={interview.id}
              className="flex items-center gap-2 border border-[#E7E2D8] bg-[#FFFDF8] p-3 transition hover:border-[#FFB095] sm:gap-3 sm:p-4"
            >
              <button
                type="button"
                onClick={() => openInterview(interview)}
                aria-label={`Open ${statusLabel.toLowerCase()} interview for ${title}`}
                className="group min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5A1F]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center bg-[#08142E] text-white transition group-hover:bg-[#FF5A1F]">
                    <Icon size={16} aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-bold text-[#08142E]">{title}</h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
                      {interview.title && interview.role !== interview.title && (
                        <span className="truncate">{interview.role}</span>
                      )}
                      <span>{interview.type || "Mixed"}</span>
                      <span>{statusLabel}</span>
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays size={11} aria-hidden="true" />
                        {formatDate(interview.completedAt)}
                      </span>
                    </div>
                    {(interview.answeredQuestions != null || Number.isFinite(interview.durationSeconds)) && (
                      <p className="mt-1 text-xs text-[#64748B]">
                        {interview.answeredQuestions != null && interview.totalQuestions != null
                          ? `${interview.answeredQuestions}/${interview.totalQuestions} questions answered`
                          : ""}
                        {interview.answeredQuestions != null && Number.isFinite(interview.durationSeconds) ? " · " : ""}
                        {formatDuration(interview.durationSeconds) || ""}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xl font-black text-[#08142E]">
                      {interview.score == null ? "—" : `${interview.score}%`}
                    </p>
                    <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#FF5A1F]">
                      {status !== "completed"
                        ? "Status"
                        : interview.reportSkipped ? "Practice score" : "Report score"}
                    </p>
                  </div>
                </div>
              </button>
              <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
                <button
                  type="button"
                  onClick={() => openRename(interview)}
                  aria-label={`Rename ${title}`}
                  title="Rename interview"
                  className="inline-flex items-center justify-center gap-1 rounded border border-[#D8D2C7] px-2 py-1.5 text-[10px] font-semibold text-[#475569] transition hover:border-[#FF5A1F] hover:text-[#E94716]"
                >
                  <Pencil size={12} aria-hidden="true" />
                  <span className="hidden sm:inline">Rename</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActionError("");
                    setPendingDelete({ type: "one", interview });
                  }}
                  aria-label={`Delete ${title}`}
                  title="Delete interview"
                  className="inline-flex items-center justify-center gap-1 rounded border border-[#E8B8A5] px-2 py-1.5 text-[10px] font-semibold text-[#B93817] transition hover:bg-[#FFF1EA]"
                >
                  <Trash2 size={12} aria-hidden="true" />
                  <span className="hidden sm:inline">Delete</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {showAll && historyTotal > HISTORY_PAGE_SIZE && (
        <div className="mt-3 flex items-center justify-between border-t border-[#E7E2D8] pt-3">
          <button
            type="button"
            disabled={historyOffset === 0 || historyLoading}
            onClick={() => setHistoryOffset(Math.max(0, historyOffset - HISTORY_PAGE_SIZE))}
            className="inline-flex items-center gap-1 border border-[#D8D2C7] px-3 py-2 text-xs font-semibold text-[#08142E] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft size={14} aria-hidden="true" /> Previous
          </button>
          <span className="text-xs text-[#64748B]">
            {pageStart}–{pageEnd} of {historyTotal}
          </span>
          <button
            type="button"
            disabled={historyOffset + HISTORY_PAGE_SIZE >= historyTotal || historyLoading}
            onClick={() => setHistoryOffset(historyOffset + HISTORY_PAGE_SIZE)}
            className="inline-flex items-center gap-1 border border-[#D8D2C7] px-3 py-2 text-xs font-semibold text-[#08142E] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Next <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {renamingInterview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#08142E]/45 px-4" role="presentation">
          <form
            onSubmit={saveRename}
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-interview-title"
            className="w-full max-w-md border border-[#D8D2C7] bg-[#FFFDF8] p-6 shadow-xl"
          >
            <h3 id="rename-interview-title" className="text-lg font-black text-[#08142E]">
              Rename interview
            </h3>
            <label htmlFor="interview-display-name" className="mt-4 block text-xs font-semibold text-[#475569]">
              Interview name
            </label>
            <input
              id="interview-display-name"
              autoFocus
              maxLength={80}
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              className="mt-2 w-full border border-[#D8D2C7] bg-white px-3 py-2.5 text-sm text-[#08142E] outline-none focus:border-[#FF5A1F]"
            />
            {actionError && <p className="mt-2 text-xs text-red-700" role="alert">{actionError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setRenamingInterview(null)}
                className="border border-[#D8D2C7] px-4 py-2 text-xs font-semibold text-[#475569] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={actionBusy || !renameValue.trim()}
                className="bg-[#FF5A1F] px-4 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {actionBusy ? "Saving..." : "Save name"}
              </button>
            </div>
          </form>
        </div>
      )}

      {pendingDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#08142E]/45 px-4" role="presentation">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-interview-title"
            aria-describedby="delete-interview-description"
            className="w-full max-w-md border border-[#D8D2C7] bg-[#FFFDF8] p-6 shadow-xl"
          >
            <h3 id="delete-interview-title" className="text-lg font-black text-[#08142E]">
              {pendingDelete.type === "all" ? "Clear all interview history?" : "Delete this interview?"}
            </h3>
            <p id="delete-interview-description" className="mt-3 text-sm leading-6 text-[#64748B]">
              {pendingDelete.type === "all"
                ? `This permanently deletes all ${historyTotal} saved interview records, answers, and reports.`
                : `This permanently deletes “${pendingDelete.interview.title || pendingDelete.interview.role}” and its saved answers and report.`}
              {" "}This action cannot be undone.
            </p>
            {actionError && <p className="mt-2 text-xs text-red-700" role="alert">{actionError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setPendingDelete(null)}
                className="border border-[#D8D2C7] px-4 py-2 text-xs font-semibold text-[#475569] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={confirmDelete}
                className="bg-[#B93817] px-4 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {actionBusy ? "Deleting..." : pendingDelete.type === "all" ? "Delete all" : "Delete interview"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export default RecentInterviews;
