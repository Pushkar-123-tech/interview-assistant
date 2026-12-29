import {
  CheckCircle2,
  CircleAlert,
  FileText,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";

const DetailSection = ({ title, children }) => (
  <section className="rounded-2xl border border-[#E7E2D8] bg-[#FFFDF8] p-4 md:p-5">
    <h4 className="text-sm font-black text-[#08142E]">{title}</h4>
    <div className="mt-3">{children}</div>
  </section>
);

const MetricCard = ({ label, value, tone = "text-[#08142E]" }) => (
  <div className="rounded-xl border border-[#E7E2D8] bg-white p-3">
    <p className="text-[10px] font-bold uppercase tracking-wide text-[#64748B]">{label}</p>
    <p className={`mt-1 break-words text-xl font-black ${tone}`}>{value ?? "N/A"}</p>
  </div>
);

const MetricList = ({ items, emptyMessage }) => (
  items?.length ? (
    <div className="grid gap-3 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.name} className="rounded-xl border border-[#E7E2D8] bg-white p-3">
          <p className="text-sm font-bold text-[#08142E]">
            {item.name}: {Array.isArray(item.value) ? item.value.join(", ") || "None" : item.value ?? "N/A"}
          </p>
          {item.meaning && <p className="mt-1 text-xs leading-5 text-[#64748B]">{item.meaning}</p>}
        </div>
      ))}
    </div>
  ) : (
    <p className="text-sm text-[#64748B]">{emptyMessage}</p>
  )
);

