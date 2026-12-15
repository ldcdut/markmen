import { ThemeName } from "../types";

export const themeLabels: Array<{ value: ThemeName; label: string; dark?: boolean }> = [
  { value: "Github", label: "Github" },
  { value: "Gothic", label: "Gothic" },
  { value: "Newsprint", label: "Newsprint" },
  { value: "Night", label: "Night", dark: true },
  { value: "Pixyll", label: "Pixyll" },
  { value: "Whitey", label: "Whitey" }
];

export const defaultPreferences = {
  autoSave: true,
  autoPair: true,
  smartQuotes: false,
  spellCheck: true,
  restoreSession: true,
  fontSize: 16,
  contentWidth: 860,
  theme: "Github" as ThemeName,
  followSystem: false,
  sidebarView: "outline" as const,
  showSidebar: true
};

export function normalizeTheme(value?: string): ThemeName {
  const match = themeLabels.find((theme) => theme.value.toLowerCase() === value?.toLowerCase());
  return match?.value || "Github";
}

export function systemPrefersDark(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches || false;
}

export function resolveTheme(theme: ThemeName, followSystem: boolean, systemDark: boolean): ThemeName {
  return followSystem && systemDark ? "Night" : theme;
}

export function isDarkTheme(theme: ThemeName, followSystem: boolean, systemDark?: boolean): boolean {
  return resolveTheme(theme, followSystem, systemDark ?? systemPrefersDark()) === "Night";
}
