-- Server Prisma owns application authorization. Browser Data API roles must
-- never bypass those services. Scope this migration to GearPack tables only.
-- Existing invalid data stops deployment with a diagnostic; nothing is deleted.
BEGIN;
DO $preflight$
BEGIN
  IF EXISTS (SELECT 1 FROM public."TripGear" GROUP BY "tripId", "gearId" HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Duplicate TripGear(tripId, gearId) rows: inspect and reconcile explicitly before deploying database_security';
  END IF;
  IF EXISTS (SELECT 1 FROM public."GearItem" WHERE NOT ("weightGrams" IS NULL OR "weightGrams" >= 0)) THEN
    RAISE EXCEPTION 'Invalid existing rows for GearItem_weightGrams_nonnegative: inspect and repair explicitly before deploying database_security';
  END IF;
  IF EXISTS (SELECT 1 FROM public."TripGear" WHERE NOT ("quantity" > 0)) THEN
    RAISE EXCEPTION 'Invalid existing rows for TripGear_quantity_positive: inspect and repair explicitly before deploying database_security';
  END IF;
  IF EXISTS (SELECT 1 FROM public."Trip" WHERE NOT ("endDate" IS NULL OR "endDate" >= "startDate")) THEN
    RAISE EXCEPTION 'Invalid existing rows for Trip_dates_ordered: inspect and repair explicitly before deploying database_security';
  END IF;
  IF EXISTS (SELECT 1 FROM public."Trip" WHERE NOT ("distance" IS NULL OR ("distance" >= 0 AND "distance" < 'Infinity'::double precision))) THEN
    RAISE EXCEPTION 'Invalid existing rows for Trip_distance_nonnegative_finite: inspect and repair explicitly before deploying database_security';
  END IF;
  IF EXISTS (SELECT 1 FROM public."Trip" WHERE NOT ("elevationGain" IS NULL OR "elevationGain" >= 0)) THEN
    RAISE EXCEPTION 'Invalid existing rows for Trip_elevationGain_nonnegative: inspect and repair explicitly before deploying database_security';
  END IF;
  IF EXISTS (SELECT 1 FROM public."Trip" WHERE NOT ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90)) THEN
    RAISE EXCEPTION 'Invalid existing rows for Trip_latitude_bounds: inspect and repair explicitly before deploying database_security';
  END IF;
  IF EXISTS (SELECT 1 FROM public."Trip" WHERE NOT ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180)) THEN
    RAISE EXCEPTION 'Invalid existing rows for Trip_longitude_bounds: inspect and repair explicitly before deploying database_security';
  END IF;
END
$preflight$;

CREATE UNIQUE INDEX "TripGear_tripId_gearId_key" ON public."TripGear"("tripId", "gearId");
ALTER TABLE public."GearItem" ADD CONSTRAINT "GearItem_weightGrams_nonnegative" CHECK ("weightGrams" IS NULL OR "weightGrams" >= 0);
ALTER TABLE public."TripGear" ADD CONSTRAINT "TripGear_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE public."Trip" ADD CONSTRAINT "Trip_dates_ordered" CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE public."Trip" ADD CONSTRAINT "Trip_distance_nonnegative_finite" CHECK ("distance" IS NULL OR ("distance" >= 0 AND "distance" < 'Infinity'::double precision));
ALTER TABLE public."Trip" ADD CONSTRAINT "Trip_elevationGain_nonnegative" CHECK ("elevationGain" IS NULL OR "elevationGain" >= 0);
ALTER TABLE public."Trip" ADD CONSTRAINT "Trip_latitude_bounds" CHECK ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90);
ALTER TABLE public."Trip" ADD CONSTRAINT "Trip_longitude_bounds" CHECK ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180);

DO $security$
DECLARE
  app_table text;
  browser_role text;
BEGIN
  FOREACH app_table IN ARRAY ARRAY['User', 'Conversation', 'ConversationParticipant',
    'Message', 'Reaction', 'Friendship', 'Category', 'GearItem', 'Trip', 'Participant',
    'TripGear', 'Notification', 'Waitlist', 'Report', 'MarketplaceListing']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', app_table);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC', app_table);
    FOREACH browser_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = browser_role) THEN
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %I', app_table, browser_role);
      END IF;
    END LOOP;
  END LOOP;
  REVOKE ALL PRIVILEGES ON SEQUENCE public."Message_sequence_seq" FROM PUBLIC;
  FOREACH browser_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = browser_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON SEQUENCE public."Message_sequence_seq" FROM %I', browser_role);
    END IF;
  END LOOP;
END
$security$;
COMMIT;
