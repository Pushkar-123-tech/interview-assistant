import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getCurrentSession } from "../../auth/services/authService";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

const readPracticeSetup = () => {
  try {
    const setup = JSON.parse(sessionStorage.getItem("resumePracticeSetup") || "null");
    return setup && typeof setup === "object" ? setup : null;
  } catch (error) {
    console.error("Could not read resume practice setup:", error);
    return null;
  }
};

const readTestingOptions = () => {
  try {
    const options = JSON.parse(localStorage.getItem("interviewTestingOptions") || "null");
    return {
      questionApiEnabled: options?.questionApiEnabled === true,
      reportApiEnabled: options?.reportApiEnabled === true,
    };
  } catch (error) {
    console.error("Could not read interview testing options:", error);
    return { questionApiEnabled: false, reportApiEnabled: false };
  }
};

const getFocusSkills = (analysis) => {
  const report = analysis?.report || {};
  const missingRequired = report.skillGaps?.required || analysis?.missingRequiredSkills || [];
  const missingPreferred = report.skillGaps?.preferred || analysis?.missingPreferredSkills || [];
  const focus = [...missingRequired, ...missingPreferred]
    .map((item) => typeof item === "string" ? item : item?.skill)
    .filter(Boolean);

  if (focus.length) return [...new Set(focus)].slice(0, 5);
  return (analysis?.requiredSkills || []).slice(0, 5);
};

