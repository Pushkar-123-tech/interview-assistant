import { ArrowRight, BrainCircuit } from "lucide-react";
import { useNavigate } from "react-router-dom";

const AIRecommendation = ({ summary }) => {
  const navigate = useNavigate();
  const latestInterview = summary?.recentInterviews?.[0];
  const latestScore = Number.isFinite(latestInterview?.score) ? latestInterview.score : null;
  const recommendation = !latestInterview
    ? "Complete a mock interview to receive a practice tip based on your saved answers."
    : latestInterview.completionRate < 100
      ? "Try to answer every question before finishing to improve your response coverage."
      : latestInterview.averageWordsPerAnswer < 50
        ? "Add a specific example and a little more detail to strengthen your responses."
        : "Your recent answers are detailed and complete. Keep practicing with a different interview type.";

  return (
    <div className="border border-[#D7D2C8] bg-[#FFFDF8] p-5 transition-all duration-300 hover:border-[#FF5A1F]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center bg-[#08142E] text-white">
            <BrainCircuit size={18} />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#FF5A1F]">
              Practice Insight
            </p>
            <h2 className="mt-0.5 text-lg font-black text-[#08142E]">
              {latestInterview ? "Your next practice step" : "Build your first result"}
            </h2>
          </div>
        </div>
        <span className="border border-[#FFD8CB] bg-[#FFF2EC] px-3 py-1 text-[9px] font-bold uppercase tracking-[0.15em] text-[#FF5A1F]">
          From saved results
        </span>
      </div>

      <div className="my-4 h-px bg-[#E8E3D8]" />

      <p className="text-sm leading-6 text-[#5E6B85]">
        {recommendation}
      </p>

      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between">
          <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#08142E]">
            Latest report score
          </p>
          <span className="font-bold text-[#FF5A1F]">
            {latestScore == null ? "—" : `${latestScore}%`}
          </span>
        </div>
        <div className="h-1 bg-[#ECE7DD]">
          <div
            className="h-full bg-[#FF5A1F]"
            style={{ width: `${latestScore || 0}%` }}
          />
        </div>
      </div>

      <div className="mt-4 border-l-[3px] border-[#FF5A1F] pl-4">
        <p className="text-sm leading-6 text-[#5E6B85]">
          {summary?.totalInterviews
            ? `${summary.completedThisWeek} interview${summary.completedThisWeek === 1 ? "" : "s"} completed this week. Keep going to reach your weekly goal.`
            : "Your completed interview results will appear here after your first session."}
        </p>
      </div>

      <button
        onClick={() => navigate("/interview/setup")}
        className="mt-5 flex items-center gap-2 bg-[#08142E] px-5 py-2.5 font-bold text-white transition hover:bg-[#FF5A1F]"
      >
        Start Practice
        <ArrowRight size={14} />
      </button>
    </div>
  );
};

export default AIRecommendation;