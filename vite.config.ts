import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
// @ts-expect-error Node types are not installed for Vite's config.
import process from "node:process";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig(({ mode }) => {
  const isDebugBuild = mode === "test";

  return {
    plugins: [vue()],
    clearScreen: false,
    build: {
      sourcemap: isDebugBuild,
      minify: !isDebugBuild,
    },
    server: {
      port: 1420,
      strictPort: true,
      host: host || false,
      hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
      watch: { ignored: ["**/src-tauri/**"] },
    },
  };
});
