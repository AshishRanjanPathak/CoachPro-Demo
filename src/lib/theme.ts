export const THEME_STORAGE_KEY = "coachpro_theme";
export const LIGHT_THEME_COLOR = "#FAFAFA";
export const DARK_THEME_COLOR = "#101010";

export function getStoredThemeIsDark(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) !== "light";
  } catch {
    return true;
  }
}

/**
 * Applies light/dark theme consistently across CSS classes, native browser `colorScheme`,
 * and `<meta name="theme-color">`, avoiding half-dark OS controls in light mode.
 */
export function applyThemeToDocument(isDark: boolean, persist = true): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("dark", isDark);
  root.classList.toggle("light", !isDark);
  root.style.colorScheme = isDark ? "dark" : "light";

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute("content", isDark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR);
  }

  if (persist && typeof window !== "undefined") {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? "dark" : "light");
    } catch {
      // Ignore storage write restrictions
    }
  }
}
