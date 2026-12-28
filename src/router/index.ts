import { createRouter, createWebHashHistory } from "vue-router";
import { useAccessStore } from "../stores/access";

export const demos = [
  { path: "/demos/serial-tcp-demo", title: "serialTcp", icon: "o_link", component: () => import("../views/demos/TransportView.vue") },
  { path: "/demos/websocket-demo", title: "websocket", icon: "o_chat_bubble_outline", component: () => import("../views/demos/WebSocketView.vue") },
  { path: "/demos/mqtt-demo", title: "mqtt", icon: "o_send", component: () => import("../views/demos/MqttView.vue") },
  { path: "/demos/sqlite-demo", title: "sqlite", icon: "o_storage", component: () => import("../views/demos/SqliteView.vue") },
] as const;

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: "/", alias: "/home", name: "home", component: () => import("../views/HomeView.vue"), meta: { title: "home" } },
    { path: "/demos", redirect: demos[0].path },
    ...demos.map((demo) => ({
      path: demo.path, name: demo.title, component: demo.component,
      meta: { title: demo.title, section: "demos", permission: demo.title },
    })),
    { path: "/:pathMatch(.*)*", component: () => import("../views/NotFoundView.vue"), meta: { title: "notFound" } },
  ],
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach((route) => {
  const permission = route.meta.permission;
  if (typeof permission === "string" && !useAccessStore().permits(permission)) return { name: "home" };
});