const SkillList = ({ title, skills }) => (
  <div className="rounded-xl border border-[#E7E2D8] bg-white p-3">
    <h5 className="text-xs font-bold uppercase tracking-wide text-[#08142E]">{title}</h5>
    {skills.length ? (
      <ul className="mt-2 divide-y divide-[#EEEAE3]">
        {skills.map((item, index) => {
          const status = item.status || item.matchStatus || "Detected";
          const matched = status.toLowerCase() === "matched";
          const missing = status.toLowerCase() === "missing";
          return (
            <li key={`${item.skill}-${index}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
              <span className="font-semibold text-[#08142E]">{item.skill}</span>
              <span className="flex flex-wrap items-center gap-2 text-[#64748B]">
                {item.confidence != null && `${Math.round(item.confidence * 100)}% confidence`}
                {item.source && <span>{item.source}</span>}
                <span className={matched ? "font-bold text-emerald-700" : missing ? "font-bold text-amber-700" : ""}>
                  {status}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    ) : (
      <p className="mt-2 text-xs text-[#64748B]">No skills detected in this group.</p>
    )}
  </div>
);

const StatusList = ({ items, emptyMessage = "None detected." }) => (
  items?.length ? (
    <ul className="space-y-2">
      {items.map((item, index) => {
        const label = typeof item === "string" ? item : item.skill;
        const matched = typeof item === "object" && item.status === "Matched";
        const missing = typeof item === "object" && item.status === "Missing";
        return (
          <li key={`${label}-${index}`} className="flex items-start gap-2 text-sm text-[#475569]">
            {matched ? (
              <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-700" />
            ) : missing ? (
              <CircleAlert size={15} className="mt-0.5 shrink-0 text-amber-700" />
            ) : (
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#FF5A1F]" />
            )}
            <span>{label || "Resume review item"}</span>
          </li>
        );
      })}
    </ul>
  ) : (
    <p className="text-sm text-[#64748B]">{emptyMessage}</p>
  )
);

const ResumeReviewDetails = ({ review }) => {
  const analysis = review.analysis || {};
  const report = analysis.report || {};
  const overview = report.overview || {};
  const jdAnalysis = report.jdAnalysis || {};
  const education = report.educationAnalysis || {};
  const skillGaps = report.skillGaps || {};
  const skillGroups = Object.entries(report.skillAnalysis || {});
  const fallbackSkills = Array.isArray(analysis.skills) ? analysis.skills : [];
  const requiredSkills = jdAnalysis.required || (analysis.requiredSkills || []).map((skill) => ({
    skill,
    status: (analysis.matchedRequiredSkills || []).includes(skill) ? "Matched" : "Missing",
  }));
  const preferredSkills = jdAnalysis.preferred || (analysis.preferredSkills || []).map((skill) => ({
    skill,
    status: (analysis.matchedPreferredSkills || []).includes(skill) ? "Matched" : "Missing",
  }));
  const scoreItems = [
    { label: "ATS match", value: analysis.atsScore, tone: "text-[#FF5A1F]" },
    { label: "Skill coverage", value: analysis.skillCoverage, tone: "text-[#FF5A1F]" },
    { label: "Impact score", value: analysis.impactScore },
    { label: "Interview readiness", value: analysis.interviewReadiness },
  ];

  return (
    <div className="space-y-4">
      <header className="rounded-2xl bg-[#08142E] p-5 text-white">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-white/10 p-2.5 text-[#FF8A5E]">
            <FileText size={20} />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#FF8A5E]">Saved resume review</p>
            <h3 className="mt-1 break-words text-lg font-black">{review.file_name}</h3>
            <p className="mt-1 text-xs text-slate-300">{new Intl.DateTimeFormat(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(new Date(review.created_at))}</p>
          </div>
        </div>
        <p className="mt-4 text-sm leading-6 text-slate-200">
          {overview.summary || analysis.summary || "No summary was saved for this review."}
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {scoreItems.map(({ label, value, tone }) => (
          <MetricCard
            key={label}
            label={label}
            value={value == null ? "N/A" : `${value}${typeof value === "number" ? "%" : ""}`}
            tone={tone}
          />
        ))}
      </div>

      <DetailSection title="Resume overview">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Words", overview.wordCount ?? report.document?.wordCount],
            ["Bullets", overview.bulletCount ?? report.document?.bulletCount],
            ["Detected skills", overview.detectedSkillCount ?? report.model?.detectedSkillCount],
            ["Sections found", overview.sections?.length ?? report.sections?.present?.length],
            ["Average confidence", overview.averageConfidence == null ? null : `${Math.round(overview.averageConfidence * 100)}%`],
            ["Analyzer version", report.model?.analyzerVersion],
            ["Skill model", report.model?.skillModel],
            ["Email", report.contact?.email ? "Found" : "Not detected"],
            ["Phone", report.contact?.phone ? "Found" : "Not detected"],
            ["LinkedIn", report.contact?.linkedin ? "Found" : "Not detected"],
          ].map(([label, value]) => (
            <MetricCard key={label} label={label} value={value ?? "N/A"} />
          ))}
        </div>
      </DetailSection>

      <DetailSection title="Detected skills and confidence">
        {skillGroups.length ? (
          <div className="grid gap-3 md:grid-cols-2">
            {skillGroups.map(([group, skills]) => (
              <SkillList key={group} title={group} skills={skills} />
            ))}
          </div>
        ) : (
          <SkillList title="Detected skills" skills={fallbackSkills} />
        )}
      </DetailSection>

      <DetailSection title="Job description match">
        {jdAnalysis.provided || review.job_description ? (
          <>
            <p className="mb-3 text-xs text-[#64748B]">
              Required {jdAnalysis.counts?.required || `${analysis.matchedRequiredSkills?.length || 0}/${requiredSkills.length}`} ·
              Preferred {jdAnalysis.counts?.preferred || `${analysis.matchedPreferredSkills?.length || 0}/${preferredSkills.length}`} ·
              Overall {jdAnalysis.counts?.overall || "See ATS match above"}
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              <SkillList title="Required skills" skills={requiredSkills} />
              <SkillList title="Preferred skills" skills={preferredSkills} />
            </div>
          </>
        ) : (
          <p className="text-sm text-[#64748B]">No job description was supplied for this scan.</p>
        )}
      </DetailSection>

      <DetailSection title="Education alignment">
        {education.required?.length ? (
          <div className="space-y-2">
            <StatusList
              items={education.required.map((item) => ({
                skill: item,
                status: education.matched?.includes(item) ? "Matched" : "Missing",
              }))}
            />
            <p className="border-t border-[#EEEAE3] pt-2 text-xs text-[#64748B]">
              Detected in resume: {education.detected?.join(", ") || "None"}
            </p>
          </div>
        ) : (
          <p className="text-sm text-[#64748B]">
            No education requirement was identified. Detected: {education.detected?.join(", ") || "None"}.
          </p>
        )}
      </DetailSection>

      <DetailSection title="Skill gaps">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[#08142E]">Required gaps</p>
            <StatusList items={skillGaps.required || analysis.missingRequiredSkills} />
          </div>
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[#08142E]">Preferred gaps</p>
            <StatusList items={skillGaps.preferred || analysis.missingPreferredSkills} />
          </div>
        </div>
      </DetailSection>

      <DetailSection title="Resume structure">
        {report.sections?.details?.length ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {report.sections.details.map((section) => (
              <div key={section.name} className={`flex items-center gap-2 text-sm ${section.detected ? "text-emerald-700" : "text-amber-700"}`}>
                {section.detected ? <CheckCircle2 size={15} /> : <CircleAlert size={15} />}
                <span>{section.name}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-[#64748B]">
            Sections found: {report.sections?.present?.join(", ") || analysis.sections?.join(", ") || "Not available"}
          </p>
        )}
      </DetailSection>

      <DetailSection title="Content quality and impact">
        <div className="space-y-4">
          <div>
            <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#08142E]">
              <Sparkles size={14} className="text-[#FF5A1F]" /> Content quality
            </p>
            <MetricList items={report.contentQuality} emptyMessage="No content-quality metrics are available." />
          </div>
          <div>
            <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#08142E]">
              <TrendingUp size={14} className="text-[#FF5A1F]" /> Impact evidence
            </p>
            <MetricList items={report.impactAnalysis} emptyMessage="No impact metrics are available." />
          </div>
        </div>
      </DetailSection>

      <DetailSection title="ATS breakdown">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            ["Overall ATS", report.atsBreakdown?.overall ?? analysis.atsScore],
            ["Required match", report.atsBreakdown?.requiredMatch],
            ["Preferred match", report.atsBreakdown?.preferredMatch],
            ["JD keyword match", report.atsBreakdown?.jdKeywordMatch],
            ["Education match", report.atsBreakdown?.educationMatch ?? education.match],
          ].map(([label, value]) => (
            <MetricCard key={label} label={label} value={value ?? "N/A"} tone={label === "Overall ATS" ? "text-[#FF5A1F]" : undefined} />
          ))}
        </div>
        {report.atsBreakdown?.explanation && (
          <p className="mt-3 rounded-xl bg-[#F7F3EB] p-3 text-xs leading-5 text-[#64748B]">
            <Target size={14} className="mr-1 inline text-[#FF5A1F]" />
            {report.atsBreakdown.explanation}
          </p>
        )}
      </DetailSection>

      <DetailSection title="Recommendations">
        <StatusList
          items={report.recommendations || analysis.recommendations || analysis.opportunities}
          emptyMessage="No recommendations were generated."
        />
      </DetailSection>

      <div className="grid gap-4 md:grid-cols-2">
        <DetailSection title="Strengths">
          <StatusList items={analysis.strengths} emptyMessage="No strengths were recorded." />
        </DetailSection>
        <DetailSection title="Improvement opportunities">
          <StatusList items={analysis.opportunities} emptyMessage="No opportunities were recorded." />
        </DetailSection>
      </div>

      {report.model?.lowConfidenceSkillDetails?.length > 0 && (
        <DetailSection title="Skills to verify">
          <StatusList
            items={report.model.lowConfidenceSkillDetails.map((skill) => ({
              skill: `${skill.skill} · ${Math.round(skill.confidence * 100)}% confidence`,
            }))}
          />
        </DetailSection>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <details className="rounded-2xl border border-[#E7E2D8] bg-[#FFFDF8] p-4">
          <summary className="cursor-pointer text-sm font-bold text-[#08142E]">Job description text</summary>
          <p className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-[#475569]">
            {review.job_description || "No job description was provided."}
          </p>
        </details>
        <details className="rounded-2xl border border-[#E7E2D8] bg-[#FFFDF8] p-4">
          <summary className="cursor-pointer text-sm font-bold text-[#08142E]">Extracted resume text</summary>
          <p className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-[#475569]">
            {review.resume_text || "No extracted resume text was saved."}
          </p>
        </details>
      </div>
    </div>
  );
};

export default ResumeReviewDetails;
