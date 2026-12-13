import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const clientRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: clientRoot,
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 4192,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4193",
        changeOrigin: false,
      },
    },
  },
  preview: { host: "127.0.0.1", port: 4192, strictPort: true },
  build: { outDir: "dist", emptyOutDir: true },
});
