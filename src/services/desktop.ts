import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { repositorySlug } from "../config/app";

export const desktop = isTauri();
export const repositoryUrl = "https://github.com/" + repositorySlug;

export function openExternal(url: string) {
  if (desktop) return openUrl(url);
  window.open(url, "_blank", "noopener,noreferrer");
  return Promise.resolve();
}

export function openRepository(path: string) {
  return openExternal(repositoryUrl + path);
}

export function errorMessage(error: unknown) {
  return typeof error === "string" ? error : error instanceof Error ? error.message : String(error);
}
