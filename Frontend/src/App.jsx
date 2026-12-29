import { lazy, Suspense } from "react";
import {
  Navigate,
  Route,
  Routes,
} from "react-router-dom";
import RequireAuth from "./features/auth/components/RequireAuth";
import ThemeProvider from "./features/dashboard/context/ThemeProvider";

// =============================================
// AUTH
// =============================================

const Login = lazy(() => import("./features/auth/pages/Login"));
const Signup = lazy(() => import("./features/auth/pages/Signup"));
const ForgotPassword = lazy(() => import("./features/auth/pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./features/auth/pages/ResetPassword"));
const Onboarding = lazy(() => import("./features/auth/pages/Onboarding"));

// =============================================
// DASHBOARD
// =============================================

const DashboardLayout = lazy(() => import("./features/dashboard/layout/DashboardLayout"));
const Overview = lazy(() => import("./features/dashboard/pages/Overview"));
const Profile = lazy(() => import("./features/dashboard/pages/Profile"));
const Settings = lazy(() => import("./features/dashboard/pages/Settings"));
const ResumeAnalyzer = lazy(() => import("./features/dashboard/pages/ResumeAnalyzer"));
const ResumeReviewHistoryPage = lazy(() => import("./features/dashboard/pages/ResumeReviewHistoryPage"));

// =============================================
// INTERVIEW
// =============================================

const MockInterview = lazy(() => import("./features/interview/pages/MockInterview"));
const InterviewSetupEntry = lazy(() => import("./features/interview/pages/InterviewSetupEntry"));
const DeviceCheck = lazy(() => import("./features/interview/pages/DeviceCheck"));
const InterviewRoom = lazy(() => import("./features/interview/pages/InterviewRoom"));
const InterviewProcessing = lazy(() => import("./features/interview/pages/InterviewProcessing"));
const InterviewComplete = lazy(() => import("./features/interview/pages/InterviewComplete"));

function App() {
  return (
    <ThemeProvider>
      {import.meta.env.VITE_DEMO_MODE === "true" && (
        <div
          className="border-b border-[#E8C6B4] bg-[#FFF5EE] px-4 py-2 text-center text-xs font-medium text-[#71442F]"
          role="status"
        >
          Frontend preview only: sign-in, resume scanning, interviews, and saved history need the backend and are unavailable here.
        </div>
      )}
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center">Loading...</div>}>
        <Routes>
      {/* =========================================
          ROOT
      ========================================= */}

      <Route
        path="/"
        element={<Navigate to="/login" replace />}
      />

      {/* =========================================
          AUTH
      ========================================= */}

      <Route path="/login" element={<Login />} />

      <Route path="/signup" element={<Signup />} />

      <Route
        path="/forgot-password"
        element={<ForgotPassword />}
      />

      <Route
        path="/reset-password"
        element={<ResetPassword />}
      />

      <Route
        path="/onboarding"
        element={<RequireAuth><Onboarding /></RequireAuth>}
      />

      {/* =========================================
          DASHBOARD
      ========================================= */}

      <Route
        path="/dashboard"
        element={<RequireAuth><DashboardLayout /></RequireAuth>}
      >
        {/* /dashboard */}

        <Route
          index
          element={<Overview />}
        />

        {/* /dashboard/profile */}

        <Route
          path="profile"
          element={<Profile />}
        />

        <Route
          path="settings"
          element={<Settings />}
        />

        {/* /dashboard/resume */}

        <Route
          path="resume"
          element={<ResumeAnalyzer />}
        />

        <Route
          path="resume/history"
          element={<ResumeReviewHistoryPage />}
        />

        {/* /dashboard/interview */}

        <Route
          path="interview"
          element={<MockInterview />}
        />

        {/* =====================================
            DASHBOARD FALLBACK
        ====================================== */}

        <Route
          path="*"
          element={
            <Navigate
              to="/dashboard"
              replace
            />
          }
        />
      </Route>

      {/* =========================================
          FULL SCREEN INTERVIEW FLOW
      ========================================= */}

      <Route
        path="/interview/setup"
        element={<RequireAuth><InterviewSetupEntry /></RequireAuth>}
      />

      <Route
        path="/interview/device-check"
        element={<RequireAuth><DeviceCheck /></RequireAuth>}
      />

      <Route
        path="/interview/room"
        element={<RequireAuth><InterviewRoom /></RequireAuth>}
      />

      <Route
        path="/interview/processing"
        element={<RequireAuth><InterviewProcessing /></RequireAuth>}
      />

      <Route
        path="/interview/complete"
        element={<RequireAuth><InterviewComplete /></RequireAuth>}
      />

      <Route
        path="/interview/complete/:interviewId"
        element={<RequireAuth><InterviewComplete /></RequireAuth>}
      />

      {/* =========================================
          GLOBAL FALLBACK
      ========================================= */}

      <Route
        path="*"
        element={
          <Navigate
            to="/login"
            replace
          />
        }
      />
        </Routes>
      </Suspense>
    </ThemeProvider>
  );
}

export default App;