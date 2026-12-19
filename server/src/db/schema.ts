import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  customType,
  foreignKey,
  geometry,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const images = pgTable("images", {
  id: uuid("id").defaultRandom().primaryKey(),
  mimeType: text("mime_type").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  original: bytea("original").notNull(),
  thumbnail: bytea("thumbnail").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type RuleTarget = {
  reference: string;
  targetType: string;
  field: string;
  eligible: string[];
  active: string;
  released: string;
  completed: string;
  exclusive: boolean;
  valueType?: "text" | "number" | "boolean";
};
export const eventRules = pgTable("event_rules", {
  id: uuid("id").defaultRandom().primaryKey(),
  version: uuid("version").defaultRandom().notNull(),
  name: text("name").notNull(),
  sourceType: text("source_type").notNull(),
  field: text("field").notNull(),
  active: text("active").notNull(),
  completed: text("completed").notNull(),
  targets: jsonb("targets").$type<RuleTarget[]>().notNull(),
  enabled: boolean("enabled").default(false).notNull(),
  updatedBy: text("updated_by").notNull(),
});
export const reservations = pgTable("event_reservations", {
  targetId: uuid("target_id")
    .primaryKey()
    .references(() => events.id),
  sourceId: uuid("source_id")
    .notNull()
    .references(() => events.id),
  ruleId: uuid("rule_id")
    .notNull()
    .references(() => eventRules.id),
  reference: text("reference").notNull(),
});
export const eventImages = pgTable(
  "event_images",
  {
    versionId: uuid("version_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    imageId: uuid("image_id")
      .notNull()
      .references(() => images.id),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.versionId, t.imageId] }),
    byImage: index("event_images_image_idx").on(t.imageId),
  }),
);

export const ruleAudit = pgTable("event_rule_audit", {
  versionId: uuid("version_id")
    .primaryKey()
    .references(() => events.id),
  ruleId: uuid("rule_id")
    .notNull()
    .references(() => eventRules.id),
  sourceVersion: uuid("source_version")
    .notNull()
    .references(() => events.id),
});
export const admiraltyReliabilityEnum = pgEnum("admiralty_reliability", [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
]);

export const admiraltyCredibilityEnum = pgEnum("admiralty_credibility", [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
]);

