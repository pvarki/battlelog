import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { userIdentity } from "../../middleware/user-identity.ts";
import {
  addFeed,
  editFeed,
  listFeeds,
  queuePull,
  removeFeed,
} from "../../services/rss/subscriptions.ts";
import { addFeedSchema, editFeedSchema, feedSchema, toApiFeed } from "./rss.apiSchema.ts";

const json = <T extends z.ZodTypeAny>(schema: T, description: string) => ({
  content: { "application/json": { schema } },
  description,
});
const error = z.object({ error: z.string() });
const write = userIdentity();
const writeErrors = {
  400: json(error, "Invalid input"),
  401: json(error, "Client certificate identity required"),
};
const missing = { 404: json(error, "Feed not found") };
const params = z.object({ id: z.string().uuid() });

export const rssRoutes = new OpenAPIHono({
  defaultHook: (result, c) => {
    if (!result.success)
      return c.json({ error: result.error.issues[0]?.message ?? "Invalid input" }, 400);
  },
})
  .openapi(
    createRoute({
      method: "get",
      path: "/rss-feeds",
      responses: { 200: json(z.array(feedSchema), "Shared subscriptions") },
    }),
    async (c) => c.json((await listFeeds()).map(toApiFeed), 200),
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/rss-feeds",
      middleware: write,
      request: { body: { ...json(addFeedSchema, "Feed to subscribe to"), required: true } },
      responses: {
        201: json(feedSchema, "Subscribed and queued for a pull"),
        ...writeErrors,
        409: json(error, "Already subscribed"),
      },
    }),
    async (c) => {
      const { url, name } = c.req.valid("json");
      const row = await addFeed(url, name || null);
      return row
        ? c.json(toApiFeed(row), 201)
        : c.json({ error: "This feed is already subscribed." }, 409);
    },
  )
  .openapi(
    createRoute({
      method: "patch",
      path: "/rss-feeds/{id}",
      middleware: write,
      request: {
        params,
        body: { ...json(editFeedSchema, "Subscription settings"), required: true },
      },
      responses: { 200: json(feedSchema, "Updated subscription"), ...writeErrors, ...missing },
    }),
    async (c) => {
      const row = await editFeed(c.req.valid("param").id, c.req.valid("json"));
      return row ? c.json(toApiFeed(row), 200) : c.json({ error: "Feed not found." }, 404);
    },
  )
  .openapi(
    createRoute({
      method: "delete",
      path: "/rss-feeds/{id}",
      middleware: write,
      request: { params },
      responses: { 204: { description: "Removed subscription" }, ...writeErrors, ...missing },
    }),
    async (c) => {
      const row = await removeFeed(c.req.valid("param").id);
      return row ? c.body(null, 204) : c.json({ error: "Feed not found." }, 404);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/rss-feeds/{id}/pull",
      middleware: write,
      request: { params },
      responses: {
        202: json(feedSchema, "Pull queued or already in progress"),
        ...writeErrors,
        ...missing,
        409: json(error, "Feed is paused"),
      },
    }),
    async (c) => {
      const row = await queuePull(c.req.valid("param").id);
      if (!row) return c.json({ error: "Feed not found." }, 404);
      if (!row.enabled) return c.json({ error: "Resume the feed before pulling it." }, 409);
      return c.json(toApiFeed(row), 202);
    },
  );

export type RssApi = typeof rssRoutes;
