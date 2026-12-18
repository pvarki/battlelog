import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../../db/client.ts";
import { rssFeeds } from "../../db/schema.ts";

const active = eq(rssFeeds.removed, false);
const now = sql`now()`;

export const listFeeds = () => db.select().from(rssFeeds).where(active).orderBy(asc(rssFeeds.url));

export const addFeed = async (url: string, name: string | null) => {
  const [feed] = await db
    .insert(rssFeeds)
    .values({ url, name })
    .onConflictDoUpdate({
      target: rssFeeds.url,
      setWhere: eq(rssFeeds.removed, true),
      set: { removed: false, enabled: true, name, leaseId: null, nextPullAt: now, lastError: null },
    })
    .returning();
  return feed;
};

export const editFeed = async (id: string, patch: { name?: string | null; enabled?: boolean }) => {
  const [feed] = await db
    .update(rssFeeds)
    .set({
      ...patch,
      ...(patch.enabled !== undefined && { leaseId: null, nextPullAt: now }),
    })
    .where(and(eq(rssFeeds.id, id), active))
    .returning();
  return feed;
};

export const removeFeed = async (id: string) => {
  const [feed] = await db
    .update(rssFeeds)
    .set({ removed: true, enabled: false, leaseId: null })
    .where(and(eq(rssFeeds.id, id), active))
    .returning({ id: rssFeeds.id });
  return feed;
};

export const queuePull = async (id: string) => {
  // An in-flight pull already satisfies this request. Leave its lease deadline intact.
  const [feed] = await db
    .update(rssFeeds)
    .set({
      nextPullAt: sql`CASE WHEN ${rssFeeds.enabled} AND ${rssFeeds.leaseId} IS NULL THEN now() ELSE ${rssFeeds.nextPullAt} END`,
    })
    .where(and(eq(rssFeeds.id, id), active))
    .returning();
  return feed;
};
