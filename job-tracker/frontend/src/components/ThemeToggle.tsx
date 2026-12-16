import { useState } from "react";

export type Theme = "system" | "light" | "dark";
const KEY = "preppilot-theme"; // with the Applications view (preppilot-view), the only things the app keeps in localStorage; never a secret
const ORDER: Theme[] = ["system", "light", "dark"];

export function applyTheme(theme: Theme): void {
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
}

export function loadTheme(): Theme {
  const saved = localStorage.getItem(KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const next = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
  return (
    <button
      type="button"
      onClick={() => {
        applyTheme(next);
        if (next === "system") localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, next);
        setTheme(next);
      }}
    >
      Theme: {theme}
    </button>
  );
}
