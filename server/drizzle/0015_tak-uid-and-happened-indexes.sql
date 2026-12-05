CREATE INDEX IF NOT EXISTS "events_happened_id_idx" ON "events" USING btree ((COALESCE("event_time", "created_at")) DESC,"id" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "events_tak_uid_idx" ON "events" USING btree (("data" #>> '{tak,uid}'));
