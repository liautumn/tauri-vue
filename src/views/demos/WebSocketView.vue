<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";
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
const chatBox = ref<HTMLElement | null>(null);
const debugBox = ref<HTMLElement | null>(null);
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
  <q-page class="app-page">
    <div class="device-grid">
      <div class="panel-stack ws-left">
        <q-card flat bordered class="panel">
          <q-card-section class="panel-body row justify-between items-center">
            <h2 class="panel-heading q-ma-none">{{ t('server') }}</h2>
            <q-badge outline :color="connected ? 'positive' : state === 'connecting' ? 'primary' : 'grey-6'" :label="t(state)" />
          </q-card-section>
          <q-separator inset />
          <q-form class="panel-body q-gutter-y-md" @submit="connect">
            <div class="field-grid">
              <q-select v-model="config.scheme" :options="[{ value: 'ws', label: 'ws://' }, { value: 'wss', label: 'wss://' }]"
                map-options emit-value outlined dense :label="t('protocol')" :disable="state !== 'idle'" />
              <q-input v-model="config.host" outlined dense :label="t('host')" :disable="state !== 'idle'" />
              <q-input v-model.number="config.port" outlined dense type="number" min="1" max="65535" :label="t('port')" :disable="state !== 'idle'" />
              <q-input v-model="config.path" outlined dense :label="t('path')" :disable="state !== 'idle'" />
            </div>
            <q-banner dense rounded style="background: var(--app-subtle)">
              <span class="app-muted q-mr-sm">{{ t('resolvedUrl') }}</span><strong class="mono" style="overflow-wrap: anywhere">{{ address || '—' }}</strong>
            </q-banner>
            <div class="row q-gutter-sm">
              <q-btn unelevated no-caps color="primary" icon="o_link" type="submit" :label="t('connect')" :loading="state === 'connecting'" :disable="connected" />
              <q-btn outline no-caps :label="t('disconnect')" :disable="state === 'idle'" @click="disconnect" />
            </div>
          </q-form>
        </q-card>
        <q-card flat bordered class="panel panel-section">
          <q-card-section class="panel-body"><h2 class="panel-heading q-ma-none">{{ t('sendSettings') }}</h2></q-card-section>
          <q-separator inset />
          <q-card-section class="panel-body panel-section col q-gutter-y-sm">
            <q-input v-model="payload" outlined type="textarea" class="mono flex-input" input-style="min-height: 125px"
              :placeholder="t('wsPayload')" :aria-label="t('wsPayload')" />
            <div class="row items-center q-gutter-sm">
              <q-toggle v-model="timed" :label="t('timedSend')" :disable="!connected" />
              <q-input v-model.number="config.seconds" outlined dense type="number" min="1" :suffix="t('seconds')"
                :aria-label="t('timedSend')" style="width: 75px" />
              <q-space />
              <q-btn unelevated no-caps color="primary" icon="o_send" :label="t('send')" :disable="!connected || !payload" @click="send" />
            </div>
          </q-card-section>
        </q-card>
      </div>
      <div class="panel-stack ws-right">
        <q-card flat bordered class="panel panel-section">
          <q-card-section class="panel-body row items-center justify-between q-gutter-y-sm">
            <h2 class="panel-heading q-ma-none">{{ t('messages') }}</h2>
            <div class="row items-center q-gutter-sm">
              <q-checkbox v-model="config.json" dense :label="t('jsonDecode')" />
              <q-checkbox v-model="clearOnReceive" dense :label="t('clearOnReceive')" />
              <q-checkbox v-model="paused" dense :label="t('pauseReceive')" />
              <q-btn flat dense no-caps icon="o_delete" :label="t('clearMessages')" @click="messages.lines.value = []" />
            </div>
          </q-card-section>
          <q-separator inset />
          <q-card-section class="panel-body panel-section col">
            <div ref="chatBox" class="message-box col mono" role="log" :aria-label="t('messages')">
              <div v-if="!messages.lines.value.length" class="app-muted">{{ t('noMessages') }}</div>
              <pre v-else class="log-content">{{ messages.log.value }}</pre>
            </div>
          </q-card-section>
        </q-card>
        <q-card flat bordered class="panel panel-section">
          <q-card-section class="panel-body"><h2 class="panel-heading q-ma-none">{{ t('debug') }}</h2></q-card-section>
          <q-separator inset />
          <q-card-section class="panel-body panel-section col">
            <div ref="debugBox" class="message-box col mono" role="log" :aria-label="t('debug')"><pre class="log-content">{{ debug.log.value }}</pre></div>
          </q-card-section>
        </q-card>
      </div>
    </div>
  </q-page>
</template>

<style scoped>
.ws-left { grid-template-rows: auto minmax(245px, 1fr); }
.ws-right { grid-template-rows: minmax(240px, 1fr) minmax(164px, .39fr); }
.message-box { contain: size; min-height: 92px; }
</style>
