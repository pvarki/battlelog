import { randomUUID } from "node:crypto";
import { arrayContains, eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.ts";
import { db, pool } from "../../db/client.ts";
import { events, rssFeeds } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { logger } from "../../lib/logger.ts";
import * as eventService from "../../services/events/events.service.ts";
import { pullFeed } from "../../services/rss/importer.ts";
import { FeedReadError, type PullResult, type RssItem } from "../../services/rss/reader.ts";
import { queuePull } from "../../services/rss/subscriptions.ts";
import type { EventResponse } from "../events/events.apiSchema.ts";
import { feedSchema } from "./rss.apiSchema.ts";

const dbUp = await checkDbUp("RSS subscriptions and event import");
const app = createApp();
const headers = { "content-type": "application/json", "x-clientcert-dn": "CN=rss-test" };
const feedIds = new Set<string>();
const request = (path: string, method: string, body?: unknown) =>
  app.request(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const subscribe = async (url = `https://news.example.org/${randomUUID()}`) => {
  const res = await request("/api/v1/rss-feeds", "POST", { url });
  expect(res.status).toBe(201);
  const row = feedSchema.parse(await res.json());
  feedIds.add(row.id);
  return row;
};
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const item = (n: number): RssItem => ({
  key: String(n),
  title: `Headline ${n}`,
  link: `https://news.example.org/article/${n}`,
  published: new Date(Date.UTC(2026, 0, n)),
});
const document = (url: string, items: RssItem[]): PullResult => ({
  unchanged: false,
  items,
  title: "News",
  validatorUrl: url,
  etag: '"one"',
  lastModified: null,
});
const history = async (id: string, all = true) => {
  const res = await app.request(`/api/v1/events?tags=rss-feed:${id}&includeHistory=${all}`);
  expect(res.status).toBe(200);
  return (await res.json()) as EventResponse[];
};

describe.runIf(dbUp)("RSS subscriptions and event import", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const id of feedIds) {
      await db.delete(rssFeeds).where(eq(rssFeeds.id, id));
      await db.delete(events).where(arrayContains(events.tags, [`rss-feed:${id}`]));
    }
    feedIds.clear();
  });
  afterAll(() => pool.end());

  it("publishes ten newest titled items, remembers the rest, and versions a corrected headline", async () => {
    const feed = await subscribe();
    const path = `/api/rss-feeds/${feed.id}`;
    const story = item(13);
    const first = [
      ...Array.from({ length: 12 }, (_, i) => item(i + 1)),
      story,
      { ...item(14), title: "" },
    ];
    await pullFeed(feed.id, async () => document(feed.url, first));
    const initial = await history(feed.id);
    expect(initial.map((row) => row.header)).toEqual(
      first
        .slice(3, 13)
        .reverse()
        .map((entry) => entry.title),
    );
    const newest = initial[0];
    if (!newest) throw new Error("Missing first headline");
    expect(newest).toMatchObject({
      type: "rss-news",
      inputSource: "rss",
      sourceUri: story.link,
      eventTime: story.published?.toISOString(),
      createdBy: "rss-importer",
    });

    expect((await request(`${path}/pull`, "POST")).status).toBe(202);
    await pullFeed(feed.id, async (source) => ({
      unchanged: true,
      etag: source.etag,
      lastModified: null,
      validatorUrl: source.url,
    }));
    await queuePull(feed.id);
    await pullFeed(feed.id, async () => document(feed.url, first));
    expect(await history(feed.id)).toHaveLength(10);

    const next = [...first, item(15)];
    next[12] = { ...story, title: "Publisher correction" };
    await queuePull(feed.id);
    await pullFeed(feed.id, async () => document(feed.url, next));
    const latest = await history(feed.id, false);
    expect(latest).toHaveLength(11);
    expect(latest.find((row) => row.header === "Publisher correction")?.eventId).toBe(
      newest.eventId,
    );
    expect((await eventService.getEvent(newest.eventId))?.updateFor).toBe(newest.id);
    expect(await history(feed.id)).toHaveLength(12);
    expect((await request(path, "DELETE")).status).toBe(204);
    expect(await history(feed.id, false)).toHaveLength(11);
    expect((await subscribe(feed.url)).id).toBe(feed.id);
    await pullFeed(feed.id, async () => document(feed.url, next));
    expect(await history(feed.id)).toHaveLength(12);
  });

  it("coalesces overlapping workers and discards a response when the feed is paused or removed", async () => {
    const feed = await subscribe();
    const path = `/api/v1/rss-feeds/${feed.id}`;
    const gate = deferred();
    const started = deferred();
    const read = vi.fn(async () => {
      started.resolve();
      await gate.promise;
      return document(feed.url, [item(1)]);
    });
    const inFlight = pullFeed(feed.id, read);
    await started.promise;
    await queuePull(feed.id);
    await pullFeed(feed.id, read);
    expect(read).toHaveBeenCalledTimes(1);
    expect((await request(path, "PATCH", { enabled: false })).status).toBe(200);
    expect((await request(`${path}/pull`, "POST")).status).toBe(409);
    gate.resolve();
    await inFlight;
    expect(await history(feed.id)).toHaveLength(0);

    expect((await request(path, "PATCH", { enabled: true })).status).toBe(200);
    await pullFeed(feed.id, async () => {
      expect((await request(path, "DELETE")).status).toBe(204);
      return document(feed.url, [item(1)]);
    });
    expect(await history(feed.id)).toHaveLength(0);
    expect((await request(`${path}/pull`, "POST")).status).toBe(404);
  });

  it("recovers a failed first pull and rolls back a partially written batch", async () => {
    const feed = await subscribe();
    await pullFeed(feed.id, async () => {
      throw new FeedReadError("Unavailable");
    });
    const subscriptions = await (await app.request("/api/rss-feeds")).json();
    expect(subscriptions).toContainEqual(
      expect.objectContaining({ id: feed.id, lastSuccessAt: null, lastError: "Unavailable" }),
    );
    await queuePull(feed.id);
    const original = eventService.createEvent;
    vi.spyOn(eventService, "createEvent")
      .mockImplementationOnce(original)
      .mockRejectedValueOnce(new Error("write interrupted"));
    vi.spyOn(logger, "error").mockImplementation(() => {});
    const entries = Array.from({ length: 12 }, (_, i) => item(i + 1));
    await pullFeed(feed.id, async () => document(feed.url, entries));
    expect(await history(feed.id)).toHaveLength(0);
    await queuePull(feed.id);
    await pullFeed(feed.id, async () => document(feed.url, entries));
    expect(await history(feed.id)).toHaveLength(10);
  });

  it("recovers an expired lease without letting a stale worker publish", async () => {
    const feed = await subscribe();
    const started = deferred();
    const finish = deferred();
    const stale = pullFeed(feed.id, async () => {
      started.resolve();
      await finish.promise;
      return document(feed.url, [item(1)]);
    });
    await started.promise;
    await db
      .update(rssFeeds)
      .set({ nextPullAt: new Date(0) })
      .where(eq(rssFeeds.id, feed.id));
    await pullFeed(feed.id, async () => document(feed.url, [item(2)]));
    finish.resolve();
    await stale;
    expect((await history(feed.id)).map((row) => row.header)).toEqual(["Headline 2"]);
    const [row] = await db.select().from(rssFeeds).where(eq(rssFeeds.id, feed.id));
    expect(row?.lastSuccessAt && row.nextPullAt.getTime() - row.lastSuccessAt.getTime()).toBe(
      300_000,
    );
  });

  it("uses a shared list, rejects duplicate URLs and keeps each feed's items distinct", async () => {
    const a = await subscribe();
    const b = await subscribe();
    expect((await request("/api/rss-feeds", "POST", { url: `${a.url}#fragment` })).status).toBe(
      409,
    );
    expect((await request("/api/rss-feeds", "POST", { url: "http://localhost/rss" })).status).toBe(
      400,
    );
    const renamed = await request(`/api/rss-feeds/${a.id}`, "PATCH", { name: "Wire" });
    expect(await renamed.json()).toMatchObject({ name: "Wire" });
    for (const feed of [a, b]) await pullFeed(feed.id, async () => document(feed.url, [item(1)]));
    expect((await history(a.id))[0]?.eventId).not.toEqual((await history(b.id))[0]?.eventId);
  });
});
