import { useState } from "react";
import { Icon, type IconName } from "./Icon";
import styles from "./ThemeToggle.module.css";

export type Theme = "system" | "light" | "dark";
const KEY = "preppilot-theme"; // with the Applications view (preppilot-view), the only things the app keeps in localStorage; never a secret
const OPTIONS: Array<{ value: Theme; label: string; icon: IconName }> = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "System", icon: "monitor" },
];

export function applyTheme(theme: Theme): void {
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
}

export function loadTheme(): Theme {
  const saved = localStorage.getItem(KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

/** A three-way switch. Radio buttons, so the arrow keys move between the choices. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(loadTheme);

  function choose(next: Theme) {
    applyTheme(next);
    if (next === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
    setTheme(next);
  }

  return (
    <fieldset className={styles.group}>
      <legend className="sr-only">Theme</legend>
      {OPTIONS.map(({ value, label, icon }) => (
        <label key={value} className={styles.option} title={`${label} theme`}>
          <input
            type="radio"
            name="theme"
            className="sr-only"
            value={value}
            checked={theme === value}
            onChange={() => choose(value)}
          />
          <Icon name={icon} size={16} />
          <span className={styles.text}>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
