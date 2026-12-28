<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useQuasar } from "quasar";
import { useI18n } from "vue-i18n";
import { desktop, errorMessage } from "../../services/desktop";
import { newSession, transport, type ConnectionState, type TransportConfig } from "../../services/devices";
import { persisted } from "../../stores/preferences";
import { lineEndings, parseHex, scrollAfterChange, toHex, useTimedSend, type LineEnding } from "../../composables/deviceTools";

const { t } = useI18n();
const q = useQuasar();
const config = persisted("tauri-vue.transport", {
  mode: "serial" as "serial" | "tcp", portPath: "", baudRate: 9600, dataBits: 8,
  parity: "none", stopBits: 1, flowControl: "none", host: "", tcpPort: 8160,
  hexSend: true, lineEnding: "none" as LineEnding, sendInterval: 1000, display: "hex", autoScroll: true,
});
const state = ref<ConnectionState>("idle");
const ports = ref<string[]>([]);
const refreshing = ref(false);
const input = ref("");
const history = ref<{ value: string; hex: boolean; time: number }[]>([]);
const showHistory = ref(false);
const autoSend = ref(false);
const sending = ref(false);
const sent = ref(0);
const received = ref(0);
const elapsed = ref(0);
const start = ref<number | null>(null);
const outputBox = ref<HTMLElement | null>(null);
const frames = ref<{ time: string; text?: string; data?: number[] }[]>([]);
const serial = computed(() => config.mode === "serial");
const isConnected = computed(() => state.value === "connected");
const duration = computed(() => [Math.floor(elapsed.value / 3600), Math.floor(elapsed.value / 60) % 60, elapsed.value % 60]
  .map((value) => String(value).padStart(2, "0")).join(":"));
const rate = computed(() => elapsed.value ? Math.round((sent.value + received.value) / elapsed.value) : 0);
const protocolOptions = computed(() => [{ value: "serial", label: t("serial") }, { value: "tcp", label: "TCP" }]);
const parityOptions = computed(() => ["none", "even", "odd"].map((value) => ({ value, label: t(value) })));
const flowOptions = computed(() => ["none", "hardware"].map((value) => ({ value, label: t(value) })));
const formatOptions = computed(() => ["hex", "text", "both"].map((value) => ({ value, label: t(value) })));
const endings = computed(() => [{ value: "none", label: t("none") }, ...["CR", "LF", "CRLF"].map((label) => ({ value: label.toLowerCase(), label }))]);
const baudRates = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600, 1000000];
const decoder = new TextDecoder();
let session: string | null = null;
let dispose: (() => void) | undefined;
let alive = true;

const receiveText = computed(() => frames.value.map(({ time, text, data }) => {
  if (!data) return "[" + time + "] " + text;
  const parsed = config.display === "hex" ? toHex(data) : decoder.decode(Uint8Array.from(data));
  return "[" + time + "] RX " + parsed + (config.display === "both" ? "\n" + toHex(data) : "");
}).join("\n"));

function append(entry: { text?: string; data?: number[] }) {
  frames.value.push({ time: new Date().toLocaleTimeString() + "." + String(Date.now() % 1000).padStart(3, "0"), ...entry });
  if (frames.value.length > 200) frames.value.shift();
}
watch(receiveText, () => { if (config.autoScroll) scrollAfterChange(outputBox); });
function report(message: string) {
  append({ text: message });
  q.notify({ color: "negative", message });
}

async function refreshPorts() {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    if (!desktop) return;
    ports.value = await transport.ports();
    append({ text: t("refreshedPorts") });
  } catch (error) { report(errorMessage(error)); }
  finally { refreshing.value = false; }
}
function closed() {
  session = null;
  state.value = "idle";
  autoSend.value = false;
  start.value = null;
}

async function connect() {
  if (!desktop) { report(t("nativeRequired")); return; }
  if (state.value !== "idle" || !dispose) return;
  if (serial.value && !config.portPath) { report(t("missingPort")); return; }
  if (!serial.value && (!config.host.trim() || !Number.isInteger(config.tcpPort) || config.tcpPort < 1 || config.tcpPort > 65535)) {
    report(t("invalidAddress"));
    return;
  }
  const options: TransportConfig = serial.value ? {
    kind: "serial", path: config.portPath, baudRate: config.baudRate,
    dataBits: config.dataBits, parity: config.parity, stopBits: config.stopBits, flowControl: config.flowControl,
  } : { kind: "tcp", host: config.host, port: config.tcpPort };
  const id = newSession();
  session = id;
  state.value = "connecting";
  sent.value = 0;
  received.value = 0;
  elapsed.value = 0;
  try {
    await transport.connect(id, options);
    if (!alive) { await transport.disconnect(id); return; }
    if (session !== id) return;
    state.value = "connected";
    start.value = Date.now();
    append({ text: t("connected") });
  } catch (error) {
    if (session !== id) return;
    closed();
    report(errorMessage(error));
  }
}

