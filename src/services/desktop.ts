import { invoke, isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { repositorySlug } from "../config/app";

const repository = "https://github.com/" + repositorySlug;
export const desktop = isTauri();

export function recordActivity(area: string, action: string) {
  if (desktop) void invoke("app_activity", { area, action }).catch(() => undefined);
}

export function openRepository(path: string) {
  const url = repository + path;
  if (desktop) return openUrl(url);
  window.open(url, "_blank", "noopener,noreferrer");
  return Promise.resolve();
}

export function errorMessage(error: unknown) {
  return typeof error === "string" ? error : error instanceof Error ? error.message : String(error);
}
