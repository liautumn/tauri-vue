<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { storeToRefs } from "pinia";
import { useI18n } from "vue-i18n";
import { Connection, Delete, Position } from "@element-plus/icons-vue";
import { broker, newSession, type BrokerAction, type BrokerEvent } from "../services/devices";
import { desktop, errorMessage } from "../services/desktop";
import { useMqttConfigStore, type MqttQoS } from "../stores/mqttConfig";
import { createLogger } from "../utils/logger";

type SelectOption<T = string | number | boolean> = {
  label: string;
  value: T;
  disabled?: boolean;
};

defineOptions({ name: "mqtt-demo" });

const log = createLogger("mqtt-demo");
const { t } = useI18n();

type ConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting" | "offline";

type ChatMessage = {
  id: number;
  direction: "send" | "receive";
  timestamp: string;
  topic: string;
  payload: string;
  qos: number;
  retain: boolean;
};

const qosOptions: SelectOption<MqttQoS>[] = [
  { label: "QoS 0", value: 0 },
  { label: "QoS 1", value: 1 },
  { label: "QoS 2", value: 2 },
];

const {
  brokerUrl,
  clientId,
  username,
  cleanSession,
  reconnectPeriod,
  subscribeTopic,
  subscribeQos,
  publishTopic,
  publishQos,
  retain,
} = storeToRefs(useMqttConfigStore());

// 密码只保存在当前页面内存中，不写入本地持久化
const password = ref("");
const publishPayload = ref("Hello from tauri-vue");

const connectionState = ref<ConnectionState>("disconnected");
const logText = ref("");
const chatMessages = ref<ChatMessage[]>([]);
const chatBox = ref<HTMLElement | null>(null);
const decoder = new TextDecoder();
let chatId = 0;

const isConnected = computed(() => connectionState.value === "connected");

const statusLabel = computed(() => {
  if (connectionState.value === "connecting") return t("demos.mqtt.status.connecting");
  if (connectionState.value === "connected") return t("demos.mqtt.status.connected");
  if (connectionState.value === "reconnecting") return t("demos.mqtt.status.reconnecting");
  if (connectionState.value === "offline") return t("demos.mqtt.status.offline");
  return t("demos.mqtt.status.disconnected");
});

const statusColor = computed(() => {
  if (connectionState.value === "connected") return "success";
  if (connectionState.value === "connecting") return "primary";
  if (connectionState.value === "reconnecting") return "warning";
  if (connectionState.value === "offline") return "warning";
  return "danger";
});

const appendChat = (message: Omit<ChatMessage, "id">) => {
  chatMessages.value.push({ id: ++chatId, ...message });
  if (chatMessages.value.length > 20) chatMessages.value.splice(0, chatMessages.value.length - 20);
  void nextTick(() => {
    chatBox.value?.scrollTo({ top: chatBox.value.scrollHeight });
  });
};

const formatTime = (iso: string) => {
  const date = new Date(iso);
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
};

const appendLog = (message: string) => {
  const timestamp = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  logText.value += `[${timestamp}] ${message}\n`;
};

let session: string | null = null;
let disposeListener: (() => void) | undefined;
let alive = true;
let pendingSubscribe: string | null = null;
let pendingUnsubscribe: string | null = null;

const connect = async () => {
  if (!desktop) {
    appendLog(t("common.nativeRequired"));
    return;
  }
  if (session) return;
  const url = brokerUrl.value.trim();
  if (!url) {
    appendLog(t("demos.mqtt.log.brokerUrlRequired"));
    return;
  }

  const id = newSession();
  session = id;
  connectionState.value = "connecting";
  appendLog(t("demos.mqtt.log.connecting", { url }));
  log.info("MQTT connect requested", { url, clientId: clientId.value.trim() });

  try {
    await broker.connect(id, {
      url,
      clientId: clientId.value.trim(),
      username: username.value.trim(),
      password: password.value,
      reconnectPeriod: Math.max(0, Math.trunc(reconnectPeriod.value || 0)),
      cleanSession: cleanSession.value,
    });
    if (!alive) await broker.disconnect(id).catch(() => undefined);
  } catch (error) {
    if (session === id) {
      session = null;
      connectionState.value = "disconnected";
    }
    const message = errorMessage(error);
    appendLog(t("demos.mqtt.log.connectRequestFailed", { error: message }));
    log.error("MQTT connect request failed", { error: message });
  }
};

