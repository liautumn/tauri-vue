<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { storeToRefs } from "pinia";
import { invoke } from "@tauri-apps/api/core";
import { ElMessage, ElMessageBox, type UploadUserFile } from "element-plus";
import {
  Document,
  Download,
  InfoFilled,
  Link,
  Monitor,
  Moon,
  Plus,
  Promotion,
  Refresh,
  RefreshLeft,
  Setting,
  Sunny,
  SwitchButton,
} from "@element-plus/icons-vue";
import pkg from "../../package.json";
import type { AppLocale } from "../i18n";
import { appName, defaultLocale, officialUrl } from "../config/app";
import { desktop, errorMessage, openExternal, openRepository } from "../services/desktop";
import { fetchChangelog, type UpdaterRelease } from "../services/releases";
import { useLocaleStore } from "../stores/locale";
import { useNotificationStore } from "../stores/notification";
import { useUpdater, type UpdateInterval } from "../stores/updater";
import { accentColors, defaultAccent, defaultFontSize, useThemeStore, type ThemePreference } from "../stores/theme";
import { createLogger } from "../utils/logger";

const log = createLogger("settings-dialog");
const { t } = useI18n();

const visible = defineModel<boolean>({ default: false });
const activeTab = ref("general");

const localeStore = useLocaleStore();
const { locale } = storeToRefs(localeStore);
const localeOptions: { label: string; value: AppLocale }[] = [
  { label: "简体中文", value: "zh" },
  { label: "English", value: "en" },
];

const themeStore = useThemeStore();
const { preference, accentColor, fontSize } = storeToRefs(themeStore);
const themeOptions = computed<{ label: string; value: ThemePreference }[]>(() => [
  { label: t("settings.themeOptions.system"), value: "system" },
  { label: t("settings.themeOptions.light"), value: "light" },
  { label: t("settings.themeOptions.dark"), value: "dark" },
]);

const notificationStore = useNotificationStore();
const { enabled: notifications } = storeToRefs(notificationStore);

const platform = ref("");
const arch = ref("");
if (desktop) {
  void invoke<[string, string]>("desktop_target")
    .then(([os, value]) => {
      const systems: Record<string, string> = { macos: "macOS", windows: "Windows", linux: "Linux" };
      const architectures: Record<string, string> = { aarch64: "arm64", x86_64: "x64" };
      platform.value = systems[os] ?? os;
      arch.value = architectures[value] ?? value;
    })
    .catch((error) => log.warn("Failed to detect desktop target", error));
}

const updater = useUpdater();
const {
  autoUpdate,
  updateInterval,
  phase,
  error: updateError,
  progress,
  latestVersion,
  restartAt,
} = storeToRefs(updater);

const updateIntervalOptions = computed<{ label: string; value: UpdateInterval }[]>(() => [
  { label: t("settings.about.intervals.off"), value: "off" },
  { label: t("settings.about.intervals.m30"), value: "30m" },
  { label: t("settings.about.intervals.h1"), value: "1h" },
  { label: t("settings.about.intervals.h6"), value: "6h" },
  { label: t("settings.about.intervals.h24"), value: "24h" },
]);

const now = ref(Date.now());
let countdownTimer: number | undefined;
const stopCountdown = () => {
  if (countdownTimer !== undefined) {
    clearInterval(countdownTimer);
    countdownTimer = undefined;
  }
};
const startCountdown = () => {
  stopCountdown();
  now.value = Date.now();
  countdownTimer = window.setInterval(() => {
    now.value = Date.now();
  }, 1000);
};
const remainingSeconds = computed(() => {
  const at = restartAt.value;
  if (!at) return 0;
  return Math.max(0, Math.ceil((at - now.value) / 1000));
});

watch([phase, restartAt], ([currentPhase, at]) => {
  if (currentPhase === "downloaded" && at) startCountdown();
  else stopCountdown();
});

