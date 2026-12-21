ALTER TABLE "events" ADD COLUMN "idempotency_key" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "events_creation_unique" ON "events" USING btree ("created_by","idempotency_key") WHERE "events"."update_for" IS NULL AND "events"."idempotency_key" IS NOT NULL;