export const events = pgTable(
  "events",
  {
    /** Row identifier — unique per version. Use {@link eventId} for the logical event across its history. */
    id: uuid("id").primaryKey(),
    /**
     * Logical event identifier — stable across the event's full version history.
     * Equals {@link id} on the root row; inherited unchanged on every update.
     */
    eventId: uuid("event_id").notNull(),
    /**
     * Pointer to the previous version's {@link id}. `null` on the root row.
     * Unique — each version can be superseded at most once (linear history,
     * concurrent updates fail with a constraint violation).
     */
    updateFor: uuid("update_for").unique(),

    createdBy: text("created_by").notNull(),
    updatedBy: text("updated_by"),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    eventTime: timestamp("event_time", { withTimezone: true }),

    header: text("header").notNull(),

    /** General-purpose tags for events; used for filtering. */
    tags: text("tags").array(),

    /**
     * Domains of hybrid threats per the European Centre of Excellence for Countering
     * Hybrid Threats (Hybrid CoE, Helsinki) taxonomy — e.g. information, cyber,
     * military, economy, infrastructure, political, social, legal, intelligence,
     * diplomacy, administration, culture, space.
     * TODO: confirm Hybrid CoE (vs. NATO HUMINT CoE) is the intended source, and
     * pin down the exact controlled vocabulary used in this column.
     */
    hcoeDomains: text("hcoe_domains").array(),
    /**
     * Source reliability per NATO AJP-2.1 / STANAG 2511 (the "Admiralty Code"):
     * - `A` completely reliable
     * - `B` usually reliable
     * - `C` fairly reliable
     * - `D` not usually reliable
     * - `E` unreliable
     * - `F` reliability cannot be judged
     */
    admiraltyReliability: admiraltyReliabilityEnum("admiralty_reliability"),
    /**
     * Information credibility per NATO AJP-2.1 / STANAG 2511 (the "Admiralty Code").
     * NATO calls this "credibility"; column kept as `accuracy` for legacy reasons.
     * - `1` confirmed by other sources
     * - `2` probably true
     * - `3` possibly true
     * - `4` doubtful
     * - `5` improbable
     * - `6` truth cannot be judged
     */
    admiraltyAccuracy: admiraltyCredibilityEnum("admiralty_accuracy"),

    /** Free-text place name / description (not coordinates). */
    location: text("location"),
    /**
     * Coordinates as a PostGIS point in WGS84 (SRID 4326). Drizzle reads/writes
     * as `[lng, lat]` tuples; the API layer is responsible for `{ lat, lng }`
     * shape conversion at the boundary. Indexed with GiST for spatial queries.
     */
    locationPoint: geometry("location_point", {
      type: "point",
      mode: "tuple",
      srid: 4326,
    }),

    /** Input method / ingestion source for the event (e.g. "battlelog-api"). Future sink integrations will populate this. */
    inputSource: text("input_source"),
    /** URI back to the originating source (e.g. upstream feed URL, file ref). */
    sourceUri: text("source_uri"),

    /** Discriminator for {@link data}; also names the type definition for the whole event, so clients can expect specific fields. */
    type: text("type"),
    /** payload whose shape depends on {@link type}. */
    data: jsonb("data"),
    /** The command post's diary number, given once when the entry is made and kept by every later version. */
    diaryNumber: integer("diary_number"),
  },
  (t) => ({
    diaryNumberUnique: uniqueIndex("events_diary_number_unique")
      .on(t.diaryNumber)
      .where(sql`${t.updateFor} IS NULL`),
    idEventIdUnique: unique("events_id_event_id_unique").on(t.id, t.eventId),
    chainFk: foreignKey({
      columns: [t.updateFor, t.eventId],
      foreignColumns: [t.id, t.eventId],
      name: "events_chain_fk",
    }),
    rootCheck: check(
      "events_root_check",
      sql`${t.updateFor} IS NOT NULL OR ${t.eventId} = ${t.id}`,
    ),
    eventIdIdx: index("events_event_id_idx").on(t.eventId),
    eventTimeIdx: index("events_event_time_idx").on(t.eventTime),
    happenedIdIdx: index("events_happened_id_idx").on(
      sql`(COALESCE(${t.eventTime}, ${t.createdAt})) DESC`,
      sql`${t.id} DESC`,
    ),
    createdAtIdx: index("events_created_at_idx").on(t.createdAt),
    tagsIdx: index("events_tags_gin_idx").using("gin", t.tags),
    hcoeDomainsIdx: index("events_hcoe_domains_gin_idx").using("gin", t.hcoeDomains),
    typeIdx: index("events_type_idx").on(t.type),
    createdByIdx: index("events_created_by_idx").on(t.createdBy),
    locationPointIdx: index("events_location_point_gix").using("gist", t.locationPoint),
    takUidIdx: index("events_tak_uid_idx").on(sql`(${t.data} #>> '{tak,uid}')`),
  }),
);

/** The TAK item an event is linked to; indexed as `events_tak_uid_idx`, so query it exactly this way. */
export const takUidOf = sql`(${events.data} #>> '{tak,uid}')`;

export type EventRow = typeof events.$inferSelect;
export type EventInsert = typeof events.$inferInsert;

/** One durable replay position per committed event version. */
export const eventStream = pgTable("event_stream", {
  position: bigserial("position", { mode: "bigint" }).primaryKey(),
  eventRowId: uuid("event_row_id")
    .notNull()
    .unique()
    .references(() => events.id, { onDelete: "cascade" }),
});

export type StreamEvent = EventRow & { streamPosition: bigint };

