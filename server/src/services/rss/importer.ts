import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "../../db/client.ts";
import { type RssFeed, rssFeeds, rssItems } from "../../db/schema.ts";
import { logger } from "../../lib/logger.ts";
import { createEvent, updateEvent } from "../events/events.service.ts";
import { FeedReadError, type PullResult, readFeed, type RssItem } from "./reader.ts";

const IMPORTER = "rss-importer";
const nextPoll = sql`now() + interval '5 minutes'`;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const importItems = async (
  tx: Transaction,
  feed: RssFeed,
  title: string | null,
  items: RssItem[],
) => {
  // A stable sort preserves publisher order on ties. Insert oldest first because the log orders by ingestion id.
  const sorted = [...items].sort(
    (a, b) => (b.published?.getTime() ?? -Infinity) - (a.published?.getTime() ?? -Infinity),
  );
  const firstTen = feed.lastSuccessAt
    ? null
    : new Set(
        sorted
          .filter((item) => item.title)
          .slice(0, 10)
          .map((item) => item.key),
      );
  sorted.reverse();
  for (let offset = 0; offset < sorted.length; offset += 250) {
    const batch = sorted.slice(offset, offset + 250);
    const existing = await tx
      .select()
      .from(rssItems)
      .where(
        and(
          eq(rssItems.feedId, feed.id),
          inArray(
            rssItems.itemKey,
            batch.map((item) => item.key),
          ),
        ),
      );
    const seen = new Map(existing.map((item) => [item.itemKey, item]));
    const inserts: (typeof rssItems.$inferInsert)[] = [];
    for (const item of batch) {
      const previous = seen.get(item.key);
      if (previous) {
        if (previous.eventId && item.title && previous.publisherTitle !== item.title) {
          await updateEvent(previous.eventId, { header: item.title }, IMPORTER, undefined, tx);
          await tx
            .update(rssItems)
            .set({ publisherTitle: item.title })
            .where(and(eq(rssItems.feedId, feed.id), eq(rssItems.itemKey, item.key)));
        }
        continue;
      }
      if (!item.title && !firstTen) continue;
      let eventId: string | null = null;
      if (item.title && (!firstTen || firstTen.has(item.key))) {
        const event = await createEvent(
          {
            header: item.title,
            eventTime: item.published,
            sourceUri: item.link,
            type: "rss-news",
            inputSource: "rss",
            createdBy: IMPORTER,
            tags: [`rss-feed:${feed.id}`],
            data: { feedId: feed.id, feedTitle: title, feedUrl: feed.url },
          },
          tx,
        );
        eventId = event.eventId;
      }
      inserts.push({ feedId: feed.id, itemKey: item.key, publisherTitle: item.title, eventId });
    }
    if (inserts.length) await tx.insert(rssItems).values(inserts);
  }
};

const due = and(
  eq(rssFeeds.enabled, true),
  eq(rssFeeds.removed, false),
  lte(rssFeeds.nextPullAt, sql`now()`),
);

// The conditional UPDATE claims the feed across replicas. No database connection is held during HTTP.
export const pullFeed = async (
  id: string,
  read: typeof readFeed = readFeed,
  signal?: AbortSignal,
) => {
  const leaseId = randomUUID();
  const [feed] = await db
    .update(rssFeeds)
    .set({ leaseId, nextPullAt: sql`now() + interval '1 minute'` })
    .where(and(eq(rssFeeds.id, id), due))
    .returning();
  if (!feed) return;
  const owned = and(eq(rssFeeds.id, feed.id), eq(rssFeeds.leaseId, leaseId));
  try {
    const result: PullResult = await read(feed, signal);
    await db.transaction(async (tx) => {
      // Pausing, removing or re-claiming the feed invalidates this response.
      const [current] = await tx.select().from(rssFeeds).where(owned).for("update");
      if (!current) return;
      if (!result.unchanged) await importItems(tx, current, result.title, result.items);
      await tx
        .update(rssFeeds)
        .set({
          leaseId: null,
          nextPullAt: nextPoll,
          lastCheckedAt: sql`now()`,
          lastSuccessAt: sql`now()`,
          lastError: null,
          etag: result.etag,
          lastModified: result.lastModified,
          validatorUrl: result.validatorUrl,
          ...(!result.unchanged && { publisherTitle: result.title }),
        })
        .where(owned);
    });
  } catch (error) {
    if (signal?.aborted) {
      await db
        .update(rssFeeds)
        .set({ leaseId: null, nextPullAt: sql`now()` })
        .where(owned);
      return;
    }
    if (!(error instanceof FeedReadError))
      logger.error({ err: error, feedId: feed.id }, "RSS import failed");
    const message =
      error instanceof FeedReadError
        ? error.message
        : "Could not save this pull. Battlelog will retry.";
    await db
      .update(rssFeeds)
      .set({ leaseId: null, nextPullAt: nextPoll, lastCheckedAt: sql`now()`, lastError: message })
      .where(owned);
  }
};

export const startRssPolling = () => {
  const stop = new AbortController();
  const work = async () => {
    while (!stop.signal.aborted) {
      try {
        const batch = await db
          .select({ id: rssFeeds.id })
          .from(rssFeeds)
          .where(due)
          .orderBy(asc(rssFeeds.nextPullAt))
          .limit(4);
        if (batch.length) {
          const results = await Promise.allSettled(
            batch.map(({ id }) => pullFeed(id, readFeed, stop.signal)),
          );
          for (const result of results) if (result.status === "rejected") throw result.reason;
          continue;
        }
      } catch (err) {
        logger.error({ err }, "RSS scheduler failed");
      }
      await delay(2000, undefined, { signal: stop.signal }).catch(() => undefined);
    }
  };
  const worker = work();
  return async () => {
    stop.abort();
    await worker;
  };
};
