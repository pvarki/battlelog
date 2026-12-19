import type { DashboardsApi } from "@server/routes/dashboards/dashboards.routes.ts";
import type { EventsApi } from "@server/routes/events/events.routes.ts";
import type { PushApi } from "@server/routes/push/push.routes.ts";
import type { RssApi } from "@server/routes/rss/rss.routes.ts";
import { hc } from "hono/client";

export type { DashboardResponse, Widget } from "@server/routes/dashboards/dashboards.apiSchema.ts";
export type { EventResponse } from "@server/routes/events/events.apiSchema.ts";
export type {
  PushSubscriptionResponse,
  TestPushResponse,
} from "@server/routes/push/push.apiSchema.ts";
export type { FeedResponse } from "@server/routes/rss/rss.apiSchema.ts";

export const api = hc<EventsApi>("/api/v1");
export const dashboardsApi = hc<DashboardsApi>("/api/v1");
export const pushApi = hc<PushApi>("/api/v1").push;
export const rssApi = hc<RssApi>("/api/v1")["rss-feeds"];
