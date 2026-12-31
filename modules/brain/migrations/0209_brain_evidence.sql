CREATE TABLE IF NOT EXISTS brain_evidence (
  id bigserial PRIMARY KEY,
  trigger_id bigint NOT NULL REFERENCES brain_triggers (id),
  source_kind text NOT NULL,
  source_ref text NOT NULL,
  title text NOT NULL,
  url text,
  published_at timestamptz,
  snapshot jsonb NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trigger_id, source_kind, source_ref)
);
