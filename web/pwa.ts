import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

const icons = [
  ...[192, 512].map((size) => ({
    src: `icons/tada-${size}.png`,
    sizes: `${size}x${size}`,
    type: "image/png",
    purpose: "any",
  })),
  ...[192, 512].map((size) => ({
    src: `icons/tada-maskable-${size}.png`,
    sizes: `${size}x${size}`,
    type: "image/png",
    purpose: "maskable",
  })),
];

export function portableApp(): Plugin {
  return {
    name: "ta-da-portable-app",
    apply: "build",
    enforce: "post",
    transformIndexHtml() {
      return [
        {
          tag: "link",
          attrs: { rel: "manifest", href: "./manifest.webmanifest" },
        },
        {
          tag: "link",
          attrs: { rel: "apple-touch-icon", href: "./icons/tada-180.png" },
        },
      ];
    },
    generateBundle(_options, bundle) {
      const manifest = JSON.stringify({
        id: "./",
        start_url: "./",
        scope: "./",
        name: "TA-DA · Your Little Universe of Progress",
        short_name: "TA-DA",
        description: "Your shared workspace for tasks, focus, and learning.",
        display: "standalone",
        background_color: "#141323",
        theme_color: "#141323",
        icons,
      });
      const version = createHash("sha256").update(manifest);
      const files = new Set(["./", "./index.html", "./manifest.webmanifest"]);
      for (const [name, item] of Object.entries(bundle)) {
        files.add("./" + name);
        version.update(item.type === "asset" ? item.source : item.code);
      }
      for (const icon of icons) {
        const source = readFileSync(new URL(icon.src, import.meta.url));
        version.update(source);
        this.emitFile({ type: "asset", fileName: icon.src, source });
        files.add(`./${icon.src}`);
      }
      const touchIcon = readFileSync(
        new URL("icons/tada-180.png", import.meta.url),
      );
      version.update(touchIcon);
      this.emitFile({
        type: "asset",
        fileName: "icons/tada-180.png",
        source: touchIcon,
      });
      files.add("./icons/tada-180.png");
      const worker = readFileSync(
        new URL("worker.js", import.meta.url),
        "utf8",
      );
      version.update(worker);
      const config = {
        name: `tada-shell-${version.digest("hex").slice(0, 16)}`,
        files: [...files],
      };
      this.emitFile({
        type: "asset",
        fileName: "manifest.webmanifest",
        source: manifest,
      });
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: `const build = ${JSON.stringify(config)};\n${worker}`,
      });
    },
  };
}
