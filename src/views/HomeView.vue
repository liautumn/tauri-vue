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
  ["routing", "routingDescription", "alt_route"],
  ["settings", "appearanceDescription", "settings"],
  ["autoUpdate", "updateDescription", "sync"],
  ["logs", "logsDescription", "description"],
  ["device", "deviceDescription", "link"],
  ["storage", "storageDescription", "storage"],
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
  <q-page padding>
    <q-card flat bordered>
      <q-card-section>
        <h1 class="text-h5 q-ma-none">Tauri + Vite + Vue</h1>
        <p class="q-mt-sm q-mb-none">{{ t('homeDescription') }}</p>
      </q-card-section>
      <q-card-actions>
        <q-btn no-caps color="primary" icon="notifications" :label="t('testMessage')" :loading="sending" @click="sendTest" />
      </q-card-actions>
    </q-card>
    <div class="row q-col-gutter-md q-mt-none">
      <div v-for="[label, value] in stats" :key="label" class="col-6 col-md-3">
        <q-card flat bordered class="fit">
          <q-card-section>
            <div class="text-h6">{{ value }}</div>
            <div class="text-caption">{{ t(String(label)) }}</div>
          </q-card-section>
        </q-card>
      </div>
    </div>
    <div class="row q-col-gutter-md q-mt-none">
      <div v-for="[label, description, icon] in features" :key="label" class="col-12 col-sm-6 col-lg-4">
        <q-card flat bordered class="fit">
          <q-item>
            <q-item-section avatar><q-icon :name="icon" color="primary" /></q-item-section>
            <q-item-section>
              <q-item-label>{{ t(label) }}</q-item-label>
              <q-item-label caption>{{ t(description) }}</q-item-label>
            </q-item-section>
          </q-item>
        </q-card>
      </div>
    </div>
  </q-page>
</template>
