-- PROPOSAL ONLY. Not a migration; Jiany integrates after identity/connection review.
-- Requires PR #51 users and research_connections; main migrations 0000..0004.
-- Manual ZIP deliberately has NULL connection_id and epoch 0. This differs from
-- PR #52's connection-required DTO and requires explicit contract coordination.
-- Historical version content is retained; purge/backup policy is not invented here.

CREATE UNIQUE INDEX IF NOT EXISTS projects_owned_identity ON projects(owner_id,id);

CREATE TABLE selected_documents (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id),
  provider text NOT NULL CHECK(provider IN ('google_drive','overleaf','manual_zip')),
  connection_id uuid,
  provider_item_id text NOT NULL CHECK(length(provider_item_id) BETWEEN 1 AND 512),
  current_revision text,
  current_epoch integer NOT NULL DEFAULT 0 CHECK(current_epoch >= 0),
  available boolean NOT NULL DEFAULT false,
  UNIQUE(owner_id,id),
  UNIQUE NULLS NOT DISTINCT(owner_id,provider,connection_id,provider_item_id),
  FOREIGN KEY(owner_id,connection_id) REFERENCES research_connections(owner_id,id),
  CHECK((provider='manual_zip' AND connection_id IS NULL) OR (provider<>'manual_zip' AND connection_id IS NOT NULL)),
  CHECK(NOT available OR current_revision IS NOT NULL)
);

CREATE TABLE document_selections (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id),
  project_id uuid NOT NULL,
  document_id uuid NOT NULL,
  epoch integer NOT NULL CHECK(epoch >= 0),
  revision integer NOT NULL DEFAULT 1 CHECK(revision > 0),
  enabled boolean NOT NULL DEFAULT true,
  checkpoint jsonb,
  UNIQUE(owner_id,id),
  UNIQUE(owner_id,project_id,document_id),
  FOREIGN KEY(owner_id,project_id) REFERENCES projects(owner_id,id),
  FOREIGN KEY(owner_id,document_id) REFERENCES selected_documents(owner_id,id),
  CHECK(checkpoint IS NULL OR octet_length(checkpoint::text) <= 16384)
);

CREATE TABLE selected_document_versions (
  owner_id uuid NOT NULL,
  document_id uuid NOT NULL,
  remote_revision text NOT NULL CHECK(length(remote_revision) BETWEEN 1 AND 128),
  content_hash text NOT NULL CHECK(content_hash ~ '^[a-f0-9]{64}$'),
  raw_content_hash text NOT NULL CHECK(raw_content_hash ~ '^[a-f0-9]{64}$'),
  observed_at timestamptz NOT NULL,
  modified_at timestamptz,
  mode text NOT NULL CHECK(mode IN ('live','manual','fixture')),
  provider_media_type text NOT NULL CHECK(length(provider_media_type) BETWEEN 1 AND 256),
  provider_path text CHECK(length(provider_path) BETWEEN 1 AND 512),
  extracted jsonb NOT NULL CHECK(octet_length(extracted::text) <= 1048576),
  PRIMARY KEY(owner_id,document_id,remote_revision),
  FOREIGN KEY(owner_id,document_id) REFERENCES selected_documents(owner_id,id)
);

ALTER TABLE selected_documents ADD CONSTRAINT selected_documents_current_version
  FOREIGN KEY(owner_id,id,current_revision)
  REFERENCES selected_document_versions(owner_id,document_id,remote_revision);

-- Runtime role should have SELECT/INSERT on immutable versions, never UPDATE/DELETE.
-- Read paths must join owned enabled selections + active users/connections; a raw
-- versions table query is not an authorized document reader. No RLS claim is made.
-- Global lock order, aligned to PR #52 review transactions: owned project -> user
-- -> optional connection -> selection -> document. Account/connection locks remain
-- held through durable commit; there is no provider fetch under database locks.
-- Removal may proceed with owned project/account/selection after disconnect;
-- it returns no private content and invalidates that selection's checkpoint.
