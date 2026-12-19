CREATE TABLE IF NOT EXISTS "push_config" (
    "id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
    "vapid_public_key" text NOT NULL,
    "vapid_private_key" text NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "push_config_singleton_check" CHECK ("push_config"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "push_subscriptions" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "callsign" text NOT NULL,
    "endpoint" text NOT NULL,
    "p256dh" text NOT NULL,
    "auth" text NOT NULL,
    "user_agent" text,
    "preferences" jsonb,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    "last_success_at" timestamp with time zone,
    "last_error_at" timestamp with time zone,
    "last_error" text,
    CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "push_subscriptions_callsign_idx" ON "push_subscriptions" USING btree ("callsign");