const disconnect = async () => {
  const id = session;
  if (!id) return;
  try {
    await broker.disconnect(id);
    appendLog(t("demos.mqtt.log.disconnectRequested"));
    log.info("MQTT disconnect requested", { session: id });
  } catch (error) {
    const message = errorMessage(error);
    appendLog(t("demos.mqtt.log.disconnectFailed", { error: message }));
    log.warn("MQTT disconnect failed", { error: message });
  }
};

const subscribe = async () => {
  const id = session;
  const topic = subscribeTopic.value.trim();
  if (!topic) {
    appendLog(t("demos.mqtt.log.subscribeTopicRequired"));
    return;
  }
  if (!id || !isConnected.value) return;

  pendingSubscribe = `${topic} (QoS ${subscribeQos.value})`;
  const request: BrokerAction = { type: "subscribe", topic, qos: subscribeQos.value };
  try {
    await broker.action(id, request);
    log.info("MQTT subscribe queued", { topic, qos: subscribeQos.value });
  } catch (error) {
    pendingSubscribe = null;
    const message = errorMessage(error);
    appendLog(t("demos.mqtt.log.subscribeFailed", { error: message }));
    log.warn("MQTT subscribe failed", { error: message });
  }
};

const unsubscribe = async () => {
  const id = session;
  const topic = subscribeTopic.value.trim();
  if (!topic) {
    appendLog(t("demos.mqtt.log.unsubscribeTopicRequired"));
    return;
  }
  if (!id || !isConnected.value) return;

  pendingUnsubscribe = topic;
  const request: BrokerAction = { type: "unsubscribe", topic };
  try {
    await broker.action(id, request);
    log.info("MQTT unsubscribe queued", { topic });
  } catch (error) {
    pendingUnsubscribe = null;
    const message = errorMessage(error);
    appendLog(t("demos.mqtt.log.unsubscribeFailed", { error: message }));
    log.warn("MQTT unsubscribe failed", { error: message });
  }
};

const publish = async () => {
  const id = session;
  const topic = publishTopic.value.trim();
  if (!topic) {
    appendLog(t("demos.mqtt.log.publishTopicRequired"));
    return;
  }
  if (!id || !isConnected.value) return;

  const payload = publishPayload.value;
  const request: BrokerAction = {
    type: "publish",
    topic,
    payload,
    qos: publishQos.value,
    retain: retain.value,
  };
  try {
    await broker.action(id, request);
    appendChat({
      direction: "send",
      timestamp: new Date().toISOString(),
      topic,
      payload,
      qos: publishQos.value,
      retain: retain.value,
    });
    appendLog(t("demos.mqtt.log.publishSuccess", { topic, payload: payload || "(empty)" }));
    log.info("MQTT message published", { topic, qos: publishQos.value, retain: retain.value });
  } catch (error) {
    const message = errorMessage(error);
    appendLog(t("demos.mqtt.log.publishFailed", { error: message }));
    log.warn("MQTT publish failed", { error: message });
  }
};

const clearLog = () => {
  logText.value = "";
};

const clearMessages = () => {
  chatMessages.value = [];
};

