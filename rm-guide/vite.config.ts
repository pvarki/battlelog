import { federation } from "@module-federation/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "/ui/bl/",
  publicDir: "public-files",
  plugins: [
    federation({
      name: "bl-integration",
      filename: "remoteEntry.js",
      exposes: { "./remote-ui": "./src/App.tsx" },
      remotes: {},
      shared: {
        react: { requiredVersion: "18.3.1", singleton: true },
        i18next: { requiredVersion: "25.6.2", singleton: true },
        "react-i18next": { requiredVersion: "16.3.3", singleton: true },
      },
      runtime: "@module-federation/enhanced/runtime",
    }),
    react(),
  ],
  build: { target: "chrome89", emptyOutDir: true },
});
