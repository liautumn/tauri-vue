import { defineStore } from "pinia";
import { computed, ref, shallowRef, watch } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { updateRestartDelay } from "../config/app";
import { desktop, errorMessage } from "../services/desktop";
import { createLogger } from "../utils/logger";

const log = createLogger("updater");

export type UpdateInterval = "off" | "30m" | "1h" | "6h" | "24h";

export type UpdaterPhase =
  | "idle"
  | "checking"
  | "unsigned"
  | "available"
  | "downloading"
  | "downloaded"
  | "restarting"
  | "up-to-date"
  | "error";

export const updateIntervals: Record<UpdateInterval, number> = {
  off: 0,
  "30m": 30,
  "1h": 60,
  "6h": 360,
  "24h": 1440,
};

export const useUpdater = defineStore(
  "updater",
  () => {
    const phase = ref<UpdaterPhase>("idle");
    const pending = shallowRef<Update | null>(null);
    const progress = ref<number | null>(null);
    const error = ref("");
    const latestVersion = ref("");
    const restartAt = ref<number | null>(null);
    const autoUpdate = ref(true);
    const updateInterval = ref<UpdateInterval>("6h");
    const busy = computed(() => ["checking", "downloading", "restarting"].includes(phase.value));

    let restartTimer: number | undefined;

    function clearRestartTimer() {
      if (restartTimer !== undefined) {
        window.clearTimeout(restartTimer);
        restartTimer = undefined;
      }
    }

    function scheduleRestart() {
      clearRestartTimer();
      const delayMs = updateRestartDelay * 1000;
      restartAt.value = Date.now() + delayMs;
      log.info("Restart scheduled after update download", {
        version: latestVersion.value,
        restartAt: restartAt.value,
        delayMs,
      });
      restartTimer = window.setTimeout(() => {
        restartTimer = undefined;
        void installUpdate("timer");
      }, delayMs);
    }

    async function checkForUpdate(manual = false): Promise<UpdaterPhase> {
      if (busy.value || phase.value === "downloaded") return phase.value;
      log.info("Update check requested", { manual });
      clearRestartTimer();
      restartAt.value = null;
      phase.value = "checking";
      error.value = "";
      progress.value = null;
      latestVersion.value = "";

      try {
        const configured = await invoke<boolean>("updater_configured").catch(() => false);
        if (!desktop || !configured) {
          phase.value = "unsigned";
          log.warn("Updater skipped: signed updates are not configured");
          return phase.value;
        }
        const result = await check({ timeout: 15000 });
        const previous = pending.value;
        pending.value = result;
        if (previous && previous !== result) {
          try {
            await previous.close();
          } catch (closeError) {
            log.warn("Failed to close previous update handle", closeError);
          }
        }
        if (!result) {
          phase.value = "up-to-date";
          log.info("No update available");
          return phase.value;
        }
        latestVersion.value = result.version;
        phase.value = "available";
        log.info("Update available", { version: result.version, autoUpdate: autoUpdate.value });
        if (autoUpdate.value) void downloadUpdate();
        return "available";
      } catch (reason) {
        phase.value = "error";
        error.value = errorMessage(reason);
        log.error("Update check failed", reason);
        return "error";
      }
    }

    async function downloadUpdate() {
      const update = pending.value;
      if (!update || phase.value !== "available") return;
      log.info("Update download started", { version: update.version });
      phase.value = "downloading";
      error.value = "";
      progress.value = null;
      restartAt.value = null;
      let bytes = 0;
      let total = 0;
      try {
        await update.download((event) => {
          if (event.event === "Started") {
            total = event.data.contentLength ?? 0;
            log.info("Update download stream started", { version: update.version, total });
          } else if (event.event === "Progress") {
            bytes += event.data.chunkLength;
            if (total > 0) progress.value = Math.min(1, bytes / total);
          } else if (event.event === "Finished") {
            log.info("Update download stream finished", { version: update.version });
          }
        });
        progress.value = 1;
        phase.value = "downloaded";
        log.info("Update downloaded", { version: update.version, autoUpdate: autoUpdate.value });
        if (autoUpdate.value) scheduleRestart();
      } catch (reason) {
        phase.value = "available";
        error.value = errorMessage(reason);
        log.error("Update download failed", reason);
      }
    }

    async function installUpdate(trigger: "manual" | "timer" = "manual") {
      const update = pending.value;
      if (!update || phase.value !== "downloaded") return;
      clearRestartTimer();
      phase.value = "restarting";
      restartAt.value = null;
      error.value = "";
      log.info("Installing update", { trigger, version: update.version });
      try {
        await update.install();
      } catch (reason) {
        phase.value = "downloaded";
        error.value = errorMessage(reason);
        log.error("Update install failed", reason);
        return;
      }
      try {
        log.info("Update installed, restarting", { version: update.version });
        await relaunch();
      } catch (reason) {
        phase.value = "downloaded";
        error.value = errorMessage(reason);
        log.error("Update restart failed", reason);
      }
    }

    watch(autoUpdate, (enabled) => {
      log.info("Auto update setting changed", { enabled });
      if (enabled && phase.value === "downloaded") {
        scheduleRestart();
      } else if (!enabled && restartAt.value !== null) {
        clearRestartTimer();
        restartAt.value = null;
        log.info("Scheduled restart cancelled: auto update disabled");
      }
    });

    watch(updateInterval, (interval) => {
      log.info("Update interval setting changed", { interval });
    });

    return {
      phase,
      pending,
      progress,
      busy,
      error,
      latestVersion,
      restartAt,
      autoUpdate,
      updateInterval,
      checkForUpdate,
      downloadUpdate,
      installUpdate,
    };
  },
  {
    persist: {
      key: "updater-store",
      storage: localStorage,
      pick: ["autoUpdate", "updateInterval"],
    },
  },
);
