<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import type { InputInstance } from "element-plus";
import { Clock, Connection, Delete, Position, Refresh } from "@element-plus/icons-vue";
import { storeToRefs } from "pinia";
import { useI18n } from "vue-i18n";
import { newSession, transport, type TransportConfig, type TransportEvent } from "../services/devices";
import { desktop, errorMessage } from "../services/desktop";
import {
  useSerialTcpConfigStore,
  type SerialDataBits,
  type SerialParity,
  type SerialStopBits,
} from "../stores/serialTcpConfig";
import { createLogger } from "../utils/logger";

type SelectOption<T = string | number | boolean> = {
  label: string;
  value: T;
  disabled?: boolean;
};

defineOptions({ name: "serial-tcp-demo" });

const log = createLogger("serial-tcp-demo");
const { t } = useI18n();

type Mode = "serial" | "tcp";
type DisplayFormat = "text" | "hex" | "both";
type LineEnding = "none" | "cr" | "lf" | "crlf";
type SendHistoryItem = { value: string; hex: boolean };

const modeOptions = computed<SelectOption<Mode>[]>(() => [
  { label: t("demos.serialTcp.protocol.serial"), value: "serial" },
  { label: t("demos.serialTcp.protocol.tcp"), value: "tcp" },
]);

const baudOptions = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];
const dataBitsOptions: SelectOption<SerialDataBits>[] = [
  { label: "7", value: 7 },
  { label: "8", value: 8 },
];
const parityOptions = computed<SelectOption<SerialParity>[]>(() => [
  { label: t("demos.serialTcp.connection.parityOptions.none"), value: "none" },
  { label: t("demos.serialTcp.connection.parityOptions.even"), value: "even" },
  { label: t("demos.serialTcp.connection.parityOptions.odd"), value: "odd" },
]);
const stopBitsOptions: SelectOption<SerialStopBits>[] = [
  { label: "1", value: 1 },
  { label: "2", value: 2 },
];
const flowControlOptions = computed<SelectOption<"none" | "hardware">[]>(() => [
  { label: t("demos.serialTcp.connection.flowControlOptions.none"), value: "none" },
  { label: t("demos.serialTcp.connection.flowControlOptions.hardware"), value: "hardware" },
]);
const displayFormatOptions = computed<SelectOption<DisplayFormat>[]>(() => [
  { label: t("demos.serialTcp.receive.displayFormatOptions.text"), value: "text" },
  { label: t("demos.serialTcp.receive.displayFormatOptions.hex"), value: "hex" },
  { label: t("demos.serialTcp.receive.displayFormatOptions.both"), value: "both" },
]);
const lineEndingOptions = computed<SelectOption<LineEnding>[]>(() => [
  { label: t("demos.serialTcp.send.lineEndingNone"), value: "none" },
  { label: "CR (\\r)", value: "cr" },
  { label: "LF (\\n)", value: "lf" },
  { label: "CR+LF (\\r\\n)", value: "crlf" },
]);

const {
  mode,
  portPath,
  baudRate,
  dataBits,
  parity,
  stopBits,
  flowControl,
  host,
  tcpPort,
  hexSend,
  lineEnding,
  sendInterval,
  displayFormat,
  autoScroll,
} = storeToRefs(useSerialTcpConfigStore());

const logText = ref("");
const logRef = ref<InputInstance>();

const serialConnected = ref(false);
const tcpConnected = ref(false);

const comList = ref<SelectOption<string>[]>([]);
const portOptions = computed<SelectOption<string>[]>(() => [
  { value: "", label: t("demos.serialTcp.connection.selectPortOption") },
  ...comList.value,
]);

const sendInput = ref("");
const autoSend = ref(false);
const historyVisible = ref(false);
const sendHistory = ref<SendHistoryItem[]>([]);

const bytesSent = ref(0);
const bytesReceived = ref(0);
const elapsedSeconds = ref(0);

const isSerial = computed(() => mode.value === "serial");
const modeLabel = computed(() =>
  isSerial.value ? t("demos.serialTcp.protocol.serial") : t("demos.serialTcp.protocol.tcp"),
);
const protocolLabel = (target: Mode) =>
  target === "serial" ? t("demos.serialTcp.protocol.serial") : t("demos.serialTcp.protocol.tcp");