async function disconnect() {
  if (!session) return;
  try { await transport.disconnect(session); }
  catch (error) { report(errorMessage(error)); }
}

async function send() {
  const id = session;
  const source = input.value ?? "";
  if (!id || !isConnected.value || sending.value || !source) return;
  const hex = config.hexSend;
  const bytes = hex ? parseHex(source) : Array.from(new TextEncoder().encode(source + lineEndings[config.lineEnding]));
  if (!bytes) { autoSend.value = false; report(t("invalidHex")); return; }
  sending.value = true;
  try {
    await transport.send(id, bytes);
    if (session !== id) return;
    sent.value += bytes.length;
    if (history.value[0]?.value !== source || history.value[0]?.hex !== hex) {
      history.value = [{ value: source, hex, time: Date.now() }, ...history.value].slice(0, 40);
    }
  } catch (error) {
    if (session === id) { autoSend.value = false; report(errorMessage(error)); }
  } finally { sending.value = false; }
}

onMounted(async () => {
  if (!desktop) return;
  try {
    const unlisten = await transport.listen((event) => {
      if (event.session !== session) return;
      if (event.type === "closed") {
        closed();
        append({ text: event.error ?? t("idle") });
      } else {
        received.value += event.data.length;
        append({ data: event.data });
      }
    });
    if (!alive) { unlisten(); return; }
    dispose = unlisten;
    if (serial.value) await refreshPorts();
  } catch (error) { report(errorMessage(error)); }
});
watch(serial, (enabled) => { if (enabled) void refreshPorts(); });
const clock = window.setInterval(() => {
  if (start.value !== null) elapsed.value = Math.max(0, Math.floor((Date.now() - start.value) / 1000));
}, 1000);
onUnmounted(() => {
  alive = false;
  clearInterval(clock);
  dispose?.();
  if (session) void transport.disconnect(session).catch(() => undefined);
});
useTimedSend(() => autoSend.value && isConnected.value, () => Math.max(20, config.sendInterval || 1000), send);
</script>

