import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, FileSearch, MoveLeft, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { getCurrentSession } from "../../auth/services/authService";
import ResumeReviewDetails from "./ResumeReviewDetails";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";
const PAGE_SIZE = 20;

const request = async (url, options = {}) => {
  const session = await getCurrentSession();
  if (!session?.access_token) {
    throw new Error("Please sign in again to view your resume reviews.");
  }

  const response = await fetch(`${API_URL}${url}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      ...options.headers,
    },
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.message || "Unable to load resume reviews.");
  }
  return data;
};

const formatDate = (date) => new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
}).format(new Date(date));

const ResumeReviewHistory = () => {
  const [reviews, setReviews] = useState([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedReview, setSelectedReview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;

    const loadReviews = async () => {
      setLoading(true);
      setListError("");
      try {
        const data = await request(`/api/resume/reviews?limit=${PAGE_SIZE}&offset=${offset}`);
        if (cancelled) return;
        const reviewCount = data.total ?? 0;
        setReviews(data.reviews ?? []);
        setTotal(reviewCount);
      } catch (error) {
        if (!cancelled) setListError(error.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadReviews();
    return () => { cancelled = true; };
  }, [offset]);

  useEffect(() => {
    if (!selectedId) {
      return undefined;
    }

    let cancelled = false;
    const loadDetail = async () => {
      setDetailLoading(true);
      setDetailError("");
      try {
        const data = await request(`/api/resume/reviews/${encodeURIComponent(selectedId)}`);
        if (!cancelled) setSelectedReview(data.review);
      } catch (error) {
        if (!cancelled) setDetailError(error.message);
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    };

    loadDetail();
    return () => { cancelled = true; };
  }, [selectedId]);

  const changePage = (nextOffset) => {
    setSelectedId(null);
    setSelectedReview(null);
    setOffset(nextOffset);
  };

  const deleteReview = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setActionError("");
    try {
      if (deleteTarget === "all") {
        await request("/api/resume/reviews", { method: "DELETE" });
        setReviews([]);
        setTotal(0);
        setOffset(0);
        setSelectedId(null);
        setSelectedReview(null);
      } else {
        await request(`/api/resume/reviews/${encodeURIComponent(deleteTarget)}`, { method: "DELETE" });
        setReviews((current) => current.filter((review) => review.id !== deleteTarget));
        setTotal((current) => Math.max(0, current - 1));
        if (selectedId === deleteTarget) {
          setSelectedId(null);
          setSelectedReview(null);
        }
        if (reviews.length === 1 && offset > 0) {
          setOffset(Math.max(0, offset - PAGE_SIZE));
        }
      }
      setDeleteTarget(null);
    } catch (error) {
      setActionError(error.message || "Unable to delete resume history.");
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <section
      id="resume-review-history"
      className="border border-[#D8D2C7] bg-[#FFFDF8] p-5 md:p-7"
      aria-labelledby="resume-review-heading"
    >
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#FF5A1F]">
            Resume analyzer
          </p>
          <h2 id="resume-review-heading" className="mt-1 text-2xl font-black text-[#08142E]">
            Resume scan history
          </h2>
          <p className="mt-1 text-sm text-[#64748B]">
            {total} saved {total === 1 ? "review" : "reviews"}. Select a scan to see its complete details.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {total > 0 && (
            <button
              type="button"
              onClick={() => setDeleteTarget("all")}
              disabled={deleteBusy}
              className="inline-flex items-center gap-2 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 size={14} />
              Clear history
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate("/dashboard/resume")}
            className="inline-flex items-center gap-2 border border-[#D8D2C7] px-3 py-2 text-xs font-semibold text-[#08142E] transition hover:border-[#FF5A1F] hover:text-[#FF5A1F]"
          >
            <MoveLeft size={15} />
            Back to analyzer
          </button>
        </div>
      </div>

      {actionError && (
        <p className="mb-4 border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">
          {actionError}
        </p>
      )}
      {deleteTarget && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border border-red-200 bg-red-50 p-4" role="alertdialog">
          <p className="text-sm text-red-800">
            {deleteTarget === "all"
              ? "Permanently delete all saved resume reviews? This cannot be undone."
              : "Permanently delete this saved resume review? This cannot be undone."}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteBusy}
              className="border border-[#D8D2C7] bg-white px-3 py-2 text-xs font-semibold text-[#08142E] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={deleteReview}
              disabled={deleteBusy}
              className="border border-red-700 bg-red-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {deleteBusy ? "Deleting..." : "Delete permanently"}
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[0.8fr_1.2fr]">
        <div className="min-w-0">
          {loading ? (
            <p className="border border-[#E7E2D8] p-5 text-sm text-[#64748B]" role="status">
              Loading resume scans...
            </p>
          ) : listError ? (
            <p className="border border-red-200 bg-red-50 p-5 text-sm text-red-700" role="alert">
              {listError}
            </p>
          ) : reviews.length === 0 ? (
            <div className="border border-dashed border-[#D8D2C7] p-8 text-center">
              <FileSearch className="mx-auto text-[#94A3B8]" size={28} />
              <p className="mt-3 text-sm font-semibold text-[#08142E]">No resume scans yet</p>
              <p className="mt-1 text-xs text-[#64748B]">Your completed resume reviews will appear here.</p>
            </div>
          ) : (
            <>
              <div className="max-h-[520px] space-y-2 overflow-y-auto">
                {reviews.map((review) => (
                  <button
                    key={review.id}
                    type="button"
                    onClick={() => setSelectedId(review.id)}
                    className={`w-full border p-4 text-left transition ${
                      selectedId === review.id
                        ? "border-[#FF5A1F] bg-[#FFF5EE]"
                        : "border-[#E7E2D8] hover:border-[#FF5A1F]"
                    }`}
                  >
                    <span className="block truncate text-sm font-bold text-[#08142E]">
                      {review.file_name}
                    </span>
                    <span className="mt-1 block text-xs text-[#64748B]">
                      {formatDate(review.created_at)}
                    </span>
                    <span className="mt-3 flex flex-wrap gap-2 text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                      <span className="border border-[#E7E2D8] px-2 py-1">
                        ATS {review.analysis?.atsScore ?? "N/A"}{typeof review.analysis?.atsScore === "number" ? "%" : ""}
                      </span>
                      <span className="border border-[#E7E2D8] px-2 py-1">
                        Skill coverage {review.analysis?.skillCoverage ?? "N/A"}{typeof review.analysis?.skillCoverage === "number" ? "%" : ""}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <button
                  type="button"
                  disabled={offset === 0 || loading}
                  onClick={() => changePage(Math.max(0, offset - PAGE_SIZE))}
                  className="flex items-center gap-1 border border-[#D8D2C7] px-3 py-2 text-xs font-semibold text-[#08142E] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft size={14} /> Previous
                </button>
                <span className="text-xs text-[#64748B]">
                  {total === 0 ? 0 : offset + 1}–{Math.min(offset + reviews.length, total)} of {total}
                </span>
                <button
                  type="button"
                  disabled={offset + reviews.length >= total || loading}
                  onClick={() => changePage(offset + PAGE_SIZE)}
                  className="flex items-center gap-1 border border-[#D8D2C7] px-3 py-2 text-xs font-semibold text-[#08142E] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            </>
          )}
        </div>

        <div className="min-w-0 border border-[#E7E2D8] bg-[#F7F3EB] p-4 md:p-5">
          {selectedReview?.id === selectedId && (
            <div className="mb-3 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  sessionStorage.setItem("resumePracticeSetup", JSON.stringify({
                    reviewId: selectedReview.id,
                    targetRole: selectedReview.target_role || "",
                    jobDescription: selectedReview.job_description || "",
                  }));
                  navigate("/interview/setup");
                }}
                className="border border-[#D8D2C7] bg-white px-3 py-2 text-xs font-semibold text-[#08142E] transition hover:border-[#FF5A1F] hover:text-[#FF5A1F]"
              >
                Practice this role
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(selectedReview.id)}
                disabled={deleteBusy}
                className="inline-flex items-center gap-1 border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
              >
                <Trash2 size={13} />
                Delete review
              </button>
            </div>
          )}
          {detailLoading ? (
            <p className="text-sm text-[#64748B]" role="status">Loading full review...</p>
          ) : detailError ? (
            <p className="text-sm text-red-700" role="alert">{detailError}</p>
          ) : selectedReview?.id === selectedId ? (
            <ResumeReviewDetails review={selectedReview} />
          ) : (
            <div className="flex min-h-48 items-center justify-center text-center">
              <p className="max-w-xs text-sm text-[#64748B]">
                Choose a resume scan to view the saved job description, extracted resume text, and complete analysis.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default ResumeReviewHistory;
