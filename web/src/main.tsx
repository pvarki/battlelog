import "@mantine/core/styles.css";
import "@mantine/dates/styles.css";
import "@mantine/notifications/styles.css";
import "@mantine/spotlight/styles.css";
import "react-grid-layout/css/styles.css";
import "@fontsource-variable/inter";
import "dayjs/locale/fi";
import "dayjs/locale/sv";
import "./global.css";
import "./print.css";
import { MantineProvider } from "@mantine/core";
import { DatesProvider } from "@mantine/dates";
import { Notifications } from "@mantine/notifications";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { language } from "./i18n/index.ts";
import { routerDefaults, routeTree } from "./routes.tsx";
import { cssVariablesResolver, theme } from "./theme.ts";

// Without importing the virtual module, autoUpdate installs the new service
// worker but never reloads open tabs — a wall display would run last month's
// build forever, and its purged old chunks would 404 on lazy widget loads.
// The reload is deliberate: config forms persist every keystroke to the
// server (see web/CLAUDE.md), so an unannounced reload loses nothing durable.
registerSW({ immediate: true });

// React's dev build records every render as a performance measure (~270k an hour on the
// map) and the browser keeps them all, so a long-open dev tab slows down until reloaded.
if (import.meta.env.DEV) setInterval(() => performance.clearMeasures(), 60_000);

const router = createRouter({ routeTree, ...routerDefaults });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("missing #root element");

createRoot(rootEl).render(
  <StrictMode>
    <MantineProvider
      theme={theme}
      forceColorScheme="dark"
      cssVariablesResolver={cssVariablesResolver}
    >
      <DatesProvider settings={{ locale: language }}>
        <Notifications position="bottom-right" />
        <RouterProvider router={router} />
      </DatesProvider>
    </MantineProvider>
  </StrictMode>,
);
