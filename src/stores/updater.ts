import { defineStore } from "pinia";
import { computed, shallowRef, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { desktop, errorMessage, recordActivity } from "../services/desktop";

type Phase = "idle" | "checking" | "unsigned" | "current" | "available" | "downloading" | "downloaded" | "installing" | "failed";

export const useUpdater = defineStore("updater", () => {
  const phase = ref<Phase>("idle");
  const pending = shallowRef<Update | null>(null);
  const downloaded = ref(false);
  const progress = ref<number | null>(null);
  const error = ref("");
  const busy = computed(() => ["checking", "downloading", "installing"].includes(phase.value));

  async function checkForUpdate() {
    if (busy.value || phase.value === "downloaded") return;
    phase.value = "checking";
    error.value = "";
    try {
      if (!desktop || !await invoke<boolean>("updater_configured")) {
        phase.value = "unsigned";
        return;
      }
      const result = await check({ timeout: 15000 });
      const previous = pending.value;
      pending.value = result;
      downloaded.value = false;
      if (previous) await previous.close();
      phase.value = result ? "available" : "current";
      recordActivity("updater", result ? "update available" : "up to date");
    } catch (reason) {
      phase.value = "failed";
      error.value = errorMessage(reason);
      recordActivity("updater", "check failed");
    }
  }

  async function download() {
    const update = pending.value;
    if (!update || busy.value) return;
    phase.value = "downloading";
    error.value = "";
    progress.value = null;
    let bytes = 0;
    let total = 0;
    try {
      await update.download((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? 0;
        if (event.event === "Progress") {
          bytes += event.data.chunkLength;
          if (total) progress.value = Math.min(1, bytes / total);
        }
      });
      downloaded.value = true;
      progress.value = 1;
      phase.value = "downloaded";
      recordActivity("updater", "download finished");
    } catch (reason) {
      phase.value = "available";
      error.value = errorMessage(reason);
      recordActivity("updater", "download failed");
    }
  }

  async function install() {
    if (!pending.value || !downloaded.value || busy.value) return;
    phase.value = "installing";
    error.value = "";
    try {
      await pending.value.install();
      await relaunch();
    } catch (reason) {
      phase.value = "downloaded";
      error.value = errorMessage(reason);
      recordActivity("updater", "install failed");
    }
  }

  return { phase, pending, progress, busy, error, checkForUpdate, download, install };
});
