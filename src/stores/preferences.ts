import { defineStore } from "pinia";
import { reactive, watch } from "vue";
import { defaultLocale } from "../config/app";

export const accentColors = ["#fa7517", "#625cea", "#2d66db", "#1bac9f", "#18bd58", "#e83e93", "#6b7280"];
export const updateIntervals = { off: 0, "30m": 30, "1h": 60, "6h": 360, "24h": 1440 };
export type UpdateInterval = keyof typeof updateIntervals;

function defaults() {
  return {
    locale: defaultLocale as "zh-CN" | "en-US",
    theme: "system" as "system" | "light" | "dark",
    accent: accentColors[0],
    fontSize: 14,
    desktopNotifications: true,
    autoUpdate: true,
    updateInterval: "6h" as UpdateInterval,
    mini: false,
  };
}

export function persisted<T extends object>(key: string, initial: T) {
  let saved: Partial<T> = {};
  try { saved = JSON.parse(localStorage.getItem(key) ?? "{}") ?? {}; } catch { /* use defaults */ }
  const state = reactive({ ...initial, ...saved });
  watch(state, () => {
    try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* keep the in-memory values */ }
  }, { deep: true });
  return state;
}

export const usePreferences = defineStore("preferences", () => {
  const settings = persisted("tauri-vue.preferences", defaults());
  function reset() { Object.assign(settings, defaults(), { mini: settings.mini }); }
  return { settings, reset };
});