const ResumePracticeSetup = () => {
  const navigate = useNavigate();
  const [seed] = useState(readPracticeSetup);
  const [review, setReview] = useState(null);
  const [role, setRole] = useState(typeof seed?.targetRole === "string" ? seed.targetRole : "");
  const [jobDescription, setJobDescription] = useState(
    typeof seed?.jobDescription === "string" ? seed.jobDescription : "",
  );
  const [difficulty, setDifficulty] = useState("Intermediate");
  const [questionCount, setQuestionCount] = useState("10");
  const [loading, setLoading] = useState(Boolean(seed?.reviewId));
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!seed?.reviewId) return undefined;
    let active = true;

    const loadReview = async () => {
      try {
        const session = await getCurrentSession();
        if (!session?.access_token) {
          throw new Error("Please sign in again to use this resume scan.");
        }
        const response = await fetch(
          `${API_URL}/api/resume/reviews/${encodeURIComponent(seed.reviewId)}`,
          { headers: { Authorization: `Bearer ${session.access_token}` } },
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.success) {
          throw new Error(data.message || "Unable to load this resume scan.");
        }
        if (!active) return;
        setReview(data.review);
        setRole((current) => current || data.review.target_role || "");
        setJobDescription((current) => current || data.review.job_description || "");
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadReview();
    return () => { active = false; };
  }, [seed]);

  const focusSkills = useMemo(() => getFocusSkills(review?.analysis), [review]);
  const focusContext = focusSkills.length
    ? `This role emphasizes applied experience with ${focusSkills.join(", ")}.`
    : "";
  const maxJobDescriptionLength = Math.max(0, 10000 - focusContext.length - 2);

  const startPractice = () => {
    const normalizedRole = role.trim();
    if (!normalizedRole) {
      setError("Enter the role you want to practice for.");
      return;
    }

    setStarting(true);
    setError("");
    const interviewData = {
      role: normalizedRole,
      type: "Technical",
      experience: "Fresher",
      difficulty,
      questions: questionCount,
      duration: "20",
      useResume: false,
      useJobDescription: Boolean(jobDescription.trim() || focusContext),
      voiceInterview: true,
      cameraAnalysis: false,
      jobDescription: [focusContext, jobDescription.trim().slice(0, maxJobDescriptionLength)]
        .filter(Boolean)
        .join("\n\n"),
      testingOptions: readTestingOptions(),
    };

    try {
      sessionStorage.setItem("interviewConfig", JSON.stringify(interviewData));
      sessionStorage.removeItem("resumePracticeSetup");
      [
        "activeInterviewId",
        "activeInterviewStartedAt",
        "activeInterviewQuestionApiId",
        "activeInterviewQuestionApiEnabled",
        "activeInterviewQuestionIndex",
      ].forEach((key) => sessionStorage.removeItem(key));
      navigate("/interview/device-check");
    } catch (storageError) {
      console.error("Unable to save resume practice setup:", storageError);
      setError("Your interview setup could not be saved in this browser.");
      setStarting(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#F7F3EB] px-4 py-8 text-[#08142E] md:px-8">
      <div className="mx-auto max-w-3xl">
        <button
          type="button"
          onClick={() => {
            sessionStorage.removeItem("resumePracticeSetup");
            navigate("/dashboard/resume");
          }}
          className="mb-6 text-sm font-semibold text-[#64748B] transition hover:text-[#FF5A1F]"
        >
          ← Back to resume analysis
        </button>

        <section className="border border-[#D8D2C7] bg-[#FFFDF8] p-6 md:p-8">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FF5A1F]">
            Resume-to-interview practice
          </p>
          <h1 className="mt-2 text-3xl font-black">Practice the role-specific gaps</h1>
          <p className="mt-2 text-sm leading-6 text-[#64748B]">
            We use the saved scan’s job requirements and missing-skill list to focus practice questions.
            The scan’s resume text is not copied into browser storage.
          </p>

          {loading ? (
            <p className="mt-6 text-sm text-[#64748B]" role="status">Loading your saved scan...</p>
          ) : (
            <>
              {focusSkills.length > 0 && (
                <div className="mt-6 border border-[#E7E2D8] bg-[#F7F3EB] p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-[#FF5A1F]">Practice focus</p>
                  <p className="mt-2 text-sm leading-6">{focusSkills.join(", ")}</p>
                </div>
              )}

              <label className="mt-6 block text-sm font-semibold" htmlFor="resume-practice-role">
                Target role
                <input
                  id="resume-practice-role"
                  value={role}
                  maxLength={120}
                  onChange={(event) => setRole(event.target.value)}
                  className="mt-2 w-full border border-[#D8D2C7] bg-white p-3 font-normal outline-none focus:border-[#FF5A1F]"
                  placeholder="e.g. Frontend Engineer"
                />
              </label>

              <label className="mt-5 block text-sm font-semibold" htmlFor="resume-practice-job-description">
                Job description
                <textarea
                  id="resume-practice-job-description"
                  value={jobDescription}
                  maxLength={maxJobDescriptionLength}
                  onChange={(event) => setJobDescription(event.target.value)}
                  rows={6}
                  className="mt-2 w-full resize-y border border-[#D8D2C7] bg-white p-3 font-normal leading-6 outline-none focus:border-[#FF5A1F]"
                  placeholder="Add the role requirements to tailor interview practice."
                />
              </label>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-semibold" htmlFor="resume-practice-difficulty">
                  Difficulty
                  <select
                    id="resume-practice-difficulty"
                    value={difficulty}
                    onChange={(event) => setDifficulty(event.target.value)}
                    className="mt-2 w-full border border-[#D8D2C7] bg-white p-3 font-normal"
                  >
                    {["Easy", "Intermediate", "Hard"].map((item) => <option key={item}>{item}</option>)}
                  </select>
                </label>
                <label className="text-sm font-semibold" htmlFor="resume-practice-count">
                  Questions
                  <select
                    id="resume-practice-count"
                    value={questionCount}
                    onChange={(event) => setQuestionCount(event.target.value)}
                    className="mt-2 w-full border border-[#D8D2C7] bg-white p-3 font-normal"
                  >
                    {["5", "10", "15"].map((item) => <option key={item} value={item}>{item} questions</option>)}
                  </select>
                </label>
              </div>

              {error && (
                <p className="mt-5 border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">
                  {error}
                </p>
              )}

              <button
                type="button"
                onClick={startPractice}
                disabled={starting || loading}
                className="mt-6 w-full bg-[#FF5A1F] px-5 py-3.5 text-sm font-bold text-white transition hover:bg-[#E64B15] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {starting ? "Preparing interview..." : "Continue to device check"}
              </button>
            </>
          )}
        </section>
      </div>
    </main>
  );
};

export default ResumePracticeSetup;
