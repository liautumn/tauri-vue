<script setup lang="ts">
import { computed, ref } from "vue";
import { useQuasar } from "quasar";
import { useI18n } from "vue-i18n";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { appName, repositorySlug } from "../../config/app";
import { desktop, errorMessage, openRepository, recordActivity } from "../../services/desktop";
import { accentColors, usePreferences } from "../../stores/preferences";
import { useUpdater } from "../../stores/updater";

const visible = defineModel<boolean>({ required: true });
const { t, locale } = useI18n();
const q = useQuasar();
const preferences = usePreferences();
const { settings } = preferences;
const updater = useUpdater();
const tab = ref("general");
const version = ref("0.1.0");
const platform = ref("");
if (desktop) {
  void getVersion().then((value) => { version.value = value; }).catch(() => undefined);
  void invoke<[string, string]>("desktop_target").then(([os, arch]) => {
    const systems: Record<string, string> = { macos: "macOS", windows: "Windows", linux: "Linux" };
    const architectures: Record<string, string> = { aarch64: "arm64", x86_64: "x64" };
    platform.value = (systems[os] ?? os) + " " + (architectures[arch] ?? arch);
  }).catch(() => undefined);
}

const themeOptions = computed(() => [
  { value: "system", icon: "o_computer", label: t("system") },
  { value: "light", icon: "o_light_mode", label: t("light") },
  { value: "dark", icon: "o_dark_mode", label: t("dark") },
]);
const intervals = computed(() => [
  { value: "off", label: t("off") }, { value: "30m", label: t("interval30") },
  { value: "1h", label: t("interval1") }, { value: "6h", label: t("interval6") },
  { value: "24h", label: t("interval24") },
]);
const updateStatus = computed(() => {
  if (updater.error) return updater.error;
  if (updater.phase === "unsigned") return t("updateUnsigned");
  if (updater.phase === "current") return t("updateCurrent");
  if (updater.phase === "downloaded") return t("readyToInstall");
  if (updater.pending) return t("updateFound", { version: updater.pending.version });
  return "";
});

function restore() {
  q.dialog({ title: t("restore"), message: t("restoreConfirm"), cancel: t("cancel"), ok: t("confirm") })
    .onOk(() => { preferences.reset(); recordActivity("settings", "defaults restored"); });
}

interface Release { id: number; tag_name: string; name: string | null; body: string | null; published_at: string | null }
const changelog = ref(false);
const releases = ref<Release[] | null>(null);
const loadingReleases = ref(false);
const releaseError = ref("");
async function showChangelog() {
  changelog.value = true;
  if (releases.value || loadingReleases.value) return;
  loadingReleases.value = true;
  releaseError.value = "";
  try {
    const response = await fetch("https://api.github.com/repos/" + repositorySlug + "/releases?per_page=15", {
      headers: { Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(t("unknownError") + " (" + response.status + ")");
    releases.value = await response.json() as Release[];
  } catch (error) {
    releaseError.value = errorMessage(error);
  } finally { loadingReleases.value = false; }
}

const feedback = ref(false);
const subject = ref("");
const body = ref("");
const files = ref<File[]>([]);
function pasteImages(event: ClipboardEvent) {
  const images = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith("image/"));
  if (!images.length) return;
  event.preventDefault();
  files.value = [...(files.value ?? []), ...images].slice(0, 5);
}
async function copyImage(file: File) {
  try {
    const png = file.type === "image/png" ? file : createImageBitmap(file).then((image) => {
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d")?.drawImage(image, 0, 0);
      image.close();
      return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error(t("unknownError"))));
      });
    });
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    q.notify({ message: t("copiedImage"), color: "positive" });
  } catch (error) { q.notify({ message: errorMessage(error), color: "negative" }); }
}
async function launch(path: string) {
  try { await openRepository(path); } catch (error) { q.notify({ message: errorMessage(error), color: "negative" }); }
}
function createIssue() {
  if (!subject.value.trim() || !body.value.trim()) return;
  const draft = new URLSearchParams({ title: subject.value.trim(), body: body.value.trim() });
  void launch("/issues/new?" + draft.toString());
}
</script>

