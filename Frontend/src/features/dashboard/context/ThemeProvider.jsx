import { useEffect, useState } from "react";
import { ThemeContext } from "./ThemeContext";

const readTheme = () => {
  try {
    return localStorage.getItem("edi-theme") === "dark" ? "dark" : "light";
  } catch (error) {
    console.error("Could not load saved theme:", error);
    return "light";
  }
};

const ThemeProvider = ({ children }) => {
  const [theme, setTheme] = useState(readTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    try {
      localStorage.setItem("edi-theme", theme);
    } catch (error) {
      console.error("Could not save theme:", error);
    }
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      <div className="app-theme" data-theme={theme}>
        {children}
      </div>
    </ThemeContext.Provider>
  );
};

export default ThemeProvider;