const statusText = computed(() => {
  if (updateError.value) return t("settings.about.status.error", { message: updateError.value });
  switch (phase.value) {
    case "idle":
      return "";
    case "checking":
      return t("settings.about.status.checking");
    case "unsigned":
      return t("settings.about.status.unsigned");
    case "available":
      return autoUpdate.value
        ? t("settings.about.status.available", { version: latestVersion.value })
        : t("settings.about.status.availableManual", { version: latestVersion.value });
    case "downloading":
      return t("settings.about.status.downloading", {
        version: latestVersion.value,
        percent: Math.round((progress.value ?? 0) * 100),
      });
    case "downloaded":
      return restartAt.value
        ? t("settings.about.status.downloaded", {
            version: latestVersion.value,
            seconds: remainingSeconds.value,
          })
        : t("settings.about.status.downloadedManual", { version: latestVersion.value });
    case "restarting":
      return t("settings.about.status.restarting");
    case "up-to-date":
      return t("settings.about.status.upToDate");
    case "error":
      return t("settings.about.status.error", { message: updateError.value });
    default:
      return "";
  }
});

const isUpdateBusy = computed(() => updater.busy);
const isRestartReady = computed(() => phase.value === "downloaded");
const isDownloadReady = computed(() => phase.value === "available");
const isDownloading = computed(() => phase.value === "downloading");
const downloadPercent = computed(() => Math.min(100, Math.max(0, Math.round((progress.value ?? 0) * 100))));

const changelog = ref<UpdaterRelease[]>([]);
const changelogLoading = ref(false);
const changelogVisible = ref(false);

const loadChangelog = async (force = false) => {
  changelogLoading.value = true;
  try {
    changelog.value = await fetchChangelog(force);
    log.info("Changelog loaded", { count: changelog.value.length });
  } catch (error) {
    log.warn("Failed to load changelog", error);
    changelog.value = [];
  } finally {
    changelogLoading.value = false;
  }
};

const openChangelog = () => {
  changelogVisible.value = true;
  log.info("Changelog dialog opened", { count: changelog.value.length });
  void loadChangelog();
};

const handleCheckUpdate = async () => {
  log.info("Manual update check triggered");
  try {
    const result = await updater.checkForUpdate(true);
    log.info("Manual update check finished", { phase: result, latestVersion: updater.latestVersion });
    if (result === "up-to-date") {
      ElMessage.success(t("settings.about.messages.upToDate"));
    } else if (result === "error") {
      ElMessage.error(t("settings.about.messages.checkFailed"));
    } else if (result === "unsigned") {
      ElMessage.warning(t("settings.about.status.unsigned"));
    } else if (result === "available") {
      ElMessage.success(t("settings.about.messages.updateFound", { version: updater.latestVersion }));
    }
  } catch (error) {
    log.error("Manual update check failed", error);
    ElMessage.error(t("settings.about.messages.checkFailed"));
  }
};

const handleDownloadUpdate = async () => {
  log.info("Manual update download triggered");
  try {
    await updater.downloadUpdate();
    log.info("Manual update download finished", { phase: updater.phase });
  } catch (error) {
    log.error("Manual update download failed", error);
  }
};

const handleRestartUpdate = async () => {
  log.info("Manual update restart triggered");
  try {
    await updater.installUpdate("manual");
    log.info("Manual update restart requested");
  } catch (error) {
    log.error("Manual update restart failed", error);
  }
};

const handleUpdateButton = () => {
  if (isRestartReady.value) void handleRestartUpdate();
  else if (isDownloadReady.value) void handleDownloadUpdate();
  else void handleCheckUpdate();
};

const handleAutoUpdateChange = (enabled: string | number | boolean) => {
  log.info("Auto update setting changed", { enabled: Boolean(enabled) });
};

const handleUpdateIntervalChange = (value: string | number | boolean) => {
  log.info("Update interval setting changed", { interval: value as UpdateInterval });
};

const handleTabSelect = (index: string) => {
  activeTab.value = index;
};
watch(activeTab, (tab) => {
  log.info("Settings tab changed", { tab });
});

watch(
  visible,
  (open) => {
    log.info("Settings dialog visibility changed", { open });
    if (open) {
      activeTab.value = "general";
      void loadChangelog();
    }
  },
  { immediate: true },
);

