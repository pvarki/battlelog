import { createContext, useContext } from "react";
import type { Widget } from "../api.ts";

/**
 * The widgets of the dashboard being shown. A widget that refers to another
 * widget on the same dashboard (a table formula naming another table, for
 * instance) resolves that name here, so the reference survives a template fork
 * or an export: those give every widget a fresh event but keep its config.
 */
export const DashboardWidgetsContext = createContext<
  readonly Pick<Widget, "id" | "type" | "config">[]
>([]);

export const useDashboardWidgets = () => useContext(DashboardWidgetsContext);
