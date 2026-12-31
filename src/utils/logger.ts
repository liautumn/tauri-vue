import { invoke, isTauri } from "@tauri-apps/api/core";


type LogLevel = "debug" | "info" | "warn" | "error";

export interface ScopedLogger {
  info(message: string, details?: unknown): void;
  warn(message: string, details?: unknown): void;
  error(message: string, details?: unknown): void;
  debug(message: string, details?: unknown): void;
}

const normalizeDetails = (details: unknown): unknown => {
  if (details === undefined) return undefined;
  if (details instanceof Error) {
    return { name: details.name, message: details.message, stack: details.stack };
  }
  if (typeof details === "object" && details !== null) {
    try {
      return JSON.parse(JSON.stringify(details));
    } catch {
      return String(details);
    }
  }
  return details;
};

const write = (level: LogLevel, scope: string, message: string, details?: unknown) => {
  const text = String(message);
  const consoleMethod =
    level === "debug"
      ? console.debug.bind(console)
      : level === "warn"
        ? console.warn.bind(console)
        : level === "error"
          ? console.error.bind(console)
          : console.info.bind(console);
  if (details === undefined) consoleMethod(`[${scope}] ${text}`);
  else consoleMethod(`[${scope}] ${text}`, details);

  if (level === "debug" || !isTauri()) return;
  const payload = normalizeDetails(details);
  void invoke("app_log", { level, scope, message: text, details: payload ?? null }).catch((error) => {
    console.error(`[${scope}] Failed to write log`, error);
  });
};

export const createLogger = (scope: string): ScopedLogger => ({
  info: (message, details) => write("info", scope, message, details),
  warn: (message, details) => write("warn", scope, message, details),
  error: (message, details) => write("error", scope, message, details),
  debug: (message, details) => write("debug", scope, message, details),
});

const defaultLogger: ScopedLogger = {
  info: (message, details) => write("info", "app", message, details),
  warn: (message, details) => write("warn", "app", message, details),
  error: (message, details) => write("error", "app", message, details),
  debug: (message, details) => write("debug", "app", message, details),
};

export default defaultLogger;
