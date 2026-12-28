<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import type { QScrollArea } from "quasar";
import Socket from "@tauri-apps/plugin-websocket";
import { desktop, errorMessage, recordActivity } from "../../services/desktop";
import type { ConnectionState } from "../../services/devices";
import { persisted } from "../../stores/preferences";
import { scrollAfterChange, useDeviceLog, useTimedSend } from "../../composables/deviceTools";

const { t } = useI18n();
const config = persisted("tauri-vue.websocket", { scheme: "ws", host: "127.0.0.1", port: 9501, path: "/", json: true, seconds: 1 });
const connection = shallowRef<Socket | null>(null);
const state = ref<ConnectionState>("idle");
const payload = ref("");
const timed = ref(false);
const clearOnReceive = ref(false);
const paused = ref(false);
const chatBox = ref<QScrollArea | null>(null);
const debugBox = ref<QScrollArea | null>(null);
const messages = useDeviceLog();
const debug = useDeviceLog(120);
const connected = computed(() => state.value === "connected");
let unlisten: (() => void) | undefined;
let attempt = 0;
const decoder = new TextDecoder();
debug.append(t("ready"));

const address = computed(() => {
  const host = config.host.trim();
  const path = config.path.trim();
  if (!host || /[/\s?#@]/.test(host) || !Number.isInteger(config.port) || config.port < 1 || config.port > 65535) return "";
  const endpoint = host.includes(":") && !host.startsWith("[") ? "[" + host + "]" : host;
  const url = config.scheme + "://" + endpoint + ":" + config.port + (path.startsWith("/") ? path : "/" + path);
  try { return new URL(url).href; } catch { return ""; }
});

function log(message: string) {
  debug.append(message);
  scrollAfterChange(debugBox);
}

async function connect() {
  if (!address.value) { log(t("invalidAddress")); return; }
  if (!desktop) { log(t("nativeRequired")); return; }
  const token = ++attempt;
  state.value = "connecting";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const opening = Socket.connect(address.value, { maxMessageSize: 1024 * 1024, maxFrameSize: 1024 * 1024 });
    void opening.then((socket) => {
      if (token !== attempt) void socket.disconnect().catch(() => undefined);
    }).catch(() => undefined);
    const socket = await Promise.race([
      opening,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(t("connectionTimeout"))), 12000);
      }),
    ]);
    if (token !== attempt) return;
    connection.value = socket;
    unlisten = socket.addListener((message) => {
      if (connection.value !== socket) return;
      if (message.type === "Close") {
        release();
        log(message.data?.reason || t("idle"));
        recordActivity("websocket", "remote disconnect");
        return;
      }
      if (paused.value || (message.type !== "Text" && message.type !== "Binary")) return;
      const text = message.type === "Text" ? message.data : decoder.decode(Uint8Array.from(message.data));
      let rendered = text;
      if (config.json) {
        try { rendered = JSON.stringify(JSON.parse(text), null, 2); } catch { /* retain non-JSON text */ }
      }
      if (clearOnReceive.value) messages.lines.value = [];
      messages.append(rendered);
      scrollAfterChange(chatBox);
    });
    state.value = "connected";
    log(t("connected"));
    recordActivity("websocket", "connected");
  } catch (error) {
    if (token !== attempt) return;
    release();
    log(errorMessage(error));
    recordActivity("websocket", "connection failed");
  } finally { clearTimeout(timer); }
}

function release() {
  attempt++;
  unlisten?.();
  unlisten = undefined;
  connection.value = null;
  timed.value = false;
  state.value = "idle";
}
async function disconnect() {
  const socket = connection.value;
  release();
  if (socket) {
    try {
      await socket.disconnect();
      log(t("idle"));
      recordActivity("websocket", "disconnected");
    } catch (error) { log(errorMessage(error)); }
  }
}

async function send() {
  const socket = connection.value;
  if (!socket || !payload.value) return;
  try {
    await socket.send(payload.value);
    log(t("send") + " · " + new TextEncoder().encode(payload.value).length + " B");
  } catch (error) {
    timed.value = false;
    log(errorMessage(error));
  }
}
useTimedSend(() => timed.value && connected.value, () => Math.max(1, config.seconds || 1) * 1000, send);
onUnmounted(() => { void disconnect(); });
</script>

