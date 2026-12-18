CREATE TABLE IF NOT EXISTS "rss_feeds" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "url" text NOT NULL,
    "name" text,
    "publisher_title" text,
    "enabled" boolean DEFAULT true NOT NULL,
    "removed" boolean DEFAULT false NOT NULL,
    "next_pull_at" timestamp with time zone DEFAULT now() NOT NULL,
    "lease_id" uuid,
    "last_checked_at" timestamp with time zone,
    "last_success_at" timestamp with time zone,
    "last_error" text,
    "validator_url" text,
    "etag" text,
    "last_modified" text,
    CONSTRAINT "rss_feeds_url_unique" UNIQUE("url")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rss_items" (
    "feed_id" uuid NOT NULL,
    "item_key" text NOT NULL,
    "publisher_title" text NOT NULL,
    "event_id" uuid,
    CONSTRAINT "rss_items_feed_id_item_key_pk" PRIMARY KEY("feed_id","item_key")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "rss_items" ADD CONSTRAINT "rss_items_feed_id_rss_feeds_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."rss_feeds"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "rss_items" ADD CONSTRAINT "rss_items_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rss_feeds_due_idx" ON "rss_feeds" USING btree ("next_pull_at") WHERE "rss_feeds"."enabled" AND NOT "rss_feeds"."removed";
