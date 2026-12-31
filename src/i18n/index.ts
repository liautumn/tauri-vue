import { createI18n } from "vue-i18n";
import { defaultLocale } from "../config/app";
import en from "./en";
import zh from "./zh";

export type { AppLocale } from "../config/app";

const i18n = createI18n({
  legacy: false,
  locale: defaultLocale,
  fallbackLocale: "en",
  messages: {
    en,
    zh,
  },
});

export default i18n;
