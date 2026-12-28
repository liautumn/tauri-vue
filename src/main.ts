import { createApp } from "vue";
import { createPinia } from "pinia";
import { Quasar, Dialog, Notify } from "quasar";
import materialOutlined from "quasar/icon-set/material-icons-outlined";
import "@quasar/extras/material-icons-outlined/material-icons-outlined.css";
import "quasar/dist/quasar.prod.css";
import "./styles/app.css";
import App from "./App.vue";
import { i18n } from "./i18n";
import { router } from "./router";

const app = createApp(App);
app.use(createPinia());
app.use(i18n);
app.use(Quasar, {
  plugins: { Dialog, Notify },
  iconSet: materialOutlined,
  config: { dark: "auto", brand: { primary: "#fa7517" } },
});
app.use(router);
await router.isReady();
app.mount("#app");
