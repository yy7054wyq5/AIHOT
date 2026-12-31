CREATE TABLE IF NOT EXISTS brain_triggers (
  id bigserial PRIMARY KEY,
  code text NOT NULL,
  kind text NOT NULL,
  ref text NOT NULL,
  title text NOT NULL,
  url text,
  published_at timestamptz NOT NULL,
  profile_text text NOT NULL,
  profile_version integer,
  history jsonb NOT NULL DEFAULT '[]'::jsonb,
  discovered_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  judgment_id bigint,
  UNIQUE (code, kind, ref)
);
