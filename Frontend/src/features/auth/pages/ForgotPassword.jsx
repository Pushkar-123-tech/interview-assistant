import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, Mail } from "lucide-react";
import { forgotPassword } from "../services/authService";
import ThemeToggle from "../components/ThemeToggle";

const ForgotPassword = () => {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();

    try {
      setLoading(true);
      setError("");
      setSuccess("");

      await forgotPassword(email);

      setSuccess("Check your email for the password reset link.");
    } catch (err) {
      setError(err.message || "Unable to send reset email.");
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
            Get back to your<br />preparation<span className="text-[#FF4B16]">.</span>
          </h1>
          <p className="mt-5 max-w-lg text-sm leading-7 text-slate-600">
            We’ll send a secure reset link so you can get back to practicing and tracking your progress.
          </p>
        </section>

        <section className="relative w-full max-w-[480px] justify-self-center border border-[#747982] bg-[#FFFDF8] px-6 py-7 sm:px-9 sm:py-9 lg:justify-self-end">
          <div className="pointer-events-none absolute -bottom-[7px] -right-[7px] h-[calc(100%-1px)] w-[calc(100%-1px)] border-b border-r border-[#FF4B16]" />
          <div className="relative">
            <Link to="/login" className="mb-8 inline-flex items-center gap-2 text-xs font-semibold text-[#64748B] transition hover:text-[#E94716]">
              <ArrowLeft size={14} aria-hidden="true" /> Back to sign in
            </Link>
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.28em] text-[#E94716]">Password reset</p>
            <h2 className="text-3xl font-black tracking-[-0.045em]">Forgot your password?</h2>
            <p className="mt-3 text-sm leading-6 text-[#64748B]">
              Enter the email linked to your account and we’ll send you a reset link.
            </p>

            <form onSubmit={handleSubmit} className="mt-7 space-y-5">
              <div>
                <label htmlFor="reset-email" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-700">
                  Email
                </label>
                <div className="relative">
                  <Mail size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input
                    id="reset-email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@company.com"
                    autoComplete="email"
                    required
                    className="h-12 w-full border border-slate-300 bg-white pl-11 pr-4 text-sm outline-none transition placeholder:text-slate-400 focus:border-[#FF4B16] focus:ring-2 focus:ring-[#FF4B16]/10"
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
                {loading ? "Sending reset link..." : "Send reset link"}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </form>
          </div>
        </section>
      </div>
    </main>
  );
};

export default ForgotPassword;  