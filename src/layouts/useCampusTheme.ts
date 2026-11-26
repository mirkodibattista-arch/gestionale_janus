import { useEffect, useState } from "react";

import { demoKey, demoOnline } from "../modules/demo-online/storage";

const themeKey = demoOnline ? demoKey("theme") : "janus.theme";

export function useCampusTheme() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(themeKey) === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(themeKey, theme);
    } catch {
      /* Optional preference. */
    }
  }, [theme]);
  return {
    theme,
    toggleTheme: () => setTheme(theme === "dark" ? "light" : "dark"),
  };
}
