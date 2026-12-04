CREATE TABLE projects (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_key_hash text NOT NULL UNIQUE,
  client_key     text NOT NULL UNIQUE,
  version        bigint NOT NULL DEFAULT 0, -- bumped on every flag change, served as the ETag
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_seen_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE flags (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  key         text NOT NULL,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  enabled     boolean NOT NULL DEFAULT false,
  rollout     smallint NOT NULL DEFAULT 100 CHECK (rollout BETWEEN 0 AND 100),
  rules       jsonb NOT NULL DEFAULT '[]',
  version     integer NOT NULL DEFAULT 1,
  -- not now(): flags seeded in one transaction should keep their order
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, key)
);

-- keyed by flag key, not id, so history survives delete + recreate
CREATE TABLE flag_changes (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  flag_key   text NOT NULL,
  action     text NOT NULL CHECK (action IN ('created', 'updated', 'deleted')),
  before     jsonb,
  after      jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX flag_changes_flag ON flag_changes (project_id, flag_key, id DESC);
