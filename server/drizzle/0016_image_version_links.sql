CREATE TABLE IF NOT EXISTS "event_images" (
    "version_id" uuid NOT NULL,
    "image_id" uuid NOT NULL,
    CONSTRAINT "event_images_version_id_image_id_pk" PRIMARY KEY("version_id","image_id")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "event_images" ADD CONSTRAINT "event_images_version_id_events_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "event_images" ADD CONSTRAINT "event_images_image_id_images_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."images"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_images_image_idx" ON "event_images" USING btree ("image_id");
