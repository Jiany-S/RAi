-- Apply after migrations, using the migration owner with role/grant privileges:
-- psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/citation-project-roles.sql
-- Separately grant this capability to the existing application LOGIN role:
-- GRANT rai_web_runtime TO your_application_login;
-- This script creates no login, password, default privileges or broad table grants.
BEGIN;

DO $rai_role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rai_web_runtime') THEN
    CREATE ROLE rai_web_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  ELSIF EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'rai_web_runtime'
      AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'RAI_WEB_RUNTIME_UNSAFE';
  END IF;
END
$rai_role$;

GRANT USAGE ON SCHEMA public, drizzle TO rai_web_runtime;
GRANT SELECT ON TABLE drizzle.__drizzle_migrations TO rai_web_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.users,
  public.user_identities,
  public.browser_sessions,
  public.login_transactions,
  public.mcp_authorizations,
  public.citation_projects,
  public.citation_assets,
  public.citation_document_snapshots,
  public.citation_import_operations,
  public.citation_import_keys,
  public.citation_review_checkpoints,
  public.citation_supporting_papers,
  public.citation_chat_reviews
TO rai_web_runtime;

-- Preserve pre-existing legitimate grants, including proof SELECT/UPDATE.
-- No human_review_proofs INSERT or queue/provider privileges are added here.
COMMIT;
