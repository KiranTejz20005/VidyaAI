-- 0018_database_integrity_and_performance
--
-- Idempotent. Best-effort sections (pg_cron, Realtime publication, event
-- trigger) never abort the migration on databases that lack the feature.

-- 1. Foreign-key columns that had no covering index.
CREATE INDEX IF NOT EXISTS "Assessment_organizationId_idx" ON public."Assessment" ("organizationId");
CREATE INDEX IF NOT EXISTS "CoPoMapping_poId_idx" ON public."CoPoMapping" ("poId");
CREATE INDEX IF NOT EXISTS "ResourceReview_userId_idx" ON public."ResourceReview" ("userId");
CREATE INDEX IF NOT EXISTS "ThesisProposal_organizationId_idx" ON public."ThesisProposal" ("organizationId");

-- 2. Exact duplicate of "Message_conversationId_createdAt_idx" (same columns, same order).
DROP INDEX IF EXISTS public."Message_conversation_idx";

-- 3. organizationId columns that were plain text with no referential integrity.
--    Deleting an organization now removes its rows instead of orphaning them.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'GenerationJob', 'DigitalLibraryItem', 'CourseSyllabusUnit', 'AiFeedback',
    'RescheduleRequest', 'ProgramOutcome', 'CourseOutcome', 'ResearchPaper',
    'ThesisProposal', 'ResourceReview', 'FeedbackRegressionCase'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = t || '_organizationId_fkey'
        AND conrelid = format('public.%I', t)::regclass
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY ("organizationId") '
        'REFERENCES public."Organization" (id) ON DELETE CASCADE ON UPDATE CASCADE',
        t, t || '_organizationId_fkey'
      );
    END IF;
  END LOOP;
END $$;

-- 4. Semantic search (cosine, see rag/vector-search.service.ts) had no vector index.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS "KnowledgeChunk_vector_hnsw_idx" '
            'ON public."KnowledgeChunk" USING hnsw ("vector" vector_cosine_ops)';
  END IF;
END $$;

-- 5. The app does not use Supabase Realtime; stop broadcasting these tables.
DO $$
DECLARE r record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOR r IN
      SELECT schemaname, tablename FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
    LOOP
      BEGIN
        EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE %I.%I', r.schemaname, r.tablename);
      EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'cannot drop %.% from supabase_realtime: %', r.schemaname, r.tablename, SQLERRM;
      END;
    END LOOP;
  END IF;
END $$;

-- 6. Expired sessions/tokens were never purged (nothing ran the purge).
-- The function was originally created by hand outside migrations, so define it here
-- (idempotent) to keep fresh databases migratable.
CREATE OR REPLACE FUNCTION public.purge_expired_auth_data()
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM "RefreshToken" WHERE "expiresAt" < now();
  DELETE FROM "Session" WHERE "expiresAt" < now();
  DELETE FROM "EmailVerificationToken" WHERE "expiresAt" < now();
  DELETE FROM "PasswordResetToken" WHERE "expiresAt" < now();
END;
$$;
REVOKE ALL ON FUNCTION public.purge_expired_auth_data() FROM PUBLIC;

SELECT public.purge_expired_auth_data();

DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron unavailable, schedule the purge elsewhere: %', SQLERRM;
  END;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('purge-expired-auth-data', '17 3 * * *', 'SELECT public.purge_expired_auth_data()');
  END IF;
END $$;

-- 7. RLS identity: policies trusted a client-settable GUC (app.current_user_id), so any
--    connection able to SET it could impersonate any user, including a super admin.
--    Derive it from the verified JWT instead. (Only on Supabase, where auth.uid() exists.)
--    The public API roles currently have no table grants, so this is defence in depth.
DO $$
BEGIN
  IF to_regprocedure('auth.uid()') IS NOT NULL THEN
    EXECUTE $f$
      CREATE OR REPLACE FUNCTION public.current_app_user_id()
       RETURNS text
       LANGUAGE sql
       STABLE
       SET search_path = public, pg_temp
      AS $body$ SELECT NULLIF(auth.uid()::text, '') $body$
    $f$;
    EXECUTE 'REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC, anon, authenticated';
  END IF;
END $$;

-- 8. New tables created by future migrations get RLS automatically (deny by default).
CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = pg_catalog
AS $function$
DECLARE cmd record;
BEGIN
  FOR cmd IN
    SELECT * FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table', 'partitioned table')
      AND schema_name = 'public'
  LOOP
    BEGIN
      EXECUTE format('ALTER TABLE IF EXISTS %s ENABLE ROW LEVEL SECURITY', cmd.object_identity);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'rls_auto_enable: could not enable RLS on %: %', cmd.object_identity, SQLERRM;
    END;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_event_trigger WHERE evtname = 'ensure_rls') THEN
    BEGIN
      CREATE EVENT TRIGGER ensure_rls ON ddl_command_end
        WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
        EXECUTE FUNCTION public.rls_auto_enable();
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'event triggers not permitted here; new tables need RLS enabled manually: %', SQLERRM;
    END;
  END IF;
END $$;
