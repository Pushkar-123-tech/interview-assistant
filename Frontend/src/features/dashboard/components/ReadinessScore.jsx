const ReadinessScore = ({ score, interviewCount = 0, loading = false, error = "" }) => {
  const displayScore = Number.isFinite(score) ? score : null;

  return (
    <div className="border border-[#D8D2C7] bg-[#FFFDF8] p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FF5A1F]">
            Interview reports
          </p>
          <h2 className="mt-1 text-xl font-black text-[#08142E]">
            Average report score
          </h2>
        </div>
        <div className="flex h-10 w-10 items-center justify-center bg-[#08142E] text-sm font-bold text-white">
          {displayScore == null ? "—" : `${displayScore}%`}
        </div>
      </div>

      <div className="mt-5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#64748B]">
            Based on saved practice
          </span>
          <span className="text-xs font-bold text-[#08142E]">
            {displayScore == null ? "—" : `${displayScore}%`}
          </span>
        </div>
        <div className="h-1.5 bg-[#E8E3D8]">
          <div
            className="h-full bg-[#FF5A1F] transition-all duration-700"
            style={{ width: `${displayScore ?? 0}%` }}
          />
        </div>
      </div>

      <p className="mt-4 border-l-[3px] border-[#FF5A1F] pl-4 text-xs leading-5 text-[#64748B]">
        {error
          ? error
          : loading
            ? "Loading your saved interview results..."
            : interviewCount
            ? `Calculated from completed AI interview reports across ${interviewCount} ${interviewCount === 1 ? "interview" : "interviews"}.`
            : "Your average will appear when a completed report includes a score."}
      </p>
      <p className="mt-3 text-[10px] leading-4 text-[#94A3B8]">
        Scores summarize report evaluations and are intended as coaching guidance.
      </p>
    </div>
  );
};

export default ReadinessScore;