const openOfficial = () => {
  if (!officialUrl) return;
  void openExternal(officialUrl).catch((error) => {
    log.error("Failed to open official URL", error);
    ElMessage.error(errorMessage(error));
  });
};

const feedbackVisible = ref(false);
const feedbackText = ref("");
const feedbackFiles = ref<UploadUserFile[]>([]);
const openFeedback = () => {
  feedbackVisible.value = true;
  log.info("Feedback dialog opened");
};

const submitFeedback = () => {
  const text = feedbackText.value.trim();
  if (!text) {
    ElMessage.warning(t("settings.about.feedback.placeholder"));
    return;
  }
  const title = text.split(/\r?\n/)[0].slice(0, 80);
  const draft = new URLSearchParams({ title, body: text });
  void openRepository(`/issues/new?${draft.toString()}`)
    .then(() => {
      log.info("Feedback issue opened", { files: feedbackFiles.value.length });
      feedbackVisible.value = false;
    })
    .catch((error) => {
      log.error("Failed to open feedback issue", error);
      ElMessage.error(errorMessage(error));
    });
};

const resetDefaults = async () => {
  try {
    await ElMessageBox.confirm(t("settings.resetConfirmMessage"), t("settings.resetConfirmTitle"), {
      type: "warning",
      confirmButtonText: t("settings.resetConfirmButton"),
      cancelButtonText: t("common.cancel"),
    });
  } catch {
    return;
  }
  preference.value = "system";
  accentColor.value = defaultAccent;
  fontSize.value = defaultFontSize;
  localeStore.setLocale(defaultLocale);
  notifications.value = true;
  updater.autoUpdate = true;
  updater.updateInterval = "6h";
  log.info("Settings reset to defaults");
  ElMessage.success(t("settings.resetSuccess"));
};

