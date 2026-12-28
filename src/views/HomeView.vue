<script setup lang="ts">
import { computed, ref, version } from "vue";
import { useQuasar } from "quasar";
import { useI18n } from "vue-i18n";
import { getTauriVersion } from "@tauri-apps/api/app";
import { demos } from "../router";
import { desktop, errorMessage } from "../services/desktop";
import { useNotifications } from "../stores/notifications";

const { t } = useI18n();
const q = useQuasar();
const notifications = useNotifications();
const tauriVersion = ref("2");
const sending = ref(false);
if (desktop) void getTauriVersion().then((value) => { tauriVersion.value = value; }).catch(() => undefined);
const stats = computed(() => [
  ["tauriVersion", tauriVersion.value], ["vueVersion", version],
  ["quasarVersion", q.version], ["demoCount", demos.length],
]);
const features = [
  ["routing", "routingDescription", "o_alt_route"],
  ["settings", "appearanceDescription", "o_settings"],
  ["autoUpdate", "updateDescription", "o_sync"],
  ["logs", "logsDescription", "o_description"],
  ["device", "deviceDescription", "o_link"],
  ["storage", "storageDescription", "o_storage"],
];
async function sendTest() {
  sending.value = true;
  try {
    const allowed = await notifications.send(t("testTitle"), t("testBody"));
    q.notify({ message: t(allowed ? "testBody" : "notificationPermission"), color: allowed ? "positive" : "warning" });
  } catch (error) {
    q.notify({ message: errorMessage(error), color: "negative" });
  } finally { sending.value = false; }
}
</script>

<template>
  <q-page class="app-page">
    <div class="home-grid">
      <q-card flat bordered class="home-intro column justify-center">
        <q-card-section>
          <h1 class="q-ma-none text-weight-bold">Tauri + Vite + Vue</h1>
          <p class="q-my-md">{{ t('homeDescription') }}</p>
          <q-btn unelevated no-caps color="primary" icon="o_notifications" :label="t('testMessage')" :loading="sending" @click="sendTest" />
        </q-card-section>
      </q-card>
      <div class="stat-grid">
        <q-card v-for="[label, value] in stats" :key="label" flat bordered class="panel column justify-center">
          <q-card-section>
            <div class="text-weight-bold" style="font-size: 1.45rem">{{ value }}</div>
            <div class="text-weight-medium">{{ t(String(label)) }}</div>
          </q-card-section>
        </q-card>
      </div>
      <div class="feature-grid">
        <q-card v-for="[label, description, icon] in features" :key="label" flat bordered class="panel column justify-center">
          <q-card-section>
            <q-avatar :icon="icon" size="32px" class="feature-icon text-primary q-mb-sm" />
            <div class="text-weight-bold">{{ t(label) }}</div>
            <div class="app-muted q-mt-xs">{{ t(description) }}</div>
          </q-card-section>
        </q-card>
      </div>
    </div>
  </q-page>
</template>

<style scoped>
.home-grid { flex: 1; display: grid; gap: 16px; grid-template-rows: minmax(160px, 1.05fr) minmax(102px, .75fr) minmax(220px, 2.48fr); }
.home-intro { padding: 18px 16px; background: color-mix(in srgb, var(--q-primary) 12%, var(--app-panel)); border-color: color-mix(in srgb, var(--q-primary) 40%, var(--app-panel)); }
h1 { font-size: 1.75rem; line-height: 1.3; letter-spacing: -.025em; }
.home-intro p { line-height: 1.5; }
.stat-grid, .feature-grid { display: grid; gap: 16px; }
.stat-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.feature-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.feature-icon { background: color-mix(in srgb, var(--q-primary) 13%, var(--app-panel)); border-radius: 8px; }
@media (max-width: 760px) {
  .home-grid { grid-template-rows: auto; }
  .stat-grid, .feature-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
