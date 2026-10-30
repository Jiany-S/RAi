-- PROPOSAL ONLY for #47. Not an applied migration or a reserved migration number.
-- Jiany must integrate generated SQL/snapshot/journal with the shared account/document
-- schema and lock order after #40/#41/#43 land. Integration tests apply this only to
-- a disposable database after existing migrations; production does not install it.
CREATE TABLE memory_proposals (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  project_id uuid NOT NULL,
  document_id uuid NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  body jsonb NOT NULL,
  UNIQUE (owner_id, project_id, id),
  UNIQUE (owner_id, project_id, document_id, fingerprint),
  FOREIGN KEY (owner_id, project_id) REFERENCES projects(owner_id,id) ON DELETE CASCADE,
  CHECK (body->>'id'=id::text AND body->>'ownerId'=owner_id::text AND body->>'projectId'=project_id::text AND body->>'documentId'=document_id::text AND body->>'fingerprint'=fingerprint)
);
CREATE TABLE memory_decisions (
  id uuid NOT NULL,
  owner_id uuid NOT NULL,
  project_id uuid NOT NULL,
  proposal_id uuid NOT NULL,
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  result jsonb NOT NULL,
  PRIMARY KEY (owner_id, project_id, id),
  FOREIGN KEY (owner_id, project_id, proposal_id) REFERENCES memory_proposals(owner_id,project_id,id) ON DELETE CASCADE
);