onUnmounted(() => {
  stopCountdown();
});
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="t('settings.title')"
    width="min(760px, calc(100vw - 32px))"
    align-center
    append-to-body
  >
    <div class="settings-layout">
      <el-menu :default-active="activeTab" class="settings-menu" @select="handleTabSelect">
        <el-menu-item index="general">
          <el-icon><Setting /></el-icon>
          <template #title>{{ t("settings.tabs.general") }}</template>
        </el-menu-item>
        <el-menu-item index="about">
          <el-icon><InfoFilled /></el-icon>
          <template #title>{{ t("settings.tabs.about") }}</template>
        </el-menu-item>
      </el-menu>
      <div class="settings-content">
        <div v-show="activeTab === 'general'" class="settings-pane">
          <h4 class="setting-group-title">{{ t("settings.appearance") }}</h4>
          <div class="setting-row">
            <span class="setting-label">{{ t("settings.language") }}</span>
            <el-select v-model="locale" class="setting-select" :aria-label="t('settings.language')">
              <el-option v-for="item in localeOptions" :key="item.value" :label="item.label" :value="item.value" />
            </el-select>
          </div>
          <div class="setting-row">
            <span class="setting-label">{{ t("settings.theme") }}</span>
            <el-segmented v-model="preference" :options="themeOptions">
              <template #default="{ item }">
                <div class="theme-option" :title="item.label" :aria-label="item.label">
                  <el-icon>
                    <Monitor v-if="item.value === 'system'" />
                    <Sunny v-else-if="item.value === 'light'" />
                    <Moon v-else />
                  </el-icon>
                  <span>{{ item.label }}</span>
                </div>
              </template>
            </el-segmented>
          </div>
          <div class="setting-row">
            <span class="setting-label">{{ t("settings.accentColor") }}</span>
            <div class="accent-swatches">
              <button
                v-for="color in accentColors"
                :key="color"
                type="button"
                class="accent-swatch"
                :class="{ 'is-active': accentColor === color }"
                :style="{ '--swatch-color': color }"
                :aria-label="t('settings.accentColorLabel', { color })"
                :title="color"
                @click="accentColor = color"
              />
              <span
                class="accent-custom-picker"
                :class="{ 'is-custom': !accentColors.includes(accentColor) }"
                :style="{ '--swatch-color': accentColor }"
              >
                <el-color-picker
                  v-model="accentColor"
                  :predefine="accentColors"
                  :clearable="false"
                  size="small"
                  :aria-label="t('settings.customAccent')"
                  :title="t('settings.customAccent')"
                />
              </span>
            </div>
          </div>
          <div class="setting-row">
            <span class="setting-label">{{ t("settings.fontSize") }}</span>
            <div class="font-size-control">
              <el-slider
                v-model="fontSize"
                :min="12"
                :max="18"
                :step="1"
                :show-tooltip="false"
                class="font-size-slider"
                :aria-label="t('settings.fontSize')"
              />
              <span class="font-size-value">{{ fontSize }} px</span>
            </div>
          </div>
          <div class="setting-row">
            <span class="setting-label">{{ t("settings.notification") }}</span>
            <el-switch v-model="notifications" :aria-label="t('settings.notification')" />
          </div>
          <div class="settings-reset">
            <el-button :icon="RefreshLeft" @click="resetDefaults">{{ t("settings.reset") }}</el-button>
          </div>
        </div>
        <div v-show="activeTab === 'about'" class="settings-pane settings-pane--about">
          <div class="about-header">
            <el-image src="/logo.png" class="about-logo" />
            <div class="about-meta">
              <strong>{{ appName }}</strong>
              <span>
                {{ t("settings.about.version", { version: pkg.version }) }}
                <template v-if="platform"> · {{ platform }} {{ arch }}</template>
              </span>
            </div>
            <div class="about-actions">
              <el-button type="primary" plain :icon="Document" @click="openChangelog">
                {{ t("settings.about.changelog") }}
              </el-button>
              <el-button
                :type="isRestartReady ? 'success' : 'primary'"
                plain
                :icon="isRestartReady ? SwitchButton : isDownloadReady ? Download : Refresh"
                :loading="phase === 'checking'"
                :disabled="isUpdateBusy"
                @click="handleUpdateButton"
              >
                {{
                  isRestartReady
                    ? t("settings.about.restartNow")
                    : isDownloadReady
                      ? t("settings.about.downloadNow")
                      : t("settings.about.checkUpdate")
                }}
              </el-button>
            </div>
          </div>

          <div v-if="statusText" class="update-status" :class="{ 'is-error': Boolean(updateError) }" role="status">
            <span class="update-status__text">{{ statusText }}</span>
            <el-progress
              v-if="isDownloading"
              :percentage="downloadPercent"
              :stroke-width="6"
              :show-text="false"
              class="update-progress"
            />
          </div>

          <section class="about-section">
            <div class="setting-row">
              <span class="setting-label">{{ t("settings.about.autoUpdate") }}</span>
              <el-switch
                v-model="autoUpdate"
                :aria-label="t('settings.about.autoUpdate')"
                @change="handleAutoUpdateChange"
              />
            </div>
            <div class="setting-row">
              <span class="setting-label">{{ t("settings.about.updateInterval") }}</span>
              <el-segmented
                v-model="updateInterval"
                :options="updateIntervalOptions"
                @change="handleUpdateIntervalChange"
              />
            </div>
            <div v-if="officialUrl" class="setting-row">
              <span class="setting-label">{{ t("settings.about.officialUrl") }}</span>
              <el-link type="primary" :href="officialUrl" class="official-link" @click.prevent="openOfficial">
                <el-icon><Link /></el-icon>{{ officialUrl }}
              </el-link>
            </div>
          </section>

          <section class="about-section">
            <div class="setting-row">
              <div class="setting-row__info">
                <span class="setting-label">{{ t("settings.about.feedback.title") }}</span>
                <p class="setting-desc">{{ t("settings.about.feedback.description") }}</p>
              </div>
              <el-button type="primary" plain :icon="Promotion" @click="openFeedback">
                {{ t("settings.about.feedback.submit") }}
              </el-button>
            </div>
          </section>

          <el-dialog
            v-model="changelogVisible"
            :title="t('settings.about.changelog')"
            width="min(560px, calc(100vw - 32px))"
            align-center
            append-to-body
          >
            <el-scrollbar max-height="360px">
              <div v-if="changelogLoading" class="changelog-empty">{{ t("settings.about.changelogLoading") }}</div>
              <div v-else-if="changelog.length" class="changelog-list">
                <div v-for="release in changelog" :key="release.version" class="changelog">
                  <div class="changelog__head">
                    <strong>v{{ release.version }}</strong>
                    <span>{{ release.date }}</span>
                  </div>
                  <ul v-if="release.items.length">
                    <li v-for="(item, index) in release.items" :key="`${release.version}-${index}`">{{ item }}</li>
                  </ul>
                </div>
              </div>
              <div v-else class="changelog-empty">{{ t("settings.about.changelogEmpty") }}</div>
            </el-scrollbar>
          </el-dialog>

          <el-dialog
            v-model="feedbackVisible"
            :title="t('settings.about.feedback.dialogTitle')"
            width="min(520px, calc(100vw - 32px))"
            align-center
            append-to-body
            :close-on-click-modal="false"
          >
            <div class="feedback-form">
              <el-input
                v-model="feedbackText"
                type="textarea"
                :rows="5"
                resize="none"
                :placeholder="t('settings.about.feedback.placeholder')"
              />
              <el-upload
                v-model:file-list="feedbackFiles"
                action="#"
                :auto-upload="false"
                list-type="picture-card"
                accept="image/*"
                :limit="4"
                class="feedback-upload"
              >
                <el-icon><Plus /></el-icon>
                <template #tip>
                  <div class="feedback-tip">{{ t("settings.about.feedback.uploadTip") }}</div>
                </template>
              </el-upload>
            </div>
            <template #footer>
              <el-button @click="feedbackVisible = false">{{ t("settings.about.feedback.cancel") }}</el-button>
              <el-button type="primary" :icon="Promotion" @click="submitFeedback">
                {{ t("settings.about.feedback.submit") }}
              </el-button>
            </template>
          </el-dialog>
        </div>
      </div>
    </div>
  </el-dialog>
