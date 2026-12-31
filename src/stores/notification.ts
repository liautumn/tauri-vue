import { defineStore } from "pinia";
import { ref, watch } from "vue";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { desktop } from "../services/desktop";
import { createLogger } from "../utils/logger";

export interface AppNotification {
  id: number;
  title: string;
  content: string;
  timestamp: number;
}

const log = createLogger("notification");
let nextId = 1;

export const useNotificationStore = defineStore(
  "notification",
  () => {
    // 桌面通知开关（持久化）
    const enabled = ref(true);
    // 消息列表仅当前会话保留，不持久化
    const messages = ref<AppNotification[]>([]);

    async function showSystemNotification(title: string, content: string) {
      let granted = await isPermissionGranted();
      if (!granted) granted = (await requestPermission()) === "granted";
      if (!granted) {
        log.warn("System notification permission denied", { title });
        return false;
      }
      sendNotification({ title, body: content });
      log.info("System notification shown", { title });
      return true;
    }

    const push = (title: string, content: string, options: { system?: boolean } = {}) => {
      const message: AppNotification = { id: nextId++, title, content, timestamp: Date.now() };
      messages.value.unshift(message);
      // 默认仅在应用后台（窗口失焦或隐藏）时发系统通知；options.system 可强制提醒
      const inBackground =
        typeof document !== "undefined" && (document.hidden || !document.hasFocus());
      const useSystemNotification =
        enabled.value && desktop && (options.system === true || inBackground);
      log.info("Message pushed", { title, useSystemNotification, systemForced: options.system === true });
      if (useSystemNotification) {
        void showSystemNotification(title, content).catch((error) => {
          log.error("Failed to show system notification", error);
        });
      }
      return message;
    };

    const clear = () => {
      log.info("Messages cleared", { count: messages.value.length });
      messages.value = [];
    };

    watch(enabled, (value) => {
      log.info("Desktop notification setting changed", { enabled: value });
    });

    return {
      enabled,
      messages,
      push,
      clear,
    };
  },
  {
    persist: {
      key: "notification-store",
      storage: localStorage,
      pick: ["enabled"],
    },
  },
);
