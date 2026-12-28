<script setup lang="ts">
import { computed, ref, watch, watchEffect } from "vue";
import { useQuasar, setCssVar } from "quasar";
import zhCN from "quasar/lang/zh-CN";
import enUS from "quasar/lang/en-US";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { demos } from "../router";
import { appName } from "../config/app";
import { desktop, recordActivity } from "../services/desktop";
import { useAccessStore } from "../stores/access";
import { useNotifications } from "../stores/notifications";
import { accentColors, updateIntervals, usePreferences } from "../stores/preferences";
import { useUpdater } from "../stores/updater";
import SettingsDialog from "../views/settings/SettingsDialog.vue";

const route = useRoute();
const { t, locale } = useI18n();
const q = useQuasar();
const { settings } = usePreferences();
const access = useAccessStore();
const notifications = useNotifications();
const updater = useUpdater();
const settingsOpen = ref(false);
const navigation = ref(true);
const mobile = computed(() => q.screen.width < 930);
const mini = computed(() => settings.mini && !mobile.value);
const menu = computed(() => demos.filter((demo) => access.permits(demo.title)));
const title = computed(() => t(String(route.meta.title ?? "home")));
watch(mobile, (compact) => { navigation.value = !compact; }, { immediate: true });

watchEffect(() => {
  q.dark.set(settings.theme === "system" ? "auto" : settings.theme === "dark");
  q.lang.set(settings.locale === "en-US" ? enUS : zhCN);
  locale.value = settings.locale;
  document.documentElement.lang = settings.locale;
  setCssVar("primary", /^#[0-9a-f]{6}$/i.test(settings.accent) ? settings.accent : accentColors[0]);
  document.documentElement.style.setProperty("--app-font-size", Math.min(18, Math.max(12, settings.fontSize)) + "px");
});

watch(title, (value) => {
  document.title = value + " · " + appName;
  if (desktop) void getCurrentWindow().setTitle(value).catch(() => undefined);
}, { immediate: true });
watch(() => route.name, () => { if (mobile.value) navigation.value = false; });
watch(() => [settings.autoUpdate, settings.updateInterval] as const, ([enabled, interval], _, cleanup) => {
  const minutes = updateIntervals[interval];
  if (!desktop || !enabled || !minutes) return;
  const first = window.setTimeout(updater.checkForUpdate, 2500);
  const timer = window.setInterval(updater.checkForUpdate, minutes * 60_000);
  cleanup(() => { clearTimeout(first); clearInterval(timer); });
}, { immediate: true });
watch(() => updater.phase, (phase) => {
  if (phase === "available" && updater.pending) {
    notifications.add(t("autoUpdate"), t("updateFound", { version: updater.pending.version }));
  }
});

function showSettings() {
  settingsOpen.value = true;
  recordActivity("settings", "opened");
}
</script>

<template>
  <q-layout view="lHh Lpr lFf" class="app-layout">
    <q-header bordered class="app-header">
      <q-toolbar>
        <q-btn v-if="mobile" flat round dense icon="o_menu" :aria-label="t('expand')" class="q-mr-sm" @click="navigation = !navigation" />
        <q-toolbar-title class="q-pl-none">
          <div class="app-muted" style="font-size: .86rem">{{ route.meta.section ? t(String(route.meta.section)) : t('workspace') }}</div>
          <div class="text-weight-bold" style="font-size: 1.16rem">{{ title }}</div>
        </q-toolbar-title>
        <q-btn flat round icon="o_notifications" :aria-label="t('notifications')">
          <q-badge v-if="notifications.unread" color="primary" floating rounded :label="notifications.unread" />
          <q-menu anchor="bottom right" self="top right" @show="notifications.unread = 0">
            <q-list style="width: 310px; max-height: 420px; overflow: auto">
              <q-item-label header>{{ t('notifications') }}</q-item-label>
              <q-item v-if="!notifications.items.length"><q-item-section class="app-muted">{{ t('noNotifications') }}</q-item-section></q-item>
              <q-item v-for="item in notifications.items" :key="item.time + item.title">
                <q-item-section>
                  <q-item-label>{{ item.title }}</q-item-label>
                  <q-item-label caption>{{ item.body }}</q-item-label>
                </q-item-section>
                <q-item-section side>{{ new Date(item.time).toLocaleTimeString(locale) }}</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
      </q-toolbar>
    </q-header>

    <q-drawer v-model="navigation" :width="208" :mini-width="62" :mini="mini" :breakpoint="929"
      :behavior="mobile ? 'mobile' : 'desktop'" bordered class="app-drawer">
      <div class="column no-wrap fit">
        <q-item class="app-brand items-center">
          <q-item-section avatar><q-avatar size="40px" square><img src="/logo.png" alt=""></q-avatar></q-item-section>
          <q-item-section v-if="!mini">
            <q-item-label><strong>{{ appName }}</strong></q-item-label>
            <q-item-label caption>{{ t('workspace') }}</q-item-label>
          </q-item-section>
        </q-item>
        <q-separator />
        <q-scroll-area class="col">
          <q-list class="app-nav q-pa-sm">
            <q-item exact to="/" :aria-label="t('home')">
              <q-item-section avatar><q-icon name="o_home" /></q-item-section>
              <q-item-section>{{ t('home') }}</q-item-section>
              <q-tooltip v-if="mini" anchor="center right" self="center left">{{ t('home') }}</q-tooltip>
            </q-item>
            <q-expansion-item v-if="menu.length && !mini" default-opened icon="o_bookmarks" :label="t('demos')">
              <q-item v-for="item in menu" :key="item.path" :to="item.path" class="q-pl-lg q-pr-sm">
                <q-item-section avatar><q-icon :name="item.icon" /></q-item-section>
                <q-item-section><q-item-label class="no-wrap">{{ t(item.title) }}</q-item-label></q-item-section>
              </q-item>
            </q-expansion-item>
            <template v-else>
              <q-item v-for="item in menu" :key="item.path" :to="item.path" :aria-label="t(item.title)">
                <q-item-section avatar><q-icon :name="item.icon" /></q-item-section>
                <q-tooltip anchor="center right" self="center left">{{ t(item.title) }}</q-tooltip>
              </q-item>
            </template>
          </q-list>
        </q-scroll-area>
        <q-separator />
        <q-toolbar class="drawer-actions justify-evenly q-pa-none">
          <q-btn flat dense no-caps icon="o_settings" :aria-label="t('settings')" :label="mini ? undefined : t('settings')" @click="showSettings" />
          <q-btn v-if="!mobile" flat dense no-caps :icon="mini ? 'o_menu_open' : 'o_menu'" :aria-label="t(mini ? 'expand' : 'collapse')"
            :label="mini ? undefined : t('collapse')" @click="settings.mini = !settings.mini" />
        </q-toolbar>
      </div>
    </q-drawer>

    <q-page-container>
      <router-view v-slot="{ Component }">
        <keep-alive><component :is="Component" /></keep-alive>
      </router-view>
    </q-page-container>
    <q-footer bordered class="app-footer">
      <q-toolbar class="justify-center"><span class="app-muted">tauri-vue ©2026 Created by autumn</span></q-toolbar>
    </q-footer>
    <SettingsDialog v-model="settingsOpen" />
  </q-layout>
</template>