<template>
  <q-page padding class="column no-wrap">
    <div class="device-page col">
      <div class="device-stack">
        <q-card flat bordered>
          <q-card-section class="row justify-between items-center">
            <h2 class="text-h6 q-ma-none">{{ t('server') }}</h2>
            <q-badge :color="connected ? 'positive' : state === 'connecting' ? 'primary' : 'grey-6'" :label="t(state)" />
          </q-card-section>
          <q-separator />
          <q-form class="q-pa-md q-gutter-y-md" @submit="connect">
            <div class="field-grid">
              <q-select v-model="config.scheme" :options="[{ value: 'ws', label: 'ws://' }, { value: 'wss', label: 'wss://' }]"
                map-options emit-value dense :label="t('protocol')" :disable="state !== 'idle'" />
              <q-input v-model="config.host" dense :label="t('host')" :disable="state !== 'idle'" />
              <q-input v-model.number="config.port" dense type="number" min="1" max="65535" :label="t('port')" :disable="state !== 'idle'" />
              <q-input v-model="config.path" dense :label="t('path')" :disable="state !== 'idle'" />
            </div>
            <q-banner dense>
              <span class="text-caption q-mr-sm">{{ t('resolvedUrl') }}</span><strong class="log-content">{{ address || '—' }}</strong>
            </q-banner>
            <div class="row q-gutter-sm">
              <q-btn no-caps color="primary" icon="link" type="submit" :label="t('connect')" :loading="state === 'connecting'" :disable="connected" />
              <q-btn flat no-caps :label="t('disconnect')" :disable="state === 'idle'" @click="disconnect" />
            </div>
          </q-form>
        </q-card>
        <q-card flat bordered>
          <q-card-section><h2 class="text-h6 q-ma-none">{{ t('sendSettings') }}</h2></q-card-section>
          <q-separator />
          <q-card-section class="q-gutter-y-sm">
            <q-input v-model="payload" type="textarea" rows="6"
              :placeholder="t('wsPayload')" :aria-label="t('wsPayload')" />
            <div class="row items-center q-gutter-sm">
              <q-toggle v-model="timed" :label="t('timedSend')" :disable="!connected" />
              <q-input v-model.number="config.seconds" dense type="number" min="1" :suffix="t('seconds')"
                :aria-label="t('timedSend')" style="width: 75px" />
              <q-space />
              <q-btn no-caps color="primary" icon="send" :label="t('send')" :disable="!connected || !payload" @click="send" />
            </div>
          </q-card-section>
        </q-card>
      </div>
      <div class="device-stack log-stack">
        <q-card flat bordered class="column no-wrap">
          <q-card-section class="row items-center justify-between q-gutter-y-sm">
            <h2 class="text-h6 q-ma-none">{{ t('messages') }}</h2>
            <div class="row items-center q-gutter-sm">
              <q-checkbox v-model="config.json" dense :label="t('jsonDecode')" />
              <q-checkbox v-model="clearOnReceive" dense :label="t('clearOnReceive')" />
              <q-checkbox v-model="paused" dense :label="t('pauseReceive')" />
              <q-btn flat dense no-caps icon="delete" :label="t('clearMessages')" @click="messages.lines.value = []" />
            </div>
          </q-card-section>
          <q-separator />
          <q-card-section class="col column no-wrap">
            <q-scroll-area ref="chatBox" class="col device-log" role="log" :aria-label="t('messages')">
              <div v-if="!messages.lines.value.length" class="text-caption">{{ t('noMessages') }}</div>
              <pre v-else class="log-content q-ma-none">{{ messages.log.value }}</pre>
            </q-scroll-area>
          </q-card-section>
        </q-card>
        <q-card flat bordered>
          <q-card-section><h2 class="text-h6 q-ma-none">{{ t('debug') }}</h2></q-card-section>
          <q-separator />
          <q-card-section>
            <q-scroll-area ref="debugBox" style="height: 120px" role="log" :aria-label="t('debug')"><pre class="log-content q-ma-none">{{ debug.log.value }}</pre></q-scroll-area>
          </q-card-section>
        </q-card>
      </div>
    </div>
  </q-page>
</template>