const isConnected = computed(() => (isSerial.value ? serialConnected.value : tcpConnected.value));
const durationText = computed(() => {
  const total = elapsedSeconds.value;
  const h = String(Math.floor(total / 3600)).padStart(2, "0");
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
});
const dataRate = computed(() => Math.round(bytesReceived.value / Math.max(elapsedSeconds.value, 1)));
const sendPlaceholder = computed(() =>
  hexSend.value ? t("demos.serialTcp.send.placeholderHex") : t("demos.serialTcp.send.placeholderText"),
);

const normalizeHex = (input: string) => input.replace(/\s+/g, "").toUpperCase();
const isValidHex = (hex: string) => hex.length % 2 === 0 && /^[0-9A-F]+$/.test(hex);
const formatHex = (hex: string) => normalizeHex(hex).match(/.{1,2}/g)?.join(" ") ?? "";
const bytesToHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
const hexToBytes = (hex: string) => {
  const normalized = normalizeHex(hex);
  const bytes = new Uint8Array(normalized.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
};
const decodeText = (hex: string) => new TextDecoder().decode(hexToBytes(hex));
const escapeText = (text: string) => text.replace(/\r/g, "\\r").replace(/\n/g, "\\n");

const formatPayload = (hex: string) => {
  if (displayFormat.value === "hex") return formatHex(hex);
  const text = escapeText(decodeText(hex));
  if (displayFormat.value === "text") return text;
  return `${text} | HEX: ${formatHex(hex)}`;
};

const formatTimestamp = (date = new Date()) => {
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
};
const appendLog = (message: string) => {
  logText.value += `[${formatTimestamp()}] ${message}\n`;
};

watch(logText, async () => {
  if (!autoScroll.value) return;
  await nextTick();
  const textarea = logRef.value?.textarea;
  if (textarea) textarea.scrollTop = textarea.scrollHeight;
});

let statsTimer: ReturnType<typeof setInterval> | null = null;
let statsOwner: Mode | null = null;
let connectedAt = 0;

const stopStats = (owner?: Mode) => {
  if (owner && statsOwner && statsOwner !== owner) return;
  if (statsTimer) {
    clearInterval(statsTimer);
    statsTimer = null;
  }
  if (statsOwner) {
    elapsedSeconds.value = Math.floor((Date.now() - connectedAt) / 1000);
    statsOwner = null;
  }
};

const startStats = (owner: Mode) => {
  stopStats();
  bytesSent.value = 0;
  bytesReceived.value = 0;
  elapsedSeconds.value = 0;
  statsOwner = owner;
  connectedAt = Date.now();
  statsTimer = setInterval(() => {
    elapsedSeconds.value = Math.floor((Date.now() - connectedAt) / 1000);
  }, 1000);
};

const refreshPorts = async () => {
  if (!desktop) {
    comList.value = [];
    return;
  }
  comList.value = [];
  try {
    const list = await transport.ports();
    comList.value = list.map((path) => ({ value: path, label: path }));
    appendLog(t("demos.serialTcp.log.refreshSuccess"));
    log.info("Serial ports refreshed", { count: list.length });
  } catch (error) {
    appendLog(t("demos.serialTcp.log.refreshFailed", { error: errorMessage(error) }));
    log.warn("Failed to refresh serial ports", error);
  }
};

let session: string | null = null;
let activeMode: Mode | null = null;
let disposeListener: (() => void) | undefined;
let alive = true;

const openConnection = async (targetMode: Mode, config: TransportConfig) => {
  if (!desktop) {
    appendLog(t("common.nativeRequired"));
    return;
  }
  if (session) return;
  const id = newSession();
  session = id;
  activeMode = targetMode;
  try {
    await transport.connect(id, config);
    if (!alive || session !== id) {
      await transport.disconnect(id).catch(() => undefined);
      return;
    }
    if (targetMode === "serial") serialConnected.value = true;
    else tcpConnected.value = true;
    startStats(targetMode);
    appendLog(t("demos.serialTcp.log.connected", { source: protocolLabel(targetMode) }));
    log.info("Transport connected", { mode: targetMode, session: id });
  } catch (error) {
    if (session === id) {
      session = null;
      activeMode = null;
    }
    const message = errorMessage(error);
    appendLog(t("demos.serialTcp.log.error", { source: protocolLabel(targetMode), error: message }));
    log.error("Transport connect failed", { mode: targetMode, error: message });
  }
};

const connectSerial = () => {
  if (!portPath.value) {
    appendLog(t("demos.serialTcp.log.selectPort"));
    return;
  }
  void openConnection("serial", {
    kind: "serial",
    path: portPath.value,
    baudRate: Number(baudRate.value),
    dataBits: dataBits.value,
    parity: parity.value,
    stopBits: stopBits.value,
    flowControl: flowControl.value,
  });
};

const connectTcp = () => {
  const targetHost = host.value.trim();
  if (!targetHost || !Number.isInteger(tcpPort.value) || tcpPort.value < 1 || tcpPort.value > 65535) {
    appendLog(t("demos.serialTcp.log.tcpAddressRequired"));
    return;
  }
  void openConnection("tcp", { kind: "tcp", host: targetHost, port: tcpPort.value });
};

const connect = () => {
  if (isSerial.value) connectSerial();
  else connectTcp();
};

const disconnect = async () => {
  const id = session;
  if (!id) return;
  try {
    await transport.disconnect(id);
    log.info("Transport disconnect requested", { session: id });
  } catch (error) {
    const message = errorMessage(error);
    appendLog(
      t("demos.serialTcp.log.error", {
        source: protocolLabel(activeMode ?? mode.value),
        error: message,
      }),
    );
    log.warn("Transport disconnect failed", { error: message });
  }
};

const buildPayload = () => {
  const raw = sendInput.value.trim();
  if (!raw) return null;

  if (hexSend.value) {
    const hex = normalizeHex(raw);
    if (!isValidHex(hex)) {
      appendLog(t("demos.serialTcp.log.invalidHex"));
      return null;
    }
    return { bytes: hexToBytes(hex), hex, input: raw };
  }

  const endings: Record<LineEnding, string> = {
    none: "",
    cr: "\r",
    lf: "\n",
    crlf: "\r\n",
  };
  const bytes = new TextEncoder().encode(`${raw}${endings[lineEnding.value]}`);
  return { bytes, hex: bytesToHex(bytes), input: raw };
};

const addHistory = (item: SendHistoryItem) => {
  sendHistory.value = [
    item,
    ...sendHistory.value.filter((entry) => !(entry.value === item.value && entry.hex === item.hex)),
  ].slice(0, 20);
};

const sendData = async () => {
  const payload = buildPayload();
  if (!payload) return;

  if (!isConnected.value || !session) {
    appendLog(t("demos.serialTcp.log.notConnected", { mode: modeLabel.value }));
    return;
  }

  const id = session;
  try {
    await transport.send(id, Array.from(payload.bytes));
    if (session !== id) return;
    bytesSent.value += payload.bytes.length;
    appendLog(
      t("demos.serialTcp.log.tx", {
        mode: modeLabel.value,
        data: formatPayload(payload.hex),
      }),
    );
    addHistory({ value: payload.input, hex: hexSend.value });
  } catch (error) {
    const message = errorMessage(error);
    appendLog(t("demos.serialTcp.log.error", { source: modeLabel.value, error: message }));
    log.warn("Transport send failed", { mode: mode.value, error: message });
  }
};

const clearSendInput = () => {
  sendInput.value = "";
};

const useHistory = (item: SendHistoryItem) => {
  sendInput.value = item.value;
  hexSend.value = item.hex;
  historyVisible.value = false;
};

const clearHistory = () => {
  sendHistory.value = [];
};

let autoSendTimer: ReturnType<typeof setInterval> | null = null;

const stopAutoSend = () => {
  if (autoSendTimer) {
    clearInterval(autoSendTimer);
    autoSendTimer = null;
  }
};

const startAutoSend = () => {
  stopAutoSend();
  const interval = Math.max(100, Number(sendInterval.value) || 1000);
  autoSendTimer = setInterval(() => {
    if (isConnected.value && sendInput.value.trim()) {
      void sendData();
    }
  }, interval);
};

watch(autoSend, (enabled) => {
  if (enabled) startAutoSend();
  else stopAutoSend();
});

watch(sendInterval, () => {
  if (autoSend.value) startAutoSend();
});

const handleRx = (source: string, data: string) => {
  const hex = normalizeHex(String(data));
  if (!hex) return;
  bytesReceived.value += Math.floor(hex.length / 2);
  appendLog(t("demos.serialTcp.log.rx", { source, data: formatPayload(hex) }));
};

const handleEvent = (event: TransportEvent) => {
  if (!session || event.session !== session) return;
  if (event.type === "data") {
    if (activeMode) handleRx(protocolLabel(activeMode), bytesToHex(Uint8Array.from(event.data)));
    return;
  }
  const closedMode = activeMode;
  if (closedMode) {
    if (closedMode === "serial") serialConnected.value = false;
    else tcpConnected.value = false;
    stopStats(closedMode);
    const source = protocolLabel(closedMode);
    if (event.error) appendLog(t("demos.serialTcp.log.error", { source, error: event.error }));
    appendLog(t("demos.serialTcp.log.disconnected", { source }));
    log.info("Transport closed", { mode: closedMode, error: event.error });
  }
  session = null;
  activeMode = null;
};

const clearLog = () => {
  logText.value = "";
};

// 切换模式时关闭旧连接。
watch(mode, (next, prev) => {
  if (session && activeMode === prev) void disconnect();
  log.info("Protocol switched", { from: prev, to: next });
});

onMounted(async () => {
  if (!desktop) return;
  try {
    const unlisten = await transport.listen(handleEvent);
    if (!alive) {
      unlisten();
      return;
    }
    disposeListener = unlisten;
  } catch (error) {
    appendLog(errorMessage(error));
    log.error("Failed to listen for transport events", error);
  }
  if (isSerial.value) await refreshPorts();
});

onUnmounted(() => {
  alive = false;
  stopAutoSend();
  stopStats();
  disposeListener?.();
  disposeListener = undefined;
  if (session) void transport.disconnect(session).catch(() => undefined);
  session = null;
  activeMode = null;
});
</script>

<template>
  <div class="workspace-page">
    <div class="io-layout">
      <div class="io-side">
        <section class="workspace-section">
          <div class="panel-title-row">
            <div class="panel-title">{{ t('demos.serialTcp.connection.title') }}</div>
            <el-tag :type="isConnected ? 'success' : 'info'" effect="plain">
              {{ isConnected ? t('demos.serialTcp.connection.connected') : t('demos.serialTcp.connection.disconnected') }}
            </el-tag>
          </div>
          <el-divider />
          <el-form label-position="top" class="connection-form">
            <el-form-item :label="t('demos.serialTcp.connection.protocol')" class="protocol-field">
              <el-segmented v-model="mode" :options="modeOptions" :aria-label="t('demos.serialTcp.connection.ariaLabel')" />
            </el-form-item>
            <template v-if="isSerial">
              <el-form-item :label="t('demos.serialTcp.connection.serialPort')" class="endpoint-field">
                <el-select v-model="portPath" :placeholder="t('demos.serialTcp.connection.selectPort')">
                  <el-option v-for="option in portOptions" :key="option.value" :label="option.label" :value="option.value" />
                </el-select>
              </el-form-item>
              <el-form-item :label="t('demos.serialTcp.connection.baudRate')" class="field-rate">
                <el-select v-model="baudRate" filterable allow-create default-first-option>
                  <el-option v-for="rate in baudOptions" :key="rate" :label="String(rate)" :value="rate" />
                </el-select>
              </el-form-item>
              <el-form-item :label="t('demos.serialTcp.connection.dataBits')">
                <el-select v-model="dataBits">
                  <el-option v-for="option in dataBitsOptions" :key="option.value" :label="option.label" :value="option.value" />
                </el-select>
              </el-form-item>
              <el-form-item :label="t('demos.serialTcp.connection.parity')">
                <el-select v-model="parity">
                  <el-option v-for="option in parityOptions" :key="option.value" :label="option.label" :value="option.value" />
                </el-select>
              </el-form-item>
              <el-form-item :label="t('demos.serialTcp.connection.stopBits')">
                <el-select v-model="stopBits">
                  <el-option v-for="option in stopBitsOptions" :key="option.value" :label="option.label" :value="option.value" />
                </el-select>
              </el-form-item>
              <el-form-item :label="t('demos.serialTcp.connection.flowControl')">
                <el-select v-model="flowControl">
                  <el-option v-for="option in flowControlOptions" :key="option.value" :label="option.label" :value="option.value" />
                </el-select>
              </el-form-item>
            </template>
            <template v-else>
              <el-form-item :label="t('demos.serialTcp.connection.tcpHost')" class="endpoint-field">
                <el-input v-model="host" placeholder="192.168.1.100" @keyup.enter="connect" />
              </el-form-item>
              <el-form-item :label="t('demos.serialTcp.connection.port')" class="field-port">
                <el-input-number v-model="tcpPort" :min="1" :max="65535" controls-position="right" />
              </el-form-item>
            </template>
            <div class="action-buttons connection-actions">
              <el-button type="primary" :icon="Connection" :disabled="isConnected" @click="connect">{{ t('demos.serialTcp.connection.connect') }}</el-button>
              <el-button :disabled="!isConnected" @click="disconnect">{{ t('demos.serialTcp.connection.disconnect') }}</el-button>
              <el-tooltip v-if="isSerial" :content="t('demos.serialTcp.connection.refreshPorts')">
                <el-button :icon="Refresh" :aria-label="t('demos.serialTcp.connection.refreshPorts')" @click="refreshPorts" />
              </el-tooltip>
            </div>
          </el-form>
        </section>

        <section class="workspace-section">
          <div class="panel-title-row">
            <div class="panel-title">{{ t('demos.serialTcp.send.title') }}</div>
          </div>
          <el-divider />
          <div class="send-box">
            <el-input
              v-model="sendInput"
              type="textarea"
              :rows="4"
              class="send-input"
              :placeholder="sendPlaceholder"
              :aria-label="t('demos.serialTcp.send.contentLabel')"
            />
            <div class="send-options">
              <el-checkbox v-model="hexSend">{{ t('demos.serialTcp.send.hexSend') }}</el-checkbox>
              <div class="inline-field">
                <span class="inline-label">{{ t('demos.serialTcp.send.lineEnding') }}</span>
                <el-select v-model="lineEnding" :disabled="hexSend" class="line-ending-select">
                  <el-option v-for="option in lineEndingOptions" :key="option.value" :label="option.label" :value="option.value" />
                </el-select>
              </div>
              <el-checkbox v-model="autoSend">{{ t('demos.serialTcp.send.autoSend') }}</el-checkbox>
              <el-input-number
                v-model="sendInterval"
                :min="100"
                :max="60000"
                :step="100"
                :disabled="!autoSend"
                controls-position="right"
                class="interval-input"
              />
              <span class="inline-label">ms</span>
              <div class="action-buttons send-actions">
                <el-button type="primary" :icon="Position" @click="sendData">{{ t('demos.serialTcp.send.send') }}</el-button>
                <el-button @click="clearSendInput">{{ t('demos.serialTcp.send.clear') }}</el-button>
                <el-button :icon="Clock" @click="historyVisible = true">{{ t('demos.serialTcp.send.history') }}</el-button>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section class="workspace-section receive-panel">
        <div class="panel-title-row">
          <div class="panel-title">{{ t('demos.serialTcp.receive.title') }}</div>
          <div class="log-toolbar">
            <el-select v-model="displayFormat" class="display-format-select" :aria-label="t('demos.serialTcp.receive.displayFormat')">
              <el-option v-for="option in displayFormatOptions" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
            <el-checkbox v-model="autoScroll">{{ t('demos.serialTcp.receive.autoScroll') }}</el-checkbox>
            <el-tooltip :content="t('demos.serialTcp.receive.clearLog')">
              <el-button text :icon="Delete" :aria-label="t('demos.serialTcp.receive.clearLog')" @click="clearLog" />
            </el-tooltip>
          </div>
        </div>
        <el-divider />
        <div class="panel-stack receive-stack">
          <el-input
            ref="logRef"
            v-model="logText"
            readonly
            type="textarea"
            class="log-textarea"
            :rows="14"
            :aria-label="t('demos.serialTcp.receive.logLabel')"
            :placeholder="t('demos.serialTcp.receive.logLabel')"
          />

          <div class="stats-row">
            <i18n-t keypath="demos.serialTcp.stats.sent" tag="span" class="stat-item" scope="global">
              <template #bytes><strong>{{ bytesSent }}</strong></template>
            </i18n-t>
            <i18n-t keypath="demos.serialTcp.stats.received" tag="span" class="stat-item" scope="global">
              <template #bytes><strong>{{ bytesReceived }}</strong></template>
            </i18n-t>
            <i18n-t keypath="demos.serialTcp.stats.duration" tag="span" class="stat-item" scope="global">
              <template #duration><strong>{{ durationText }}</strong></template>
            </i18n-t>
            <i18n-t keypath="demos.serialTcp.stats.rate" tag="span" class="stat-item" scope="global">
              <template #rate><strong>{{ dataRate }}</strong></template>
            </i18n-t>
          </div>
        </div>
      </section>
    </div>

    <el-dialog v-model="historyVisible" :title="t('demos.serialTcp.send.history')" width="520px">
      <div v-if="sendHistory.length === 0" class="history-empty">{{ t('demos.serialTcp.history.empty') }}</div>
      <div v-else class="history-list">
        <button
          v-for="(item, index) in sendHistory"
          :key="`${item.hex}-${index}-${item.value}`"
          type="button"
          class="history-item"
          @click="useHistory(item)"
        >
          <el-tag size="small" :type="item.hex ? 'warning' : 'info'" effect="plain">
            {{ item.hex ? 'HEX' : t('demos.serialTcp.common.text') }}
          </el-tag>
          <span class="history-value">{{ item.value }}</span>
        </button>
      </div>
      <template #footer>
        <el-button :disabled="sendHistory.length === 0" @click="clearHistory">{{ t('demos.serialTcp.history.clear') }}</el-button>
        <el-button @click="historyVisible = false">{{ t('demos.serialTcp.history.close') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.io-layout {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(0, 4fr) minmax(0, 6fr);
  gap: 16px;
  min-height: 0;
}

.io-side {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  min-height: 0;
}

.io-side > .workspace-section {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
}

.connection-form {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));
  gap: 12px;
}

.connection-form .protocol-field,
.connection-form .endpoint-field,
.connection-actions {
  grid-column: 1 / -1;
}

.connection-form .field-rate,
.connection-form .field-port {
  grid-column: span 2;
}

.connection-actions {
  min-height: 32px;
}

.receive-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.receive-stack {
  flex: 1;
  min-height: 0;
}

.log-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.display-format-select {
  width: 140px;
}

.send-box {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.send-input {
  display: flex;
  flex: 1;
  min-height: 96px;
}

.send-input :deep(textarea) {
  height: 100%;
  resize: none;
}

.send-options {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
}

.inline-field {
  display: flex;
  align-items: center;
  gap: 8px;
}

.inline-label {
  color: var(--app-text-secondary);
  font-size: calc(13px * var(--app-font-scale));
  white-space: nowrap;
}

.line-ending-select {
  width: 130px;
}

.interval-input {
  width: 120px;
}

.stats-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 24px;
  color: var(--app-text-secondary);
  font-size: calc(13px * var(--app-font-scale));
}

.stat-item strong {
  color: var(--app-text-primary, inherit);
  font-weight: 600;
}

.history-empty {
  color: var(--app-text-secondary);
  font-size: calc(13px * var(--app-font-scale));
  text-align: center;
  padding: 24px 0;
}

.history-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 320px;
  overflow-y: auto;
}

.history-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.history-item:hover {
  border-color: var(--el-color-primary);
}

.history-value {
  min-width: 0;
  overflow-wrap: anywhere;
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
  font-size: calc(13px * var(--app-font-scale));
}

@media (max-width: 900px) {
  .io-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .io-side > .workspace-section,
  .send-box,
  .send-input {
    flex: none;
  }

  .io-side > .workspace-section {
    overflow: visible;
  }
}
</style>
