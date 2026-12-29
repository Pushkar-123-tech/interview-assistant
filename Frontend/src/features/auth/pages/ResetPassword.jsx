import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, LockKeyhole } from "lucide-react";
import { getCurrentSession, updatePassword } from "../services/authService";
import ThemeToggle from "../components/ThemeToggle";

const ResetPassword = () => {
  const [hasSession, setHasSession] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;

    getCurrentSession()
      .then((session) => {
        if (active) setHasSession(Boolean(session));
      })
      .catch(() => {
        if (active) setHasSession(false);
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (password.length < 6) {
      setError("Password must contain at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    try {
      setLoading(true);
      await updatePassword(password);
      setSuccess("Your password has been updated. You can now sign in.");
      setPassword("");
      setConfirmPassword("");
    } catch (requestError) {
      setError(requestError.message || "Unable to update your password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main
      className="relative min-h-screen bg-[#F5F2E9] px-4 py-8 text-[#02081F] sm:px-8"
      style={{
        backgroundImage: "linear-gradient(rgba(15,23,42,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(15,23,42,0.035) 1px, transparent 1px)",
        backgroundSize: "34px 34px",
      }}
    >
      <div className="absolute right-4 top-4 sm:right-8 sm:top-6">
        <ThemeToggle />
      </div>
      <div className="mx-auto grid min-h-[calc(100vh-4rem)] w-full max-w-6xl items-center gap-10 lg:grid-cols-[1fr_480px]">
        <section className="hidden max-w-xl lg:block">
          <div className="mb-10 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center bg-[#02081F] text-sm font-black text-white">IA</div>
            <div>
              <p className="text-base font-black tracking-[-0.035em]">Interview Assistant</p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8A94A5]">AI Interview Preparation</p>
            </div>
          </div>
          <p className="mb-5 flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.28em] text-[#E94716]">
            <span className="h-[2px] w-8 bg-[#FF4B16]" /> Account access
          </p>
          <h1 className="text-5xl font-black leading-[0.98] tracking-[-0.055em]">
            Secure your<br />next step<span className="text-[#FF4B16]">.</span>
          </h1>
          <p className="mt-5 max-w-lg text-sm leading-7 text-slate-600">
            Choose a strong password to protect your profile and saved interview reports.
          </p>
        </section>

        <section className="relative w-full max-w-[480px] justify-self-center border border-[#747982] bg-[#FFFDF8] px-6 py-7 sm:px-9 sm:py-9 lg:justify-self-end">
          <div className="pointer-events-none absolute -bottom-[7px] -right-[7px] h-[calc(100%-1px)] w-[calc(100%-1px)] border-b border-r border-[#FF4B16]" />
          <div className="relative">
            <Link to="/login" className="mb-8 inline-flex items-center gap-2 text-xs font-semibold text-[#64748B] transition hover:text-[#E94716]">
              <ArrowLeft size={14} aria-hidden="true" /> Back to sign in
            </Link>
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.28em] text-[#E94716]">Password reset</p>
            <h2 className="text-3xl font-black tracking-[-0.045em]">Choose a new password</h2>

            {checkingSession ? (
              <p className="mt-4 text-sm leading-6 text-[#64748B]" role="status">Checking your reset link...</p>
            ) : !hasSession ? (
              <>
                <p className="mt-4 border-l-2 border-[#FF5A1F] bg-[#FFF2EC] px-3 py-3 text-sm leading-6 text-[#64748B]" role="alert">
                  This password reset link is invalid or has expired. Request a new one to continue.
                </p>
                <Link
                  to="/forgot-password"
                  className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-[#E94716] transition hover:text-[#FF4B16]"
                >
                  Request another reset link <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </>
            ) : (
              <form onSubmit={handleSubmit} className="mt-7 space-y-5">
                <div>
                  <label htmlFor="password" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-700">
                    New password
                  </label>
                  <div className="relative">
                    <LockKeyhole size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input
                      id="password"
                      type="password"
                      autoComplete="new-password"
                      minLength={6}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                      className="h-12 w-full border border-slate-300 bg-white pl-11 pr-4 text-sm outline-none transition focus:border-[#FF4B16] focus:ring-2 focus:ring-[#FF4B16]/10"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="confirm-password" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-700">
                    Confirm new password
                  </label>
                  <div className="relative">
                    <LockKeyhole size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input
                      id="confirm-password"
                      type="password"
                      autoComplete="new-password"
                      minLength={6}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      required
                      className="h-12 w-full border border-slate-300 bg-white pl-11 pr-4 text-sm outline-none transition focus:border-[#FF4B16] focus:ring-2 focus:ring-[#FF4B16]/10"
                    />
                  </div>
                </div>

                {error && <p className="border-l-2 border-red-500 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
                {success && <p className="border-l-2 border-[#FF5A1F] bg-[#FFF2EC] px-3 py-2 text-sm text-[#9A3518]" role="status">{success}</p>}

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-between bg-[#02081F] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#FF4B16] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loading ? "Updating password..." : "Update password"}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
                {success && (
                  <Link to="/login" className="block text-center text-sm font-semibold text-[#E94716] hover:text-[#FF4B16]">
                    Return to sign in
                  </Link>
                )}
              </form>
            )}
          </div>
        </section>
      </div>
    </main>
  );
};

export default ResetPassword;