<template>
  <q-page class="app-page">
    <div class="device-grid transport-grid">
      <div class="panel-stack transport-stack">
        <q-card flat bordered class="panel">
          <q-card-section class="panel-body row items-center justify-between">
            <h2 class="panel-heading q-ma-none">{{ t('connection') }}</h2>
            <q-badge outline :color="isConnected ? 'positive' : state === 'connecting' ? 'primary' : 'grey-6'" :label="t(state)" />
          </q-card-section>
          <q-separator inset />
          <q-form class="panel-body q-gutter-y-md" @submit="connect">
            <div>
              <div class="app-muted q-mb-xs">{{ t('protocol') }}</div>
              <q-btn-toggle v-model="config.mode" :options="protocolOptions" :disable="state !== 'idle'" unelevated no-caps
                :aria-label="t('protocol')" />
            </div>
            <template v-if="serial">
              <q-select v-model="config.portPath" outlined dense :options="ports" :label="t('selectSerial')" :disable="state !== 'idle'" />
              <div class="serial-fields q-col-gutter-sm">
                <q-select v-model="config.baudRate" outlined dense :options="baudRates" :label="t('baudRate')" :disable="state !== 'idle'" />
                <q-select v-model="config.dataBits" outlined dense :options="[7, 8]" :label="t('dataBits')" :disable="state !== 'idle'" />
                <q-select v-model="config.parity" outlined dense emit-value map-options :options="parityOptions" :label="t('parity')" :disable="state !== 'idle'" />
                <q-select v-model="config.stopBits" outlined dense :options="[1, 2]" :label="t('stopBits')" :disable="state !== 'idle'" />
                <q-select v-model="config.flowControl" outlined dense emit-value map-options :options="flowOptions" :label="t('flowControl')" :disable="state !== 'idle'" />
              </div>
            </template>
            <div v-else class="field-grid">
              <q-input v-model="config.host" outlined dense :label="t('host')" placeholder="127.0.0.1" :disable="state !== 'idle'" />
              <q-input v-model.number="config.tcpPort" outlined dense type="number" min="1" max="65535" :label="t('port')" :disable="state !== 'idle'" />
            </div>
            <div class="row q-gutter-sm">
              <q-btn unelevated no-caps color="primary" icon="o_link" type="submit" :label="t('connect')" :loading="state === 'connecting'" :disable="isConnected" />
              <q-btn outline no-caps :label="t('disconnect')" :disable="!isConnected" @click="disconnect" />
              <q-btn v-if="serial" outline icon="o_refresh" :aria-label="t('refreshPorts')" :loading="refreshing" @click="refreshPorts" />
            </div>
          </q-form>
        </q-card>

        <q-card flat bordered class="panel panel-section">
          <q-card-section class="panel-body"><h2 class="panel-heading q-ma-none">{{ t('send') }}</h2></q-card-section>
          <q-separator inset />
          <q-card-section class="panel-body panel-section col q-gutter-y-sm">
            <q-input v-model="input" type="textarea" outlined class="mono flex-input" input-style="min-height: 120px"
              :placeholder="t(config.hexSend ? 'serialInput' : 'textInput')" :aria-label="t('textInput')" />
            <div class="row items-center send-options">
              <div><q-checkbox v-model="config.hexSend" dense :label="t('hexSend')" /></div>
              <div><q-select v-model="config.lineEnding" outlined dense emit-value map-options :options="endings"
                :label="t('lineEnding')" :disable="config.hexSend" style="min-width: 95px" /></div>
              <div><q-checkbox v-model="autoSend" dense :label="t('autoSend')" :disable="!isConnected" /></div>
              <div><q-input v-model.number="config.sendInterval" outlined dense type="number" min="20"
                suffix="ms" :aria-label="t('autoSend')" :disable="!autoSend" style="max-width: 100px" /></div>
            </div>
            <div class="row q-gutter-sm">
              <q-btn unelevated no-caps color="primary" icon="o_send" :label="t('send')" :disable="!isConnected || !input" :loading="sending" @click="send" />
              <q-btn outline no-caps :label="t('clear')" @click="input = ''" />
              <q-btn outline no-caps icon="o_history" :label="t('history')" @click="showHistory = true" />
            </div>
          </q-card-section>
        </q-card>
      </div>

      <q-card flat bordered class="panel panel-section">
        <q-card-section class="panel-body row items-center justify-between q-gutter-y-sm">
          <h2 class="panel-heading q-ma-none">{{ t('receive') }}</h2>
          <div class="row items-center q-gutter-sm">
            <q-select v-model="config.display" outlined dense emit-value map-options :options="formatOptions" :aria-label="t('receive')" style="min-width: 125px" />
            <q-checkbox v-model="config.autoScroll" dense :label="t('autoScroll')" />
            <q-btn flat round dense icon="o_delete" :aria-label="t('clear')" @click="frames = []" />
          </div>
        </q-card-section>
        <q-separator inset />
        <q-card-section class="panel-body panel-section col">
          <div ref="outputBox" class="message-box col mono" role="log" :aria-label="t('receive')">
            <pre class="log-content">{{ receiveText }}</pre>
          </div>
          <div class="row q-gutter-md app-muted q-mt-sm">
            <span>{{ t('sentBytes') }}：{{ sent }} {{ t('bytes') }}</span>
            <span>{{ t('receivedBytes') }}：{{ received }} {{ t('bytes') }}</span>
            <span>{{ t('connectionTime') }}：{{ duration }}</span>
            <span>{{ t('dataRate') }}：{{ rate }} B/s</span>
          </div>
        </q-card-section>
      </q-card>
    </div>

    <q-dialog v-model="showHistory">
      <q-card class="panel" style="width: 480px; max-width: 90vw">
        <q-card-section class="row justify-between items-center">
          <div class="panel-heading">{{ t('history') }}</div><q-btn flat round dense icon="o_close" :aria-label="t('close')" v-close-popup />
        </q-card-section>
        <q-separator />
        <q-list separator style="max-height: 55vh; overflow: auto">
          <q-item v-if="!history.length"><q-item-section class="app-muted">{{ t('noHistory') }}</q-item-section></q-item>
          <q-item v-for="(item, index) in history" :key="index" clickable v-close-popup @click="input = item.value; config.hexSend = item.hex">
            <q-item-section><q-item-label lines="2" class="mono">{{ item.value }}</q-item-label>
              <q-item-label caption>{{ new Date(item.time).toLocaleTimeString() }} · {{ item.hex ? 'HEX' : t('text') }}</q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<style scoped>
.transport-grid { grid-template-columns: minmax(380px, 2fr) minmax(0, 3fr); }
.transport-stack { grid-template-rows: minmax(max-content, 1fr) minmax(310px, 1fr); }
.serial-fields { display: grid; grid-template-columns: minmax(78px, 1.65fr) repeat(4, minmax(55px, 1fr)); margin-left: 0; gap: 7px; }
.serial-fields > * { padding-left: 0; }
.message-box { contain: size; min-height: 210px; }
.send-options { gap: 8px; }
@media (max-width: 1050px) {
  .transport-grid { grid-template-columns: minmax(330px, 1.1fr) minmax(0, 1.2fr); }
  .serial-fields { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 760px) { .transport-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
