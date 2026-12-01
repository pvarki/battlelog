-- Keep previously issued UUID cursors usable in their original replay order.
-- Hold off new inserts until both the backfill and its replacement trigger are installed.
LOCK TABLE public.events IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
INSERT INTO public.event_stream (event_row_id) SELECT id FROM public.events ORDER BY id;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notify_event_insert() RETURNS trigger AS $$
BEGIN
  -- Allocate positions at commit. Hold the lock through commit so a later
  -- position can never become visible while an earlier one is still pending.
  PERFORM pg_advisory_xact_lock('public.event_stream'::regclass::oid::bigint);
  INSERT INTO public.event_stream (event_row_id) SELECT id FROM public.events WHERE id = NEW.id;
  PERFORM pg_notify('events_new', NEW.id::text);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER events_notify ON public.events;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER events_notify AFTER INSERT ON public.events
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.notify_event_insert();
