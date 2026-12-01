CREATE TABLE IF NOT EXISTS "event_stream" (
  "position" bigserial PRIMARY KEY NOT NULL,
  "event_row_id" uuid NOT NULL,
  CONSTRAINT "event_stream_event_row_id_unique" UNIQUE("event_row_id")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "event_stream" ADD CONSTRAINT "event_stream_event_row_id_events_id_fk" FOREIGN KEY ("event_row_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
