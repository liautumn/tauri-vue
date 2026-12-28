import { defineStore } from "pinia";

export const useAccessStore = defineStore("access", {
  state: () => ({ permissions: ["serialTcp", "websocket", "mqtt", "sqlite"] }),
  actions: {
    permits(permission: string) {
      return this.permissions.includes(permission);
    },
  },
});
