ALTER TABLE "events" ADD COLUMN "diary_number" integer;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "events_diary_number_unique" ON "events" USING btree ("diary_number") WHERE "events"."update_for" IS NULL;
