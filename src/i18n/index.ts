import { createI18n } from "vue-i18n";
import { appMessages } from "./app";
import { demoMessages } from "./demos";
import { defaultLocale } from "../config/app";

const entries = Object.entries({ ...appMessages, ...demoMessages });
export const i18n = createI18n({
  legacy: false,
  locale: defaultLocale,
  fallbackLocale: "en-US",
  messages: {
    "zh-CN": Object.fromEntries(entries.map(([key, text]) => [key, text[0]])),
    "en-US": Object.fromEntries(entries.map(([key, text]) => [key, text[1]])),
  },
});
