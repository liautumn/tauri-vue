<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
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
const chatBox = ref<HTMLElement | null>(null);
const logBox = ref<HTMLElement | null>(null);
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
  <q-page class="app-page">
    <div class="device-grid">
      <div class="panel-stack mqtt-left">
        <q-card flat bordered class="panel">
          <q-card-section class="panel-body row items-center justify-between">
            <h2 class="panel-heading q-ma-none">{{ t('broker') }}</h2>
            <q-badge outline :color="connected ? 'positive' : state === 'idle' ? 'negative' : 'primary'" :label="t(state)" />
          </q-card-section>
          <q-separator inset />
          <q-form class="panel-body q-gutter-y-md" @submit="connect">
            <q-input v-model="config.url" outlined dense label="Broker URL" :disable="state !== 'idle'" />
            <div class="field-grid">
              <q-input v-model="config.clientId" outlined dense label="Client ID" :disable="state !== 'idle'" />
              <q-input v-model.number="config.reconnectPeriod" outlined dense type="number" min="0" max="300000" :label="t('reconnectPeriod')" :disable="state !== 'idle'" />
              <q-input v-model="config.username" outlined dense :label="t('username')" :placeholder="t('optional')" :disable="state !== 'idle'" />
              <q-input v-model="password" outlined dense type="password" :label="t('password')" :placeholder="t('optional')" :disable="state !== 'idle'" />
            </div>
            <div class="row items-center q-gutter-sm">
              <q-checkbox v-model="config.cleanSession" dense label="Clean Session" :disable="state !== 'idle'" />
              <q-space />
              <q-btn unelevated no-caps color="primary" icon="o_link" type="submit" :label="t('connect')" :disable="state !== 'idle'" />
              <q-btn outline no-caps :label="t('disconnect')" :disable="state === 'idle'" :loading="disconnecting" @click="disconnect" />
            </div>
          </q-form>
        </q-card>
        <q-card flat bordered class="panel panel-section">
          <q-card-section class="panel-body"><h2 class="panel-heading q-ma-none">{{ t('publish') }}</h2></q-card-section>
          <q-separator inset />
          <q-form class="panel-body panel-section col q-gutter-y-sm" @submit="action('publish')">
            <q-input v-model="config.publishTopic" outlined dense label="Topic" />
            <q-input v-model="payload" outlined type="textarea" label="Payload" class="mono flex-input" input-style="min-height: 105px" />
            <div class="row items-center q-gutter-sm">
              <q-select v-model="config.publishQos" outlined dense emit-value map-options :options="qosOptions" aria-label="Publish QoS" />
              <q-checkbox v-model="config.retain" dense label="Retain" />
              <q-space />
              <q-btn unelevated no-caps color="primary" icon="o_send" type="submit" :label="t('publish')" :disable="!connected" />
            </div>
          </q-form>
        </q-card>
      </div>
      <div class="panel-stack mqtt-right">
        <q-card flat bordered class="panel panel-section">
          <q-card-section class="panel-body row items-center justify-between">
            <h2 class="panel-heading q-ma-none">{{ t('messages') }}</h2>
            <q-btn flat dense no-caps icon="o_delete" :label="t('clearMessages')" @click="messages = []" />
          </q-card-section>
          <q-separator inset />
          <q-card-section class="panel-body panel-section col">
            <div ref="chatBox" class="message-box col" role="log" :aria-label="t('messages')">
              <div v-if="!messages.length" class="app-muted">{{ t('noMessages') }}</div>
              <q-list v-else separator dense>
                <q-expansion-item v-for="(message, index) in messages" :key="index" :label="message.topic"
                  :caption="message.time + ' · QoS ' + message.qos + (message.retain ? ' · Retain' : '') + (message.duplicate ? ' · DUP' : '')">
                  <q-card-section class="mono log-content">{{ message.text }}<div class="app-muted">{{ toHex(message.data) }}</div></q-card-section>
                </q-expansion-item>
              </q-list>
            </div>
          </q-card-section>
        </q-card>
        <div class="mqtt-bottom">
          <q-card flat bordered class="panel">
            <q-card-section class="panel-body"><h2 class="panel-heading q-ma-none">{{ t('subscribe') }}</h2></q-card-section>
            <q-separator inset />
            <q-form class="panel-body q-gutter-y-sm" @submit="action('subscribe')">
              <div class="row q-col-gutter-sm">
                <div class="col"><q-input v-model="config.subscribeTopic" outlined dense label="Topic" /></div>
                <div><q-select v-model="config.subscribeQos" outlined dense emit-value map-options :options="qosOptions" aria-label="Subscribe QoS" /></div>
              </div>
              <div class="row q-gutter-sm">
                <q-btn unelevated no-caps color="primary" type="submit" :label="t('subscribe')" :disable="!connected" />
                <q-btn outline no-caps color="primary" :label="t('unsubscribe')" :disable="!connected" @click="action('unsubscribe')" />
              </div>
            </q-form>
          </q-card>
          <q-card flat bordered class="panel panel-section">
            <q-card-section class="panel-body row items-center justify-between">
              <h2 class="panel-heading q-ma-none">{{ t('runningLog') }}</h2>
              <q-btn flat dense no-caps icon="o_delete" :label="t('clearLog')" @click="log.lines.value = []" />
            </q-card-section>
            <q-separator inset />
            <q-card-section class="panel-body panel-section col">
              <div ref="logBox" class="message-box col mono" role="log" :aria-label="t('runningLog')"><pre class="log-content">{{ log.log.value }}</pre></div>
            </q-card-section>
          </q-card>
        </div>
      </div>
    </div>
  </q-page>
</template>

<style scoped>
.mqtt-left { grid-template-rows: auto minmax(255px, 1fr); }
.mqtt-right { grid-template-rows: minmax(255px, 1fr) minmax(185px, .4fr); }
.mqtt-bottom { display: grid; grid-template-columns: minmax(0, .8fr) minmax(0, 1.2fr); gap: 16px; }
.message-box { contain: size; min-height: 78px; }
@media (max-width: 1050px) { .mqtt-bottom { grid-template-columns: minmax(0, 1fr); } }
</style>
