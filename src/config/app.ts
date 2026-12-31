const env = import.meta.env;

const positiveNumber = (value: unknown, fallback: number) => {
  const parsed = Number(String(value ?? "").trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export type AppLocale = "zh" | "en";

export const appName = env.VITE_APP_NAME || "Tauri Vue";
export const defaultLocale: AppLocale = env.VITE_DEFAULT_LOCALE === "en-US" ? "en" : "zh";
export const repositorySlug = env.VITE_GITHUB_REPOSITORY || "liautumn/tauri-vue";
export const officialUrl = String(env.VITE_OFFICIAL_URL ?? "").trim();

export const updateStartupDelay = positiveNumber(env.VITE_UPDATE_STARTUP_DELAY, 10);
export const updateRestartDelay = positiveNumber(env.VITE_UPDATE_RESTART_DELAY, 30);
