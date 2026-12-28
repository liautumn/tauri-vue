<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { QScrollArea } from "quasar";
import { broker, newSession, type BrokerAction, type BrokerEvent, type ConnectionState } from "../../services/devices";
import { desktop, errorMessage } from "../../services/desktop";
import { persisted } from "../../stores/preferences";
import { scrollAfterChange, toHex, useDeviceLog } from "../../composables/deviceTools";

const { t } = useI18n();
const config = persisted("tauri-vue.mqtt", {
  url: "mqtt://127.0.0.1:1883", clientId: "tauri-vue-" + newSession(),
  username: "", reconnectPeriod: 1000, cleanSession: true,
  subscribeTopic: "test_topic", subscribeQos: 0, publishTopic: "test_topic", publishQos: 0, retain: false,
});
const password = ref("");
const disconnecting = ref(false);
const payload = ref("Hello from Tauri Vue");
const state = ref<ConnectionState>("idle");
const connected = computed(() => state.value === "connected");
const qosOptions = [0, 1, 2].map((value) => ({ value, label: "QoS " + value }));
type Message = Extract<BrokerEvent, { type: "message" }> & { time: string; text: string };
const messages = ref<Message[]>([]);
const log = useDeviceLog(140);
const chatBox = ref<QScrollArea | null>(null);
const logBox = ref<QScrollArea | null>(null);
const decoder = new TextDecoder();
let session: string | null = null;
let dispose: (() => void) | undefined;
let alive = true;
log.append(t("ready"));

function report(message: string) {
  log.append(message);
  scrollAfterChange(logBox);
}
async function connect() {
  if (!desktop) { report(t("nativeRequired")); return; }
  if (session || !dispose) return;
  const id = newSession();
  session = id;
  state.value = "connecting";
  try {
    await broker.connect(id, {
      url: config.url, clientId: config.clientId, username: config.username, password: password.value,
      reconnectPeriod: Math.max(0, Math.trunc(config.reconnectPeriod || 0)), cleanSession: config.cleanSession,
    });
    if (!alive) await broker.disconnect(id);
  } catch (error) {
    if (session === id) { session = null; state.value = "idle"; }
    report(errorMessage(error));
  }
}

async function disconnect() {
  const id = session;
  if (!id || disconnecting.value) return;
  disconnecting.value = true;
  try { await broker.disconnect(id); }
  catch (error) { disconnecting.value = false; report(errorMessage(error)); }
}

async function action(type: BrokerAction["type"]) {
  const id = session;
  if (!id || !connected.value) return;
  const topic = (type === "publish" ? config.publishTopic : config.subscribeTopic).trim();
  if (!topic) { report(t("topicRequired")); return; }
  const request: BrokerAction = type === "publish"
    ? { type, topic, qos: config.publishQos, retain: config.retain, payload: payload.value }
    : type === "subscribe" ? { type, topic, qos: config.subscribeQos } : { type, topic };
  try { await broker.action(id, request); report(t("queued") + " · " + topic); }
  catch (error) { report(errorMessage(error)); }
}

function handleEvent(id: string, event: BrokerEvent) {
  if (id !== session) return;
  switch (event.type) {
    case "connecting": state.value = "connecting"; break;
    case "connected": state.value = "connected"; report(t("connected")); break;
    case "reconnecting": state.value = "reconnecting"; report(t("reconnecting") + " · " + (event.error ?? "")); break;
    case "closed": disconnecting.value = false; session = null; state.value = "idle"; report(event.error ?? t("idle")); break;
    case "subscribed": report(t(event.accepted ? "subscribed" : "subscribeRejected")); break;
    case "unsubscribed": report(t("unsubscribed")); break;
    case "message":
      messages.value.push({
        ...event, time: new Date().toLocaleTimeString(), text: decoder.decode(Uint8Array.from(event.data)),
      });
      if (messages.value.length > 100) messages.value.shift();
      scrollAfterChange(chatBox);
      break;
  }
}
onMounted(async () => {
  if (!desktop) return;
  try {
    const unlisten = await broker.listen(handleEvent);
    if (alive) dispose = unlisten;
    else unlisten();
  } catch (error) { report(errorMessage(error)); }
});
onUnmounted(() => {
  alive = false;
  dispose?.();
  void disconnect();
});
</script>

