-- Apply only to a dedicated RAi staging database, as its migration owner, after migrations.
-- These are NOLOGIN capability roles. The operator creates separate login credentials
-- privately in the provider console and grants exactly one capability role to each.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='rai_web_runtime') THEN CREATE ROLE rai_web_runtime NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='rai_sync_runtime') THEN CREATE ROLE rai_sync_runtime NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='rai_review_runtime') THEN CREATE ROLE rai_review_runtime NOLOGIN; END IF;
END $$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO rai_web_runtime, rai_sync_runtime, rai_review_runtime;
GRANT USAGE ON SCHEMA drizzle TO rai_web_runtime, rai_sync_runtime;
GRANT SELECT ON drizzle.__drizzle_migrations TO rai_web_runtime, rai_sync_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO rai_web_runtime;
REVOKE ALL ON public.human_review_proofs FROM rai_web_runtime, rai_sync_runtime;
GRANT SELECT, UPDATE(consumed_at, decision_id) ON public.human_review_proofs TO rai_web_runtime;
GRANT SELECT ON public.users, public.projects, public.research_connections TO rai_sync_runtime;
-- Locking reads require UPDATE privilege. Only the immutable key is granted for row locks;
-- foreign keys prevent reassigning a referenced key. Status/ownership mutations are excluded.
GRANT UPDATE(id) ON public.users, public.projects TO rai_sync_runtime;
GRANT UPDATE(encrypted, revision, status, scopes, lease_id, lease_until, expires_at, updated_at)
  ON public.research_connections TO rai_sync_runtime;
DO $$ DECLARE item text; BEGIN
  FOREACH item IN ARRAY ARRAY['selected_documents','document_selections','sync_preferences','sync_attempts','sync_daily_budgets'] LOOP
    IF to_regclass('public.'||item) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO rai_sync_runtime',item);
    END IF;
  END LOOP;
  IF to_regclass('public.selected_document_versions') IS NOT NULL THEN
    REVOKE ALL ON public.selected_document_versions FROM rai_sync_runtime;
    GRANT SELECT,INSERT ON public.selected_document_versions TO rai_sync_runtime;
    -- Web deletes only through the controlled owned-source deletion transaction.
    REVOKE UPDATE ON public.selected_document_versions FROM rai_web_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='pgboss') THEN
    GRANT USAGE ON SCHEMA pgboss TO rai_sync_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pgboss TO rai_sync_runtime;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA pgboss TO rai_sync_runtime;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pgboss TO rai_sync_runtime;
  END IF;
END $$;
GRANT SELECT ON public.projects, public.reply_drafts, public.human_review_proofs TO rai_review_runtime;
GRANT UPDATE(id) ON public.projects, public.reply_drafts TO rai_review_runtime;
GRANT INSERT, DELETE ON public.human_review_proofs TO rai_review_runtime;
GRANT UPDATE(consumed_at, decision_id) ON public.human_review_proofs TO rai_review_runtime;
GRANT UPDATE(content, content_hash, status, decision_id, decided_at) ON public.reply_drafts TO rai_review_runtime;
COMMIT;
