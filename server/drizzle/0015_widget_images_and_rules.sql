CREATE TABLE IF NOT EXISTS "event_rules" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "version" uuid DEFAULT gen_random_uuid() NOT NULL,
    "name" text NOT NULL,
    "source_type" text NOT NULL,
    "field" text NOT NULL,
    "active" text NOT NULL,
    "completed" text NOT NULL,
    "targets" jsonb NOT NULL,
    "enabled" boolean DEFAULT false NOT NULL,
    "updated_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "images" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "mime_type" text NOT NULL,
    "width" integer NOT NULL,
    "height" integer NOT NULL,
    "original" "bytea" NOT NULL,
    "thumbnail" "bytea" NOT NULL,
    "created_by" text NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "event_reservations" (
    "target_id" uuid PRIMARY KEY NOT NULL,
    "source_id" uuid NOT NULL,
    "rule_id" uuid NOT NULL,
    "reference" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "event_rule_audit" (
    "version_id" uuid PRIMARY KEY NOT NULL,
    "rule_id" uuid NOT NULL,
    "source_version" uuid NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "event_reservations" ADD CONSTRAINT "event_reservations_target_id_events_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "event_reservations" ADD CONSTRAINT "event_reservations_source_id_events_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "event_reservations" ADD CONSTRAINT "event_reservations_rule_id_event_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."event_rules"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "event_rule_audit" ADD CONSTRAINT "event_rule_audit_version_id_events_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "event_rule_audit" ADD CONSTRAINT "event_rule_audit_rule_id_event_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."event_rules"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "event_rule_audit" ADD CONSTRAINT "event_rule_audit_source_version_events_id_fk" FOREIGN KEY ("source_version") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
