import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react({ babel: { plugins: ["babel-plugin-react-compiler"] } }),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        id: "/",
        name: "BattleLog",
        short_name: "BattleLog",
        description: "Event log for situational awareness",
        start_url: "/",
        display: "standalone",
        background_color: "#111418",
        theme_color: "#111418",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,mjs,css,html,svg,png,woff2}"],
        // Chat needs the network anyway; don't make every install download the Matrix SDK.
        // The lazy-loaded spreadsheet editor stays out of the app shell too.
        globIgnores: ["**/matrix-*.js", "assets/univer-*.{js,css}"],
        // The tactical graphics renderer (C5Ren, 7.4 MB) must work offline like the map.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/(api|uploads|rmapi|healthz|openapi\.json)/],
        // Map tiles seen once stay available offline; "Save this area" fills the same cache.
        runtimeCaching: [
          {
            // Map tiles only: MapLibre fetches them cross-origin, without credentials, asking
            // for image/*. TAK's own files (photos, packages) and our uploads carry the user's
            // credentials and must never outlive the session in a cache.
            urlPattern: ({ request, url, sameOrigin }) =>
              !sameOrigin &&
              request.mode === "cors" &&
              request.credentials !== "include" &&
              !url.pathname.startsWith("/Marti/") &&
              !!request.headers.get("accept")?.startsWith("image/"),
            handler: "CacheFirst",
            options: {
              cacheName: "map-tiles",
              expiration: {
                maxEntries: 20_000,
                maxAgeSeconds: 60 * 60 * 24 * 60,
                purgeOnQuotaError: true,
              },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          return id.includes("/node_modules/@univerjs/") ? "univer" : undefined;
        },
      },
    },
  },
  // Pre-bundling moves the package into .vite/deps and breaks its
  // `new URL("./pkg/…wasm", import.meta.url)` lookup in dev.
  // MapLibre likewise loads its worker from a URL next to its own module.
  optimizeDeps: { exclude: ["@matrix-org/matrix-sdk-crypto-wasm", "maplibre-gl"] },
  server: {
    // Dev: vite serves the SPA, the Hono server owns /api (incl. SSE).
    proxy: { "/api": "http://localhost:3000" },
  },
});