const handleEvent = (id: string, event: BrokerEvent) => {
  if (!session || id !== session) return;
  switch (event.type) {
    case "connecting":
      connectionState.value = "connecting";
      break;
    case "connected":
      connectionState.value = "connected";
      appendLog(t("demos.mqtt.log.connected"));
      log.info("MQTT connected");
      break;
    case "reconnecting":
      connectionState.value = "reconnecting";
      appendLog(`${t("demos.mqtt.log.reconnecting")}${event.error ? ` (${event.error})` : ""}`);
      log.warn("MQTT reconnecting", { error: event.error });
      break;
    case "closed":
      session = null;
      connectionState.value = "disconnected";
      pendingSubscribe = null;
      pendingUnsubscribe = null;
      appendLog(`${t("demos.mqtt.log.closed")}${event.error ? ` (${event.error})` : ""}`);
      log.info("MQTT closed", { error: event.error });
      break;
    case "subscribed":
      if (event.accepted) {
        appendLog(
          t("demos.mqtt.log.subscribeSuccess", {
            summary: pendingSubscribe ?? `${subscribeTopic.value.trim()} (QoS ${subscribeQos.value})`,
          }),
        );
        log.info("MQTT subscribed", { summary: pendingSubscribe });
      } else {
        appendLog(t("demos.mqtt.log.subscribeFailed", { error: t("demos.mqtt.log.subscribeRejected") }));
        log.warn("MQTT subscription rejected");
      }
      pendingSubscribe = null;
      break;
    case "unsubscribed":
      appendLog(
        t("demos.mqtt.log.unsubscribeSuccess", {
          topic: pendingUnsubscribe ?? subscribeTopic.value.trim(),
        }),
      );
      log.info("MQTT unsubscribed", { topic: pendingUnsubscribe });
      pendingUnsubscribe = null;
      break;
    case "message": {
      const text = decoder.decode(Uint8Array.from(event.data));
      appendChat({
        direction: "receive",
        timestamp: new Date().toISOString(),
        topic: event.topic,
        payload: text,
        qos: event.qos,
        retain: event.retain,
      });
      appendLog(t("demos.mqtt.log.messageReceived", { topic: event.topic, payload: text || "(empty)" }));
      log.debug("MQTT message received", { topic: event.topic, bytes: event.data.length, qos: event.qos });
      break;
    }
  }
};

onMounted(async () => {
  appendLog(t("demos.mqtt.log.ready"));
  if (!desktop) return;
  try {
    const unlisten = await broker.listen(handleEvent);
    if (alive) disposeListener = unlisten;
    else unlisten();
  } catch (error) {
    appendLog(errorMessage(error));
    log.error("Failed to listen for MQTT events", error);
  }
});

onUnmounted(() => {
  alive = false;
  disposeListener?.();
  disposeListener = undefined;
  const id = session;
  session = null;
  if (id) void broker.disconnect(id).catch(() => undefined);
});
</script>

