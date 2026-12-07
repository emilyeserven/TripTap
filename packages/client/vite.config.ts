/// <reference types="vitest/config" />
import path from "node:path";

import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/**
 * The sub-path the app is served under, from the `BASE_URL` build setting (Docker build arg), in the
 * form Vite wants: `"/"` for the root, otherwise `"/triptap/"` whatever slashes were given. Vite bakes
 * it into every asset URL and exposes it as `import.meta.env.BASE_URL` (see `src/lib/base-path.ts`).
 * Mirrors `normalizeBasePath` in `packages/gateway/base-path.js`, which reads the same variable.
 */
function viteBase(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim().replace(/^\/+|\/+$/g, "");
  return trimmed ? `/${trimmed}/` : "/";
}

const base = viteBase(process.env.BASE_URL);
/** `base` as a RegExp source, for the service worker's navigation denylist. */
const baseRe = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export default defineConfig({
  base,
  plugins: [
    // The router plugin must run before the React plugin.
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
    }),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["favicon.ico", "favicon.svg", "apple-touch-icon-180x180.png"],
      manifest: {
        name: "TripTap",
        short_name: "TripTap",
        description: "Japanese language-learning workspace",
        start_url: base,
        scope: base,
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#171717",
        icons: [
          {
            src: "pwa-64x64.png",
            sizes: "64x64",
            type: "image/png",
          },
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "maskable-icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,ico,woff2}"],
        // Prompt-mode updates: the waiting worker skipWaitings on message; it must then claim the
        // open pages or `controllerchange` never fires and the update-triggered reload never runs.
        clientsClaim: true,
        skipWaiting: false,
        navigateFallback: `${base}index.html`,
        // The service worker must never serve the SPA shell for API or Swagger
        // routes — these are proxied to the middleware by the gateway.
        navigateFallbackDenylist: [new RegExp(`^${baseRe}api`), new RegExp(`^${baseRe}docs`)],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      // Under a sub-path the client calls `<base>api/...`; the middleware itself always lives at /api.
      [`${base}api`]: {
        target: "http://localhost:3001",
        rewrite: (path: string) => (base === "/" ? path : path.slice(base.length - 1)),
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    css: true,
    setupFiles: ["./src/test-utils/setup.ts"],
  },
});
