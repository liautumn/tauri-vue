import { defineStore } from "pinia";
import { ref, watch } from "vue";
import i18n from "../i18n";
import type { AppLocale } from "../config/app";
import { defaultLocale } from "../config/app";
import { createLogger } from "../utils/logger";

const log = createLogger("locale");

export const useLocaleStore = defineStore(
  "locale",
  () => {
    const locale = ref<AppLocale>(defaultLocale);

    function setLocale(newLocale: AppLocale) {
      locale.value = newLocale;
    }

    watch(
      locale,
      (newLocale) => {
        // @ts-ignore 用于忽略某些 i18n 版本下的类型问题
        i18n.global.locale.value = newLocale;
        document.documentElement.lang = newLocale;
        log.info("Locale changed", { locale: newLocale });
      },
      { immediate: true },
    );

    return {
      locale,
      setLocale,
    };
  },
  {
    persist: {
      key: "locale-store",
      storage: localStorage,
    },
  },
);