export const rssFeeds = pgTable(
  "rss_feeds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    url: text("url").notNull().unique(),
    name: text("name"),
    publisherTitle: text("publisher_title"),
    enabled: boolean("enabled").default(true).notNull(),
    removed: boolean("removed").default(false).notNull(),
    nextPullAt: timestamp("next_pull_at", { withTimezone: true }).defaultNow().notNull(),
    leaseId: uuid("lease_id"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastError: text("last_error"),
    validatorUrl: text("validator_url"),
    etag: text("etag"),
    lastModified: text("last_modified"),
  },
  (t) => ({
    dueIdx: index("rss_feeds_due_idx")
      .on(t.nextPullAt)
      .where(sql`${t.enabled} AND NOT ${t.removed}`),
  }),
);
export type RssFeed = typeof rssFeeds.$inferSelect;

export const rssItems = pgTable(
  "rss_items",
  {
    feedId: uuid("feed_id")
      .notNull()
      .references(() => rssFeeds.id, { onDelete: "cascade" }),
    itemKey: text("item_key").notNull(),
    publisherTitle: text("publisher_title").notNull(),
    // The root row's id is the stable logical eventId. Older first-pull items are remembered without an event.
    eventId: uuid("event_id").references(() => events.id),
  },
  (t) => ({ pk: primaryKey({ columns: [t.feedId, t.itemKey] }) }),
);

/**
 * A widget instance on a dashboard: grid placement plus a type discriminator
 * and per-widget config. `type` and `config` are opaque to the server — the
 * web app's widget registry owns them and validates config on read, so new
 * widget types need no server deploy. The API validates structure only.
 */
export type DashboardWidget = {
  id: string;
  type: string;
  /** Optional to match zod's z.any() inference; the UI treats absent as {}. */
  config?: unknown;
  layout: { x: number; y: number; w: number; h: number };
};

export type DashboardTemplateEvent = {
  /** Widget that should receive the newly-created eventId when a template is used. */
  widgetId: string;
  header: string;
  type: string;
  tags?: string[];
  data?: unknown;
};

/** User-composable dashboards: a named grid of widgets. */
export const dashboards = pgTable(
  "dashboards",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    /** One line on what this board is for — the list shows it to tell near-identical names apart. */
    description: text("description"),
    /** Templates are dashboards on a shelf: instantiating copies name+widgets. */
    isTemplate: boolean("is_template").notNull().default(false),
    widgets: jsonb("widgets").$type<DashboardWidget[]>().notNull().default([]),
    templateEvents: jsonb("template_events")
      .$type<DashboardTemplateEvent[]>()
      .notNull()
      .default([]),
    /** Optimistic concurrency token: rewritten on every update; stale writers get 409. */
    version: text("version").notNull().default("0"),
    createdBy: text("created_by").notNull(),
    updatedBy: text("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    // Template names are the seeding upsert key — enforce at the DB so
    // concurrent boots can't double-seed (check-then-insert races otherwise).
    templateNameUnique: uniqueIndex("dashboards_template_name_unique")
      .on(t.name)
      .where(sql`${t.isTemplate}`),
  }),
);

export type DashboardRow = typeof dashboards.$inferSelect;
export type DashboardInsert = typeof dashboards.$inferInsert;

/**
 * Single-row store for auto-generated VAPID keys when PUSH_VAPID_* env vars are
 * omitted. Enforced to id = 1 so concurrent boots never mint competing keypairs.
 */
export const pushConfig = pgTable(
  "push_config",
  {
    id: integer("id").primaryKey().default(1),
    vapidPublicKey: text("vapid_public_key").notNull(),
    vapidPrivateKey: text("vapid_private_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    singletonCheck: check("push_config_singleton_check", sql`${t.id} = 1`),
  }),
);

/** Reserved for future event trigger filters; transport ignores it. */
export type PushPreferences = {
  muted?: boolean;
  tags?: string[];
  types?: string[];
};

/** Browser Web Push subscriptions owned by a verified callsign. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    callsign: text("callsign").notNull(),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    preferences: jsonb("preferences").$type<PushPreferences | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
    lastError: text("last_error"),
  },
  (t) => ({
    callsignIdx: index("push_subscriptions_callsign_idx").on(t.callsign),
  }),
);

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type PushSubscriptionInsert = typeof pushSubscriptions.$inferInsert;
