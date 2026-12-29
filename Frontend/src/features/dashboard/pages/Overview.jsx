import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CalendarDays,
  Clock,
  FileSearch,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

import StatsCard from "../components/StatsCard";
import ReadinessScore from "../components/ReadinessScore";
import QuickActions from "../components/QuickActions";
import SkillPerformance from "../components/SkillPerformance";
import RecentInterviews from "../components/RecentInterviews";
import AIRecommendation from "../components/AIRecommendation";
import { getCurrentSession } from "../../auth/services/authService";
import { getInterviewDashboardSummary } from "../../interview/services/interviewService";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

const Overview = () => {
  const [userName, setUserName] = useState("there");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [resumeCount, setResumeCount] = useState(null);
  const [interviewSummary, setInterviewSummary] = useState(null);
  const [interviewsLoading, setInterviewsLoading] = useState(true);
  const [interviewSummaryError, setInterviewSummaryError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    getInterviewDashboardSummary()
      .then(({ summary }) => {
        if (active) {
          setInterviewSummary(summary);
          setLastUpdated(new Date());
        }
      })
      .catch((error) => {
        if (active) setInterviewSummaryError(error.message);
      })
      .finally(() => {
        if (active) setInterviewsLoading(false);
      });

    return () => { active = false; };
  }, []);

  const refreshInterviewSummary = useCallback(async () => {
    try {
      const { summary } = await getInterviewDashboardSummary();
      setInterviewSummary(summary);
      setInterviewSummaryError("");
      setLastUpdated(new Date());
    } catch (error) {
      setInterviewSummaryError(error.message);
    }
  }, []);

  useEffect(() => {
    let active = true;

    const loadUserDetails = async () => {
      let displayName = "there";
      try {
        const session = await getCurrentSession();
        const user = session?.user;
        const metadata = user?.user_metadata || {};
        const metadataName = [metadata.first_name, metadata.last_name].filter(Boolean).join(" ")
          || metadata.full_name
          || metadata.name;
        displayName = metadataName?.trim() || user?.email?.split("@")[0] || "there";

        if (active) setUserName(displayName);

        if (user?.id) {
          try {
            const response = await fetch(`${API_URL}/api/profile/${user.id}`, {
              headers: {
                Authorization: `Bearer ${session.access_token}`,
              },
            });
            if (!response.ok) {
              throw new Error(`Profile request failed with status ${response.status}`);
            }
            const data = await response.json();
            const profileName = data.user?.profile?.fullName?.trim() || data.user?.name?.trim();
            if (profileName) displayName = profileName;
          } catch (error) {
            console.error("Overview profile lookup failed:", error);
          }
        }
      } catch (error) {
        console.error("Overview user details load failed:", error);
      } finally {
        if (active) {
          setUserName(displayName);
          setLastUpdated(new Date());
        }
      }
    };

    loadUserDetails();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const loadResumeCount = async () => {
      try {
        const session = await getCurrentSession();
        if (!session?.access_token) return;
        const response = await fetch(`${API_URL}/api/resume/reviews?limit=1&offset=0`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.message || "Unable to load resume review count.");
        }
        if (active) {
          setResumeCount(data.total ?? 0);
          setLastUpdated(new Date());
        }
      } catch (error) {
        console.error("Overview resume review count failed:", error);
      }
    };

    loadResumeCount();
    return () => { active = false; };
  }, []);

  const stats = [
    {
      label: "Total Interviews",
      value: interviewSummary
        ? interviewSummary.totalInterviews.toLocaleString()
        : interviewsLoading ? "..." : "—",
      description: "Completed mock interviews",
      icon: CalendarDays,
    },
    {
      label: "Resumes Scanned",
      value: resumeCount === null ? "—" : resumeCount.toLocaleString(),
      description: "Saved resume reviews",
      icon: FileSearch,
      onClick: () => navigate("/dashboard/resume/history"),
    },
    {
      label: "Practice Streak",
      value: interviewSummary
        ? `${interviewSummary.practiceStreak} ${interviewSummary.practiceStreak === 1 ? "Day" : "Days"}`
        : interviewsLoading ? "..." : "—",
      description: "Current learning streak",
      icon: Activity,
    },
  ];

  return (
    <div className="min-h-screen bg-[#F7F3EB]">
      <div className="mx-auto max-w-[1920px] px-4 py-6 md:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-8 rounded-xl border border-[#D8D2C7] bg-[#FFFDF8] p-6 md:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FF5A1F]">
                Dashboard Overview
              </p>
              <h1 className="mt-2 text-3xl font-black text-[#08142E] md:text-4xl">
                Welcome back, <span className="text-[#FF5A1F]">{userName}</span>
              </h1>
              <p className="mt-2 text-sm text-[#64748B] md:text-base">
                Track your interview preparation and monitor your performance.
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-[#D8D2C7] bg-[#F7F3EB] px-4 py-2">
              <Clock size={16} className="text-[#64748B]" />
              <span className="text-xs font-semibold text-[#08142E]">
                Last refreshed: {lastUpdated
                  ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(lastUpdated)
                  : "Loading..."}
              </span>
            </div>
          </div>
        </div>

        {/* Stats */}
        <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-3">
          {stats.map((stat) => (
            <StatsCard key={stat.label} {...stat} />
          ))}
        </div>

        {/* Quick Actions */}
        <div className="mb-8">
          <QuickActions />
        </div>

        {/* Main Grid - 2 columns */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Left Column - Takes 2/3 */}
          <div className="lg:col-span-2 space-y-6">
            <SkillPerformance skills={interviewSummary?.categoryPerformance || []} />
            <AIRecommendation summary={interviewSummary} />
          </div>
          
          {/* Right Column - Takes 1/3 */}
          <div className="space-y-6">
            <ReadinessScore
              score={interviewSummary?.scoredInterviewCount ? interviewSummary.averageScore : null}
              interviewCount={interviewSummary?.scoredInterviewCount || 0}
              loading={interviewsLoading}
              error={interviewSummaryError}
            />
          </div>
        </div>
        <div className="mt-6">
          <RecentInterviews onHistoryChanged={refreshInterviewSummary} />
        </div>
      </div>
    </div>
  );
};

export default Overview;