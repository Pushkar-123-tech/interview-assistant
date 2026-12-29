import { Moon, Sun } from "lucide-react";
import { useTheme } from "../../dashboard/context/ThemeContext";

const ThemeToggle = () => {
  const { theme, setTheme } = useTheme();
  const nextTheme = theme === "dark" ? "light" : "dark";
  const Icon = theme === "dark" ? Sun : Moon;

  return (
    <button
      type="button"
      aria-label={`Switch to ${nextTheme} theme`}
      title={`Switch to ${nextTheme} theme`}
      onClick={() => setTheme(nextTheme)}
      className="absolute right-5 top-5 z-20 flex cursor-pointer items-center gap-2 border border-slate-300 bg-[#fffdf8] px-3 py-2 text-xs font-semibold text-[#02081f] transition hover:border-[#ff4b16] hover:text-[#ff4b16]"
    >
      <Icon size={15} aria-hidden="true" />
      <span>{theme === "dark" ? "Light theme" : "Dark theme"}</span>
    </button>
  );
};

export default ThemeToggle;
