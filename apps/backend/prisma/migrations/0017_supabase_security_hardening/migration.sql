-- 0017_supabase_security_hardening
--
-- The app talks to Postgres only through the backend (Prisma, owner role that
-- bypasses RLS) and uses supabase-js solely for auth sessions. Nothing needs
-- the `anon` / `authenticated` roles to touch application tables, so close
-- the PostgREST surface that Supabase exposes by default.
--
-- Idempotent: safe to re-run.

-- Supabase always has these roles; create them only on a plain Postgres so the
-- statements below do not fail there.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;

-- 1. Row Level Security on every public table (deny by default).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT c.relrowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.relname);
  END LOOP;
END $$;

-- 2. The public API roles get no direct table or sequence access.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

-- 3. Anyone could forge audit-log rows through this always-true policy.
DROP POLICY IF EXISTS "AuditLog: service can insert" ON public."AuditLog";

-- 4. Signup metadata is client-controlled: never let it choose a privileged role.
--    (Mirrors SELF_SERVICE_ROLES in the backend auth controller.)
CREATE OR REPLACE FUNCTION public.handle_new_supabase_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
BEGIN
  -- Only create app user if one doesn't already exist with this email
  INSERT INTO public."User" (
    "id", "email", "passwordHash", "firstName", "lastName", "role", "status",
    "hasCompletedOnboarding", "createdAt", "updatedAt"
  )
  VALUES (
    NEW.id::text,
    NEW.email,
    'supabase-auth-managed',
    COALESCE(NEW.raw_user_meta_data->>'firstName', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'lastName', ''),
    (CASE
       WHEN NEW.raw_user_meta_data->>'role' IN ('STUDENT', 'TEACHER')
         THEN NEW.raw_user_meta_data->>'role'
       ELSE 'TEACHER'
     END)::"SystemRole",
    'ACTIVE',
    FALSE,
    NOW(),
    NOW()
  )
  ON CONFLICT ("email") DO NOTHING;

  RETURN NEW;
END;
$function$;

-- 5. App-owned functions: pin search_path on SECURITY DEFINER ones and remove
--    the default PUBLIC/anon/authenticated EXECUTE grant. Extension-owned
--    functions (pgvector) are left untouched.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig, p.prosecdef AS definer
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e'
      )
  LOOP
    IF r.definer THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', r.sig);
    END IF;
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
  END LOOP;
END $$;