<template>
  <div class="workspace-page">
    <div class="mqtt-layout">
      <div class="mqtt-side">
        <section class="workspace-section">
          <div class="panel-title-row">
            <div class="panel-title">{{ t('demos.mqtt.connection.title') }}</div>
            <el-tag :type="statusColor" effect="plain">{{ statusLabel }}</el-tag>
          </div>
          <el-divider />
          <el-form label-position="top" class="panel-stack">
            <el-form-item label="Broker URL">
              <el-input v-model="brokerUrl" placeholder="mqtt://127.0.0.1:1883" />
            </el-form-item>
            <div class="field-grid">
              <el-form-item label="Client ID"><el-input v-model="clientId" :placeholder="t('demos.mqtt.connection.clientIdPlaceholder')" /></el-form-item>
              <el-form-item :label="t('demos.mqtt.connection.reconnectPeriod')"><el-input-number v-model="reconnectPeriod" :min="0" :step="500" controls-position="right" /></el-form-item>
            </div>
            <div class="field-grid">
              <el-form-item :label="t('demos.mqtt.connection.username')"><el-input v-model="username" :placeholder="t('demos.mqtt.connection.optional')" /></el-form-item>
              <el-form-item :label="t('demos.mqtt.connection.password')"><el-input v-model="password" type="password" show-password :placeholder="t('demos.mqtt.connection.optional')" /></el-form-item>
            </div>
            <div class="actions-row">
              <el-checkbox v-model="cleanSession">Clean Session</el-checkbox>
              <div class="action-buttons">
                <el-button type="primary" :icon="Connection" :disabled="isConnected" @click="connect">{{ t('demos.mqtt.connection.connect') }}</el-button>
                <el-button :disabled="!isConnected" @click="disconnect">{{ t('demos.mqtt.connection.disconnect') }}</el-button>
              </div>
            </div>
          </el-form>
        </section>

        <section class="workspace-section send-section">
          <div class="panel-title-row">
            <div class="panel-title">{{ t('demos.mqtt.publish.title') }}</div>
          </div>
          <el-divider />
          <el-form label-position="top" class="send-panel">
            <el-form-item label="Topic"><el-input v-model="publishTopic" :placeholder="t('demos.mqtt.publish.topicPlaceholder')" /></el-form-item>
            <el-form-item label="Payload" class="payload-field">
              <el-input
                v-model="publishPayload"
                type="textarea"
                class="payload-input"
                :placeholder="t('demos.mqtt.publish.payloadPlaceholder')"
              />
            </el-form-item>
            <div class="send-row send-row--split">
              <div class="send-options">
                <el-select v-model="publishQos" class="qos-select">
                  <el-option v-for="option in qosOptions" :key="option.value" :label="option.label" :value="option.value" />
                </el-select>
                <el-checkbox v-model="retain">Retain</el-checkbox>
              </div>
              <el-button type="primary" :icon="Position" :disabled="!isConnected" @click="publish">{{ t('demos.mqtt.publish.submit') }}</el-button>
            </div>
          </el-form>
        </section>
      </div>

      <div class="mqtt-main">
        <section class="workspace-section chat-section">
          <div class="panel-title-row">
            <div class="panel-title">{{ t('demos.mqtt.messages.title') }}</div>
            <div class="chat-toolbar">
              <el-button text :icon="Delete" @click="clearMessages">{{ t('demos.mqtt.messages.clear') }}</el-button>
            </div>
          </div>
          <el-divider />
          <div ref="chatBox" class="chat-box" :aria-label="t('demos.mqtt.messages.title')">
            <div v-if="!chatMessages.length" class="chat-empty">{{ t('demos.mqtt.messages.empty') }}</div>
            <div
              v-for="item in chatMessages"
              :key="item.id"
              class="chat-row"
              :class="item.direction === 'send' ? 'chat-row--send' : 'chat-row--receive'"
            >
              <div class="chat-bubble">
                <div class="chat-meta">
                  <span>{{ item.direction === 'send' ? t('demos.mqtt.messages.send') : t('demos.mqtt.messages.receive') }}</span>
                  <span>{{ formatTime(item.timestamp) }}</span>
                </div>
                <div class="chat-topic">
                  {{ item.topic }} · QoS {{ item.qos }}<template v-if="item.retain"> · Retain</template>
                </div>
                <pre class="chat-payload">{{ item.payload || '(empty)' }}</pre>
              </div>
            </div>
          </div>
        </section>

        <div class="bottom-row">
          <section class="workspace-section subscribe-section">
            <div class="panel-title-row">
              <div class="panel-title">{{ t('demos.mqtt.subscribe.title') }}</div>
            </div>
            <el-divider />
            <el-form label-position="top" class="subscribe-form">
              <div class="subscribe-fields">
                <el-form-item label="Topic" class="subscribe-topic"><el-input v-model="subscribeTopic" :placeholder="t('demos.mqtt.subscribe.topicPlaceholder')" /></el-form-item>
                <el-form-item label="QoS" class="subscribe-qos">
                  <el-select v-model="subscribeQos">
                    <el-option v-for="option in qosOptions" :key="option.value" :label="option.label" :value="option.value" />
                  </el-select>
                </el-form-item>
              </div>
              <div class="action-buttons">
                <el-button type="primary" :disabled="!isConnected" @click="subscribe">{{ t('demos.mqtt.subscribe.subscribe') }}</el-button>
                <el-button type="primary" plain :disabled="!isConnected" @click="unsubscribe">{{ t('demos.mqtt.subscribe.unsubscribe') }}</el-button>
              </div>
            </el-form>
          </section>

          <section class="workspace-section debug-section">
            <div class="panel-title-row">
              <div class="panel-title">{{ t('demos.mqtt.log.title') }}</div>
              <el-button text :icon="Delete" @click="clearLog">{{ t('demos.mqtt.log.clear') }}</el-button>
            </div>
            <el-divider />
            <div class="debug-box">
              <div v-if="!logText" class="empty-tip">{{ t('demos.mqtt.log.empty') }}</div>
              <pre v-else class="debug-content">{{ logText }}</pre>
            </div>
          </section>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mqtt-layout {
  display: grid;
  flex: 0 0 auto;
  grid-template-columns: minmax(0, 420px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 16px;
  height: calc(100vh - 130px);
  min-height: 540px;
}

.mqtt-side,
.mqtt-main {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  min-height: 0;
}

.mqtt-side {
  overflow-y: auto;
}

.mqtt-main {
  flex: 1;
  overflow: hidden;
}

.mqtt-side .workspace-section {
  padding: 16px 20px;
}

.mqtt-side .workspace-section > .el-divider {
  margin: 10px 0 14px;
}

.field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.field-grid :deep(.el-select),
.field-grid :deep(.el-input-number) {
  width: 100%;
}

.bottom-row {
  display: grid;
  flex: none;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  gap: 16px;
  min-height: 0;
}

.subscribe-section {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.subscribe-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.subscribe-fields {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.subscribe-topic {
  flex: 1 1 130px;
  min-width: 0;
}

.subscribe-qos {
  flex: 0 0 96px;
}

.subscribe-qos :deep(.el-select) {
  width: 100%;
}

.actions-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  justify-content: space-between;
}

.action-buttons {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.send-section {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.send-panel {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.payload-field {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.payload-field :deep(.el-form-item__content) {
  flex: 1;
  flex-direction: column;
  align-items: stretch;
  min-height: 0;
}

.payload-input {
  display: flex;
  flex: 1;
  min-height: 140px;
}

.payload-input :deep(.el-textarea__inner) {
  height: 100%;
  min-height: 140px !important;
  resize: none;
  line-height: 1.6;
}

.send-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.send-row--split {
  justify-content: space-between;
}

.send-options {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 10px;
}

.qos-select {
  width: 100px;
}

.chat-section {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.chat-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
}

.chat-box {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  overflow: auto;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: 4px;
  background: var(--el-fill-color-blank);
}

.chat-empty {
  color: var(--el-text-color-placeholder);
  font-size: calc(13px * var(--app-font-scale));
}

.chat-row {
  display: flex;
}

.chat-row--send {
  justify-content: flex-end;
}

.chat-bubble {
  max-width: 85%;
  padding: 6px 10px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--el-fill-color-light);
  font-size: calc(13px * var(--app-font-scale));
}

.chat-row--send .chat-bubble {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.chat-meta,
.chat-topic {
  display: flex;
  gap: 8px;
  color: var(--el-text-color-secondary);
  font-size: calc(12px * var(--app-font-scale));
}

.chat-topic {
  margin-top: 2px;
}

.chat-payload {
  margin: 4px 0 0;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
  line-height: 1.4;
}

.debug-section {
  display: flex;
  flex: none;
  flex-direction: column;
  min-height: 0;
}

.debug-box {
  flex: 1;
  min-height: 120px;
  overflow: auto;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: 4px;
  background: var(--el-fill-color-blank);
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
  font-size: calc(13px * var(--app-font-scale));
  line-height: 1.5;
}

.debug-content {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
  font: inherit;
}

.empty-tip {
  color: var(--el-text-color-placeholder);
  font-size: calc(13px * var(--app-font-scale));
}

@media (max-width: 1100px) {
  .mqtt-layout {
    grid-template-columns: 1fr;
    grid-template-rows: auto;
    height: auto;
    min-height: 0;
  }

  .mqtt-side,
  .mqtt-main {
    overflow: visible;
  }

  .chat-box {
    min-height: 280px;
    max-height: 420px;
  }
}

@media (max-width: 480px) {
  .field-grid,
  .bottom-row {
    grid-template-columns: 1fr;
  }
}
</style>
