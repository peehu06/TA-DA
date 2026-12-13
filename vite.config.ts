import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import app from "./package.json" with { type: "json" };
import process from "node:process";
import { portableApp } from "./web/pwa.ts";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), ...(mode === "web" ? [portableApp()] : [])],
  resolve: {
    extensions: [".mjs", ".mts", ".ts", ".tsx", ".js", ".jsx", ".json"],
  },
  ...(mode === "web" ? { base: "./", build: { outDir: "dist-web" } } : {}),
  define: { __APP_VERSION__: JSON.stringify(app.version) },
  test: {
    environment: "jsdom",
    pool: "threads",
    include: ["src/tests/**/*.test.ts", "src/tests/**/*.test.tsx"],
  },
  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,

  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,

    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
