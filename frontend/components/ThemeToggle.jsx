"use client";
import { useEffect, useSyncExternalStore } from "react";

function subscribe(notify) {
  window.addEventListener("storage", notify);
  window.addEventListener("theme-changed", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("theme-changed", notify);
  };
}
const snapshot = () => localStorage.getItem("uw-theme") === "dark" ? "dark" : "light";
const serverSnapshot = () => "light";
export default function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  useEffect(() => { document.documentElement.setAttribute("data-theme", theme); }, [theme]);
  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("uw-theme", next);
    window.dispatchEvent(new Event("theme-changed"));
  }
  return <button onClick={toggleTheme} className="theme-toggle-btn">{theme === "light" ? "🌙 Dark Mode" : "☀️ Light Mode"}</button>;
}