<template>
  <q-dialog v-model="visible">
    <q-card class="settings-card panel">
      <q-card-section class="row items-center justify-between q-py-sm">
        <h2 class="panel-heading q-ma-none">{{ t('settings') }}</h2>
        <q-btn flat round dense icon="o_close" :aria-label="t('close')" v-close-popup />
      </q-card-section>
      <div class="settings-grid q-px-sm q-pb-sm">
        <q-tabs v-model="tab" vertical dense active-color="primary" align="left" class="settings-tabs">
          <q-tab name="general" icon="o_settings" :label="t('general')" no-caps />
          <q-tab name="about" icon="o_info" :label="t('about')" no-caps />
        </q-tabs>
        <q-tab-panels v-model="tab" class="settings-panels">
          <q-tab-panel name="general">
            <div class="app-muted text-weight-medium">{{ t('appearance') }}</div>
            <q-list separator>
              <q-item class="setting-row"><q-item-section>{{ t('language') }}</q-item-section><q-item-section side>
                <q-select v-model="settings.locale" dense outlined emit-value map-options :aria-label="t('language')"
                  :options="[{ label: '简体中文', value: 'zh-CN' }, { label: 'English', value: 'en-US' }]" style="min-width: 140px" />
              </q-item-section></q-item>
              <q-item class="setting-row"><q-item-section>{{ t('theme') }}</q-item-section><q-item-section side>
                <q-btn-toggle v-model="settings.theme" :options="themeOptions" unelevated no-caps dense :aria-label="t('theme')" />
              </q-item-section></q-item>
              <q-item class="setting-row"><q-item-section>{{ t('accent') }}</q-item-section><q-item-section side>
                <div class="row items-center q-gutter-xs">
                  <q-btn v-for="color in accentColors" :key="color" flat round size="sm" :style="{ backgroundColor: color }"
                    :icon="settings.accent === color ? 'o_check' : undefined" text-color="white" :aria-label="t('accent') + ' ' + color"
                    :aria-pressed="settings.accent === color" @click="settings.accent = color" />
                  <q-btn round outline dense icon="o_add" :aria-label="t('customAccent')">
                    <q-menu><q-color v-model="settings.accent" format-model="hex" no-header-tabs /></q-menu>
                  </q-btn>
                </div>
              </q-item-section></q-item>
              <q-item class="setting-row"><q-item-section>{{ t('fontSize') }}</q-item-section><q-item-section side>
                <div class="row items-center no-wrap q-gutter-md">
                  <q-slider v-model="settings.fontSize" :min="12" :max="18" :step="1" :aria-label="t('fontSize')" style="width: 165px" />
                  <span>{{ settings.fontSize }} px</span>
                </div>
              </q-item-section></q-item>
              <q-item class="setting-row"><q-item-section>{{ t('desktopNotifications') }}</q-item-section><q-item-section side>
                <q-toggle v-model="settings.desktopNotifications" :aria-label="t('desktopNotifications')" />
              </q-item-section></q-item>
            </q-list>
            <q-separator />
            <div class="row justify-end q-mt-md">
              <q-btn outline no-caps icon="o_restart_alt" :label="t('restore')" @click="restore" />
            </div>
          </q-tab-panel>

          <q-tab-panel name="about">
            <q-card flat bordered class="about-banner">
              <q-card-section class="row items-center q-gutter-sm">
                <q-avatar square size="52px" class="rounded-borders"><img src="/logo.png" alt=""></q-avatar>
                <div class="col">
                  <div class="text-weight-bold" style="font-size: 1.14rem">{{ appName }}</div>
                  <div class="app-muted">{{ t('version') }} v{{ version }}<template v-if="platform"> · {{ platform }}</template></div>
                </div>
                <q-btn outline no-caps color="primary" icon="o_description" :label="t('changelog')" @click="showChangelog" />
                <q-btn v-if="updater.phase === 'downloaded' || updater.phase === 'installing'" unelevated no-caps color="primary"
                  :loading="updater.busy" :label="t('install')" @click="updater.install()" />
                <q-btn v-else-if="updater.pending && updater.phase !== 'failed'" unelevated no-caps color="primary"
                  :loading="updater.busy" :label="t('download')" @click="updater.download()" />
                <q-btn v-else outline no-caps color="primary" icon="o_sync" :loading="updater.busy"
                  :label="t('checkUpdates')" @click="updater.checkForUpdate()" />
              </q-card-section>
            </q-card>
            <div v-if="updateStatus" role="status" class="app-muted q-mt-sm">{{ updateStatus }}</div>
            <q-linear-progress v-if="updater.phase === 'downloading'" :indeterminate="updater.progress === null"
              :value="updater.progress ?? 0" class="q-mt-sm" />
            <q-list separator class="q-mt-md">
              <q-item class="setting-row"><q-item-section>{{ t('autoUpdate') }}</q-item-section><q-item-section side>
                <q-toggle v-model="settings.autoUpdate" :aria-label="t('autoUpdate')" />
              </q-item-section></q-item>
              <q-item class="setting-row"><q-item-section>{{ t('updateInterval') }}</q-item-section><q-item-section side>
                <q-btn-toggle v-model="settings.updateInterval" :options="intervals" :disable="!settings.autoUpdate" dense no-caps
                  unelevated :aria-label="t('updateInterval')" />
              </q-item-section></q-item>
            </q-list>
            <q-item class="setting-row q-mt-lg">
              <q-item-section>
                <q-item-label>{{ t('feedback') }}</q-item-label>
                <q-item-label caption>{{ t('feedbackDescription') }}</q-item-label>
              </q-item-section>
              <q-item-section side>
                <q-btn outline no-caps color="primary" icon="o_send" :label="t('feedback')" @click="feedback = true" />
              </q-item-section>
            </q-item>
          </q-tab-panel>
        </q-tab-panels>
      </div>
    </q-card>
  </q-dialog>
  <q-dialog v-model="changelog">
    <q-card class="panel" style="width: 620px; max-width: 92vw">
      <q-card-section class="row items-center justify-between">
        <div class="panel-heading">{{ t('changelog') }}</div>
        <q-btn flat round dense icon="o_close" :aria-label="t('close')" v-close-popup />
      </q-card-section>
      <q-separator />
      <q-card-section style="max-height: 58vh; overflow: auto">
        <q-spinner v-if="loadingReleases" color="primary" size="28px" />
        <div v-else-if="releaseError" role="alert">{{ releaseError }}</div>
        <div v-else-if="!releases?.length" class="app-muted">{{ t('noReleases') }}</div>
        <q-list v-else separator>
          <q-expansion-item v-for="release in releases" :key="release.id" :label="release.name || release.tag_name"
            :caption="release.published_at ? new Date(release.published_at).toLocaleDateString(locale) : undefined">
            <q-card-section class="log-content">{{ release.body || release.tag_name }}</q-card-section>
          </q-expansion-item>
        </q-list>
      </q-card-section>
      <q-card-actions align="right"><q-btn flat no-caps color="primary" :label="t('releases')" @click="launch('/releases')" /></q-card-actions>
    </q-card>
  </q-dialog>
  <q-dialog v-model="feedback">
    <q-card class="panel" style="width: 560px; max-width: 92vw">
      <q-form @submit="createIssue" @paste="pasteImages">
        <q-card-section class="panel-heading">{{ t('feedback') }}</q-card-section>
        <q-card-section class="q-gutter-sm">
          <q-input v-model="subject" outlined dense maxlength="100" :label="t('feedbackTitle')" :rules="[(value: string) => !!value.trim() || t('required')]" />
          <q-input v-model="body" outlined autogrow type="textarea" maxlength="1600" :label="t('feedbackBody')" :rules="[(value: string) => !!value.trim() || t('required')]" />
          <q-file v-model="files" outlined dense multiple append accept="image/*" :max-files="5" :label="t('attachments')" />
          <q-list v-if="files?.length" dense>
            <q-item v-for="(file, index) in files" :key="index">
              <q-item-section>{{ file.name }}</q-item-section>
              <q-item-section side><q-btn flat dense icon="o_content_copy" :aria-label="t('copyImage')" @click="copyImage(file)" /></q-item-section>
            </q-item>
          </q-list>
          <p class="app-muted q-mb-none">{{ t('feedbackHandoff') }}</p>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat no-caps :label="t('cancel')" v-close-popup />
          <q-btn unelevated no-caps color="primary" type="submit" :label="t('openIssue')" />
        </q-card-actions>
      </q-form>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.settings-card { width: 750px; max-width: calc(100vw - 32px); min-height: min(600px, calc(100vh - 45px)); }
.settings-grid { display: grid; grid-template-columns: 113px minmax(0, 1fr); min-height: min(548px, calc(100vh - 100px)); }
.settings-tabs { align-self: stretch; border-right: 1px solid var(--app-border); }
.settings-tabs :deep(.q-tab__content) { flex-direction: row; gap: 8px; }
.settings-panels { background: var(--app-panel); }
.settings-panels :deep(.q-tab-panel) { padding: 8px 18px 16px; }
.setting-row { min-height: 54px; padding: 4px 0; gap: 6px; flex-wrap: wrap; }
.setting-row .q-item__section--side { padding-left: 0; }
</style>
