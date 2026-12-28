import { defineStore } from "pinia";
import { ref } from "vue";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { desktop, recordActivity } from "../services/desktop";
import { usePreferences } from "./preferences";

export const useNotifications = defineStore("notifications", () => {
  const items = ref<{ title: string; body: string; time: number }[]>([]);
  const unread = ref(0);
  function add(title: string, body: string) {
    items.value = [{ title, body, time: Date.now() }, ...items.value].slice(0, 30);
    unread.value++;
  }
  async function send(title: string, body: string) {
    add(title, body);
    recordActivity("notifications", "notification added");
    if (!desktop || !usePreferences().settings.desktopNotifications) return true;
    const allowed = await isPermissionGranted() || await requestPermission() === "granted";
    if (allowed) sendNotification({ title, body });
    return allowed;
  }
  return { items, unread, send, add };
});
