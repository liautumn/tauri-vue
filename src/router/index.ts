import { createRouter, createWebHashHistory } from "vue-router";
import { unref } from "vue";
import { routes } from "./routes";
import { useUserStore } from "../stores/user";
import i18n from "../i18n";
import { createLogger } from "../utils/logger";

const log = createLogger("router");

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition) return savedPosition;
    return { left: 0, top: 0 };
  },
});

router.beforeEach((to) => {
  const titleKey = typeof to.meta?.title === "string" ? to.meta.title : "";
  document.title = titleKey ? i18n.global.t(titleKey) : "";

  const userStore = useUserStore();
  const requiresAuth = to.meta?.requiresAuth;
  const requiredPermissions = [
    ...(typeof to.meta?.permission === "string" ? [to.meta.permission] : []),
    ...(Array.isArray(to.meta?.permissions)
      ? to.meta.permissions.filter((code): code is string => typeof code === "string")
      : []),
  ];
  const token = unref(userStore.token);

  if (requiresAuth && !token) {
    log.warn("Route requires login, redirecting to home", { path: to.fullPath });
    return { name: "home" };
  }

  if (requiredPermissions.length) {
    const allowed = requiredPermissions.every((code) => userStore.hasPermission(code));
    if (!allowed) {
      log.warn("Route permission denied, redirecting to home", {
        path: to.fullPath,
        requiredPermissions,
      });
      return { name: "home" };
    }
  }
});

export default router;
