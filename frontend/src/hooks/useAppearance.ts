import { useLayoutEffect, useState } from "react";

export const accentPresets = [
  { id: "evergreen", label: "Evergreen" },
  { id: "deep-teal", label: "Deep Teal" },
  { id: "terracotta", label: "Terracotta" },
  { id: "oxblood", label: "Oxblood" },
  { id: "ochre", label: "Ochre" },
  { id: "mulberry", label: "Mulberry" },
] as const;

export type Appearance = {
  theme: "light" | "dark" | "system";
  accent: typeof accentPresets[number]["id"];
};
const defaults: Appearance = { theme: "system", accent: "evergreen" };

function read(userId: string): Appearance {
  try {
    const saved = JSON.parse(localStorage.getItem(`ceo:appearance:${userId}`) || "null");
    return {
      theme: ["light", "dark", "system"].includes(saved?.theme) ? saved.theme : defaults.theme,
      accent: accentPresets.find(preset => preset.id === saved?.accent)?.id ?? defaults.accent,
    };
  } catch { return defaults; }
}

/** Applies the selected theme before paint; preferences are local to this account and browser. */
export function useAppearance(userId: string) {
  const [appearance, setAppearance] = useState<Appearance>(() => read(userId));
  const [storageError, setStorageError] = useState("");
  useLayoutEffect(() => {
    const root = document.documentElement;
    const media = matchMedia("(prefers-color-scheme: dark)");
    function apply() {
      root.dataset.theme = appearance.theme === "system" ? (media.matches ? "dark" : "light") : appearance.theme;
    }
    root.dataset.accent = appearance.accent;
    apply();
    media.addEventListener("change", apply);
    return () => {
      media.removeEventListener("change", apply);
      delete root.dataset.theme;
      delete root.dataset.accent;
    };
  }, [appearance]);
  function updateAppearance(next: Appearance) {
    setAppearance(next);
    try { localStorage.setItem(`ceo:appearance:${userId}`, JSON.stringify(next)); setStorageError(""); }
    catch { setStorageError("Applied for now. Your browser could not save this preference."); }
  }
  return { appearance, updateAppearance, storageError };
}