<template>
  <q-page padding class="column no-wrap">
    <div class="device-page col">
      <div class="device-stack">
        <q-card flat bordered>
          <q-card-section class="row items-center justify-between">
            <h2 class="text-h6 q-ma-none">{{ t('broker') }}</h2>
            <q-badge :color="connected ? 'positive' : state === 'idle' ? 'negative' : 'primary'" :label="t(state)" />
          </q-card-section>
          <q-separator />
          <q-form class="q-pa-md q-gutter-y-md" @submit="connect">
            <q-input v-model="config.url" dense label="Broker URL" :disable="state !== 'idle'" />
            <div class="field-grid">
              <q-input v-model="config.clientId" dense label="Client ID" :disable="state !== 'idle'" />
              <q-input v-model.number="config.reconnectPeriod" dense type="number" min="0" max="300000" :label="t('reconnectPeriod')" :disable="state !== 'idle'" />
              <q-input v-model="config.username" dense :label="t('username')" :placeholder="t('optional')" :disable="state !== 'idle'" />
              <q-input v-model="password" dense type="password" :label="t('password')" :placeholder="t('optional')" :disable="state !== 'idle'" />
            </div>
            <div class="row items-center q-gutter-sm">
              <q-checkbox v-model="config.cleanSession" dense label="Clean Session" :disable="state !== 'idle'" />
              <q-space />
              <q-btn no-caps color="primary" icon="link" type="submit" :label="t('connect')" :disable="state !== 'idle'" />
              <q-btn flat no-caps :label="t('disconnect')" :disable="state === 'idle'" :loading="disconnecting" @click="disconnect" />
            </div>
          </q-form>
        </q-card>
        <q-card flat bordered>
          <q-card-section><h2 class="text-h6 q-ma-none">{{ t('publish') }}</h2></q-card-section>
          <q-separator />
          <q-form class="q-pa-md q-gutter-y-sm" @submit="action('publish')">
            <q-input v-model="config.publishTopic" dense label="Topic" />
            <q-input v-model="payload" type="textarea" label="Payload" rows="6" />
            <div class="row items-center q-gutter-sm">
              <q-select v-model="config.publishQos" dense emit-value map-options :options="qosOptions" aria-label="Publish QoS" />
              <q-checkbox v-model="config.retain" dense label="Retain" />
              <q-space />
              <q-btn no-caps color="primary" icon="send" type="submit" :label="t('publish')" :disable="!connected" />
            </div>
          </q-form>
        </q-card>
      </div>
      <div class="device-stack log-stack">
        <q-card flat bordered class="column no-wrap">
          <q-card-section class="row items-center justify-between">
            <h2 class="text-h6 q-ma-none">{{ t('messages') }}</h2>
            <q-btn flat dense no-caps icon="delete" :label="t('clearMessages')" @click="messages = []" />
          </q-card-section>
          <q-separator />
          <q-card-section class="col column no-wrap">
            <q-scroll-area ref="chatBox" class="col device-log" role="log" :aria-label="t('messages')">
              <div v-if="!messages.length" class="text-caption">{{ t('noMessages') }}</div>
              <q-list v-else separator dense>
                <q-expansion-item v-for="(message, index) in messages" :key="index" :label="message.topic"
                  :caption="message.time + ' · QoS ' + message.qos + (message.retain ? ' · Retain' : '') + (message.duplicate ? ' · DUP' : '')">
                  <q-card-section class="log-content">{{ message.text }}<div class="text-caption">{{ toHex(message.data) }}</div></q-card-section>
                </q-expansion-item>
              </q-list>
            </q-scroll-area>
          </q-card-section>
        </q-card>
        <div class="row q-col-gutter-md">
          <div class="col-12 col-lg-6">
            <q-card flat bordered>
              <q-card-section><h2 class="text-h6 q-ma-none">{{ t('subscribe') }}</h2></q-card-section>
              <q-separator />
              <q-form class="q-pa-md q-gutter-y-sm" @submit="action('subscribe')">
                <div class="row q-col-gutter-sm">
                  <div class="col"><q-input v-model="config.subscribeTopic" dense label="Topic" /></div>
                  <div><q-select v-model="config.subscribeQos" dense emit-value map-options :options="qosOptions" aria-label="Subscribe QoS" /></div>
                </div>
                <div class="row q-gutter-sm">
                  <q-btn no-caps color="primary" type="submit" :label="t('subscribe')" :disable="!connected" />
                  <q-btn flat no-caps color="primary" :label="t('unsubscribe')" :disable="!connected" @click="action('unsubscribe')" />
                </div>
              </q-form>
            </q-card>
          </div>
          <div class="col-12 col-lg-6">
            <q-card flat bordered>
              <q-card-section class="row items-center justify-between">
                <h2 class="text-h6 q-ma-none">{{ t('runningLog') }}</h2>
                <q-btn flat dense no-caps icon="delete" :label="t('clearLog')" @click="log.lines.value = []" />
              </q-card-section>
              <q-separator />
              <q-card-section>
                <q-scroll-area ref="logBox" style="height: 120px" role="log" :aria-label="t('runningLog')"><pre class="log-content q-ma-none">{{ log.log.value }}</pre></q-scroll-area>
              </q-card-section>
            </q-card>
          </div>
        </div>
      </div>
    </div>
  </q-page>
</template>
