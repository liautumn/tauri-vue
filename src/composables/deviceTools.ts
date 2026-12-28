import type { QScrollArea } from "quasar";
import { computed, nextTick, onUnmounted, ref, watch, type Ref } from "vue";

export const lineEndings = { none: "", cr: "\r", lf: "\n", crlf: "\r\n" };
export type LineEnding = keyof typeof lineEndings;

export function toHex(data: number[]) {
  return data.map((byte) => byte.toString(16).padStart(2, "0").toUpperCase()).join(" ");
}

export function parseHex(input: string) {
  const clean = input.replace(/\s+/g, "");
  if (!/^(?:[0-9a-f]{2})+$/i.test(clean)) return null;
  return (clean.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16));
}

export function useDeviceLog(limit = 200) {
  const lines = ref<{ time: string; text: string }[]>([]);
  const log = computed(() => lines.value.map(({ time, text }) => "[" + time + "] " + text).join("\n"));
  function append(text: string) {
    lines.value.push({ text, time: new Date().toLocaleTimeString() });
    if (lines.value.length > limit) lines.value.splice(0, lines.value.length - limit);
  }
  return { lines, log, append };
}

export function scrollAfterChange(target: Ref<QScrollArea | null>) {
  void nextTick(() => {
    const area = target.value;
    if (area) area.setScrollPosition("vertical", area.getScrollTarget().scrollHeight);
  });
}

export function useTimedSend(enabled: () => boolean, interval: () => number, send: () => Promise<void>) {
  let sending = false;
  const stop = watch([enabled, interval], ([active, milliseconds], _, cleanup) => {
    if (!active || !Number.isFinite(milliseconds) || milliseconds <= 0) return;
    const timer = window.setInterval(async () => {
      if (sending) return;
      sending = true;
      try { await send(); } finally { sending = false; }
    }, Math.min(2147483647, milliseconds));
    cleanup(() => clearInterval(timer));
  });
  onUnmounted(stop);
}
