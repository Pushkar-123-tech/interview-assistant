import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import {
  Bell,
  Check,
  Monitor,
  Moon,
  Settings2,
  ShieldCheck,
  Sun,
} from "lucide-react";

const SETTINGS_KEY = "edi-settings";

const defaultPreferences = {
  emailReminders: true,
  weeklyProgress: true,
  difficulty: "Intermediate",
  questionCount: "10",
};

const readPreferences = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return { ...defaultPreferences, ...saved };
  } catch (error) {
    console.error("Could not load saved settings:", error);
    return defaultPreferences;
  }
};

const Settings = () => {
  const { theme, setTheme } = useOutletContext();
  const [preferences, setPreferences] = useState(readPreferences);
  const [saveStatus, setSaveStatus] = useState("Changes save automatically");

  const updatePreference = (key, value) => {
    const updated = { ...preferences, [key]: value };
    setPreferences(updated);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(updated));
      setSaveStatus("Saved");
    } catch (error) {
      console.error("Could not save settings:", error);
      setSaveStatus("Could not save");
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-8">
        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FF5A1F]">
          Account
        </p>
        <h1 className="mt-2 text-3xl font-black text-[#08142E] md:text-4xl">
          Settings
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#64748B]">
          Personalize your workspace and choose how you want to practice.
        </p>
      </header>

      <div className="space-y-6">
        <section className="border border-[#D8D2C7] bg-[#FFFDF8] p-5 md:p-7">
          <SectionHeading
            icon={Sun}
            eyebrow="Appearance"
            title="Theme"
            description="Choose the look that works best for you. Your choice is saved on this device."
          />
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <ThemeChoice
              active={theme === "light"}
              icon={Sun}
              label="Light"
              description="The current warm, light workspace"
              onClick={() => setTheme("light")}
            />
            <ThemeChoice
              active={theme === "dark"}
              icon={Moon}
              label="Dark"
              description="A darker workspace for low-light use"
              onClick={() => setTheme("dark")}
            />
          </div>
        </section>

        <section className="border border-[#D8D2C7] bg-[#FFFDF8] p-5 md:p-7">
          <SectionHeading
            icon={Bell}
            eyebrow="Reminders"
            title="Notifications"
            description="Manage the reminders and progress updates you prefer."
          />
          <div className="mt-5 divide-y divide-[#E7E2D8]">
            <PreferenceSwitch
              checked={preferences.emailReminders}
              description="Practice reminders by email"
              label="Email reminders"
              onChange={(checked) => updatePreference("emailReminders", checked)}
            />
            <PreferenceSwitch
              checked={preferences.weeklyProgress}
              description="A weekly summary of your interview practice"
              label="Weekly progress summary"
              onChange={(checked) => updatePreference("weeklyProgress", checked)}
            />
          </div>
          <p className="mt-4 text-xs leading-5 text-[#64748B]">
            These choices are saved locally. Email delivery depends on notification support being enabled for your account.
          </p>
        </section>

        <section className="border border-[#D8D2C7] bg-[#FFFDF8] p-5 md:p-7">
          <SectionHeading
            icon={Settings2}
            eyebrow="Practice"
            title="Interview preferences"
            description="Set defaults to use when you configure a practice interview."
          />
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-sm font-bold text-[#08142E]">
                Default difficulty
              </span>
              <select
                className="w-full border border-[#D8D2C7] bg-[#F7F3EB] px-3 py-3 text-sm text-[#08142E] outline-none focus:border-[#FF5A1F] focus:ring-2 focus:ring-[#FF5A1F]/20"
                value={preferences.difficulty}
                onChange={(event) => updatePreference("difficulty", event.target.value)}
              >
                <option>Easy</option>
                <option>Intermediate</option>
                <option>Hard</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-bold text-[#08142E]">
                Questions per practice
              </span>
              <select
                className="w-full border border-[#D8D2C7] bg-[#F7F3EB] px-3 py-3 text-sm text-[#08142E] outline-none focus:border-[#FF5A1F] focus:ring-2 focus:ring-[#FF5A1F]/20"
                value={preferences.questionCount}
                onChange={(event) => updatePreference("questionCount", event.target.value)}
              >
                <option value="5">5 questions</option>
                <option value="10">10 questions</option>
                <option value="15">15 questions</option>
                <option value="20">20 questions</option>
              </select>
            </label>
          </div>
        </section>

        <div className="flex items-start gap-3 border border-[#D8D2C7] bg-[#F7F3EB] p-4">
          <ShieldCheck className="mt-0.5 shrink-0 text-[#FF5A1F]" size={18} />
          <div className="flex-1">
            <p className="text-sm font-bold text-[#08142E]">Your settings stay on this device</p>
            <p className="mt-1 text-xs leading-5 text-[#64748B]">
              Theme and preferences are stored in this browser and are not sent to the server.
            </p>
          </div>
          <p className="flex shrink-0 items-center gap-1 text-xs font-semibold text-[#64748B]" role="status">
            {saveStatus === "Saved"
              ? <Check size={14} className="text-emerald-600" />
              : <Monitor size={14} />}
            {saveStatus}
          </p>
        </div>
      </div>
    </div>
  );
};

const SectionHeading = ({ icon: Icon, eyebrow, title, description }) => (
  <div className="flex items-start gap-3">
    <div className="flex h-10 w-10 shrink-0 items-center justify-center bg-[#08142E] text-white">
      <Icon size={18} />
    </div>
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#FF5A1F]">{eyebrow}</p>
      <h2 className="mt-1 text-lg font-black text-[#08142E]">{title}</h2>
      <p className="mt-1 text-sm leading-6 text-[#64748B]">{description}</p>
    </div>
  </div>
);

const ThemeChoice = ({ active, icon: Icon, label, description, onClick }) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={`flex w-full items-center gap-4 border p-4 text-left transition ${
      active
        ? "border-[#FF5A1F] bg-[#FFF2EC]"
        : "border-[#D8D2C7] bg-[#F7F3EB] hover:border-[#FF5A1F]"
    }`}
  >
    <span className="flex h-10 w-10 shrink-0 items-center justify-center bg-[#08142E] text-white">
      <Icon size={18} />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-bold text-[#08142E]">{label}</span>
      <span className="mt-1 block text-xs text-[#64748B]">{description}</span>
    </span>
    {active && <Check className="shrink-0 text-[#FF5A1F]" size={18} />}
  </button>
);

const PreferenceSwitch = ({ checked, description, label, onChange }) => (
  <div className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
    <div>
      <p className="text-sm font-bold text-[#08142E]">{label}</p>
      <p className="mt-1 text-xs text-[#64748B]">{description}</p>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5A1F] ${
        checked ? "bg-[#FF5A1F]" : "bg-slate-300"
      }`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
          checked ? "translate-x-[22px]" : "translate-x-0.5"
        }`}
      />
    </button>
  </div>
);

export default Settings;
