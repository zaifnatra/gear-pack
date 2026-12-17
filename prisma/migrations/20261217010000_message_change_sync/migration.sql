BEGIN;
CREATE TABLE public."ConversationMessageSync" (
  "conversationId" TEXT PRIMARY KEY REFERENCES public."Conversation"("id") ON DELETE CASCADE,
  "revision" BIGINT NOT NULL DEFAULT 0,
  "retainedThrough" BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE public."MessageChange" (
  "conversationId" TEXT NOT NULL REFERENCES public."Conversation"("id") ON DELETE CASCADE,
  "revision" BIGINT NOT NULL,
  "messageId" TEXT NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('CREATE', 'UPDATE', 'DELETE')),
  PRIMARY KEY ("conversationId", "revision")
);
-- Seed existing conversations. Initial snapshots begin at zero; existing messages
-- need no journal entries, and no content is copied into this journal.
INSERT INTO public."ConversationMessageSync" ("conversationId") SELECT "id" FROM public."Conversation";

CREATE FUNCTION public.gearpack_record_message_change(conversation_id TEXT, message_id TEXT, change_kind TEXT)
RETURNS VOID LANGUAGE plpgsql SET search_path = pg_catalog, public AS $fn$
DECLARE next_revision BIGINT;
BEGIN
  -- Cascades may run after the parent conversation or message is already gone.
  -- A deleted conversation has no readers and must not be recreated by a trigger.
  IF NOT EXISTS (SELECT 1 FROM public."Conversation" WHERE "id" = conversation_id) THEN RETURN; END IF;
  INSERT INTO public."ConversationMessageSync" AS sync ("conversationId", "revision", "retainedThrough")
    VALUES (conversation_id, 1, 0)
    ON CONFLICT ("conversationId") DO UPDATE SET "revision" = sync."revision" + 1,
      "retainedThrough" = GREATEST(sync."revision" + 1 - 2000, 0)
    RETURNING "revision" INTO next_revision;
  -- The sync-state row lock is held through commit. Revisions therefore follow
  -- commit order, unlike timestamps or a global PostgreSQL sequence.
  INSERT INTO public."MessageChange" ("conversationId", "revision", "messageId", "kind")
    VALUES (conversation_id, next_revision, message_id, change_kind);
  DELETE FROM public."MessageChange" WHERE "conversationId" = conversation_id AND "revision" <= next_revision - 2000;
END $fn$;

CREATE FUNCTION public.gearpack_message_changed() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.gearpack_record_message_change(OLD."conversationId", OLD."id", 'DELETE');
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW."content", NEW."deletedAt", NEW."replyToId", NEW."senderId", NEW."conversationId")
      IS NOT DISTINCT FROM ROW(OLD."content", OLD."deletedAt", OLD."replyToId", OLD."senderId", OLD."conversationId") THEN RETURN NEW; END IF;
    IF NEW."conversationId" <> OLD."conversationId" THEN
      PERFORM public.gearpack_record_message_change(OLD."conversationId", OLD."id", 'DELETE');
    END IF;
  END IF;
  PERFORM public.gearpack_record_message_change(NEW."conversationId", NEW."id", CASE WHEN TG_OP = 'INSERT' THEN 'CREATE' ELSE 'UPDATE' END);
  RETURN NEW;
END $fn$;
CREATE TRIGGER gearpack_message_changed AFTER INSERT OR UPDATE OR DELETE ON public."Message"
FOR EACH ROW EXECUTE FUNCTION public.gearpack_message_changed();

CREATE FUNCTION public.gearpack_reaction_changed() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $fn$
DECLARE message_id TEXT; conversation_id TEXT;
BEGIN
  message_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."messageId" ELSE NEW."messageId" END;
  SELECT "conversationId" INTO conversation_id FROM public."Message" WHERE "id" = message_id;
  IF conversation_id IS NOT NULL THEN PERFORM public.gearpack_record_message_change(conversation_id, message_id, 'UPDATE'); END IF;
  IF TG_OP = 'UPDATE' AND OLD."messageId" <> NEW."messageId" THEN
    SELECT "conversationId" INTO conversation_id FROM public."Message" WHERE "id" = OLD."messageId";
    IF conversation_id IS NOT NULL THEN PERFORM public.gearpack_record_message_change(conversation_id, OLD."messageId", 'UPDATE'); END IF;
  END IF;
  RETURN NULL;
END $fn$;
CREATE TRIGGER gearpack_reaction_changed AFTER INSERT OR UPDATE OR DELETE ON public."Reaction"
FOR EACH ROW EXECUTE FUNCTION public.gearpack_reaction_changed();

DO $security$
DECLARE app_table TEXT; browser_role TEXT;
BEGIN
  FOREACH app_table IN ARRAY ARRAY['ConversationMessageSync', 'MessageChange'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', app_table);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC', app_table);
    FOREACH browser_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = browser_role) THEN
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %I', app_table, browser_role);
      END IF;
    END LOOP;
  END LOOP;
END $security$;
REVOKE ALL ON FUNCTION public.gearpack_record_message_change(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gearpack_message_changed() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gearpack_reaction_changed() FROM PUBLIC;
COMMIT;