</template>

<style scoped>
.settings-layout {
  display: flex;
  gap: 20px;
  height: 560px;
  max-height: calc(100vh - 200px);
}

.settings-menu {
  background: transparent;
  border-right: 1px solid var(--el-border-color-light);
  flex: none;
  padding: 0 8px 0 0;
  width: 112px;
}

.settings-menu :deep(.el-menu-item) {
  height: 38px;
  line-height: 38px;
}

.settings-menu :deep(.el-menu-item.is-active) {
  background: var(--el-color-primary-light-9);
  border-radius: 4px;
}

.settings-content {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 0 6px 0 4px;
}

.settings-pane {
  padding-right: 2px;
}

.settings-pane--about {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.setting-group-title {
  color: var(--el-text-color-secondary);
  font-size: calc(12px * var(--app-font-scale));
  font-weight: 500;
  margin: 18px 0 0;
}

.setting-group-title:first-child {
  margin-top: 0;
}

.setting-row {
  align-items: center;
  border-bottom: 1px solid var(--el-border-color-lighter);
  display: flex;
  gap: 24px;
  justify-content: space-between;
  min-height: 54px;
  padding: 10px 0;
}

.setting-row:last-child {
  border-bottom: 0;
}

.setting-label {
  color: var(--el-text-color-primary);
  font-size: calc(14px * var(--app-font-scale));
}

.setting-row__info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.setting-desc {
  color: var(--el-text-color-secondary);
  font-size: calc(12px * var(--app-font-scale));
  margin: 0;
}

.setting-select {
  width: 140px;
}

.theme-option {
  align-items: center;
  display: flex;
  gap: 6px;
}

.accent-swatches {
  align-items: center;
  display: flex;
  gap: 12px;
}

.accent-swatch,
.accent-custom-picker {
  --swatch-color: transparent;
}

.accent-swatch {
  background: var(--swatch-color);
  border: 0;
  border-radius: 50%;
  cursor: pointer;
  height: 24px;
  padding: 0;
  transition: box-shadow var(--el-transition-duration);
  width: 24px;
}

.accent-swatch:hover {
  filter: brightness(1.1);
}

.accent-swatch:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 4px;
}

