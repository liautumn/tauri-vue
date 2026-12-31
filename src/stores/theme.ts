import { defineStore } from "pinia";
import { computed, onScopeDispose, ref, watch } from "vue";
import { createLogger } from "../utils/logger";

const log = createLogger("theme");

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const accentColors = ["#f97316", "#6366f1", "#006be6", "#14b8a6", "#22c55e", "#ec4899", "#6b7280"];
export const defaultAccent = "#f97316";
export const defaultFontSize = 14;
const minFontSize = 12;
const maxFontSize = 18;

type Rgb = [number, number, number];

const hexToRgb = (hex: string): Rgb => {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
};

// 模拟 Element Plus 的 mix 算法：result = primary * (1 - weight) + mixRgb * weight
const mixColor = (primary: Rgb, mixRgb: Rgb, weight: number): string => {
  const channel = (i: number) => Math.round(primary[i] * (1 - weight) + mixRgb[i] * weight);
  return `#${[0, 1, 2].map((i) => channel(i).toString(16).padStart(2, "0")).join("")}`;
};

// 将强调色写入 Element Plus 的主色与派生色阶
const applyAccent = (theme: ResolvedTheme, hex: string) => {
  if (typeof document === "undefined") return;
  const color = /^#[0-9a-f]{6}$/i.test(hex) ? hex : defaultAccent;
  const primary = hexToRgb(color);
  const root = document.documentElement;
  const mixBase: Rgb = theme === "dark" ? [20, 20, 20] : [255, 255, 255];
  const darkBase: Rgb = theme === "dark" ? [255, 255, 255] : [0, 0, 0];
  root.style.setProperty("--el-color-primary", color);
  root.style.setProperty("--el-color-primary-rgb", primary.join(", "));
  for (const level of [3, 5, 7, 8, 9]) {
    root.style.setProperty(`--el-color-primary-light-${level}`, mixColor(primary, mixBase, level * 0.1));
  }
  root.style.setProperty("--el-color-primary-dark-2", mixColor(primary, darkBase, 0.2));
};

const applyFontSize = (size: number) => {
  if (typeof document === "undefined") return;
  const clamped = Math.min(maxFontSize, Math.max(minFontSize, Math.round(size || defaultFontSize)));
  document.documentElement.style.setProperty("--app-font-scale", String(clamped / defaultFontSize));
};

const getSystemTheme = (): ResolvedTheme => {
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};

const applyTheme = (theme: ResolvedTheme) => {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
};

export const useThemeStore = defineStore(
  "theme",
  () => {
    const preference = ref<ThemePreference>("system");
    const accentColor = ref(defaultAccent);
    const fontSize = ref(defaultFontSize);
    const systemTheme = ref<ResolvedTheme>(getSystemTheme());
    const resolvedTheme = computed<ResolvedTheme>(() =>
      preference.value === "system" ? systemTheme.value : preference.value,
    );

    let mediaQuery: MediaQueryList | null = null;
    const handleSystemChange = (event: MediaQueryListEvent) => {
      systemTheme.value = event.matches ? "dark" : "light";
    };
    const watchSystemTheme = () => {
      if (typeof window === "undefined" || !window.matchMedia) return;
      mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      systemTheme.value = mediaQuery.matches ? "dark" : "light";
      mediaQuery.addEventListener("change", handleSystemChange);
      onScopeDispose(() => mediaQuery?.removeEventListener("change", handleSystemChange));
    };

    const setPreference = (next: ThemePreference) => {
      preference.value = next;
    };

    watch(resolvedTheme, (theme) => applyTheme(theme), { immediate: true });
    watch(
      [resolvedTheme, accentColor],
      ([theme, accent]) => {
        applyAccent(theme, accent);
        log.info("Accent applied", { theme, accentColor: accent });
      },
      { immediate: true },
    );
    watch(
      fontSize,
      (size) => {
        applyFontSize(size);
        log.info("Font size changed", { fontSize: size });
      },
      { immediate: true },
    );
    watch(
      preference,
      (pref) => {
        log.info("Theme preference changed", { preference: pref });
      },
      { immediate: true },
    );

    watchSystemTheme();

    return {
      preference,
      accentColor,
      fontSize,
      resolvedTheme,
      setPreference,
    };
  },
  {
    persist: {
      key: "theme-store",
      storage: localStorage,
    },
  },
);