.accent-swatch.is-active {
  box-shadow: 0 0 0 2px var(--el-bg-color), 0 0 0 4px var(--swatch-color);
}

.accent-custom-picker {
  align-items: center;
  display: inline-flex;
}

.accent-custom-picker :deep(.el-color-picker__icon) {
  display: none;
}

.accent-custom-picker :deep(.el-color-picker__trigger) {
  border-radius: 50%;
  padding: 0;
}

.accent-custom-picker :deep(.el-color-picker__color) {
  border: 0;
  border-radius: 50%;
}

.accent-custom-picker:not(.is-custom) :deep(.el-color-picker__color) {
  display: none;
}

.accent-custom-picker:not(.is-custom) :deep(.el-color-picker__trigger)::after {
  background:
    linear-gradient(var(--el-text-color-secondary), var(--el-text-color-secondary)) center / 12px 1px no-repeat,
    linear-gradient(var(--el-text-color-secondary), var(--el-text-color-secondary)) center / 1px 12px no-repeat;
  content: "";
  height: 12px;
  width: 12px;
}

.accent-custom-picker.is-custom :deep(.el-color-picker__trigger) {
  border-color: transparent;
  box-shadow: 0 0 0 2px var(--el-bg-color), 0 0 0 4px var(--swatch-color);
}

.font-size-control {
  align-items: center;
  display: flex;
  gap: 12px;
}

.font-size-slider {
  width: 180px;
}

.font-size-value {
  color: var(--el-text-color-secondary);
  font-size: calc(13px * var(--app-font-scale));
  min-width: 42px;
  text-align: right;
}

.about-header {
  align-items: center;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  display: flex;
  gap: 14px;
  padding: 14px 16px;
}

.about-logo {
  border-radius: 10px;
  flex: none;
  height: 52px;
  width: 52px;
}

.about-meta {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.about-meta strong {
  font-size: calc(16px * var(--app-font-scale));
}

.about-meta span {
  color: var(--el-text-color-secondary);
  font-size: calc(12px * var(--app-font-scale));
}

.about-actions {
  display: flex;
  flex: none;
  gap: 8px;
}

.about-section {
  display: flex;
  flex-direction: column;
}

.update-status {
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 16px;
}

.update-status__text {
  color: var(--el-text-color-regular);
  font-size: calc(13px * var(--app-font-scale));
}

.update-status.is-error .update-status__text {
  color: var(--el-color-danger);
}

.update-progress {
  width: 100%;
}

.changelog-empty {
  color: var(--el-text-color-secondary);
  font-size: calc(13px * var(--app-font-scale));
  padding: 12px 16px;
}

.feedback-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.changelog-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 6px;
}

.changelog {
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  padding: 12px 16px;
}

.changelog__head {
  align-items: center;
  display: flex;
  gap: 8px;
  margin-bottom: 8px;
}

.changelog__head strong {
  font-size: calc(14px * var(--app-font-scale));
}

.changelog__head span {
  color: var(--el-text-color-secondary);
  font-size: calc(12px * var(--app-font-scale));
}

.changelog ul {
  color: var(--el-text-color-regular);
  font-size: calc(13px * var(--app-font-scale));
  margin: 0;
  padding-left: 18px;
}

.changelog li + li {
  margin-top: 4px;
}

.official-link :deep(.el-link__inner) {
  align-items: center;
  display: inline-flex;
  gap: 6px;
}

.settings-reset {
  display: flex;
  justify-content: flex-end;
  padding: 16px 0 4px;
}

.feedback-upload :deep(.el-upload),
.feedback-upload :deep(.el-upload-list) {
  --el-upload-picture-card-size: 76px;
}

.feedback-tip {
  color: var(--el-text-color-secondary);
  font-size: calc(12px * var(--app-font-scale));
}
</style>
