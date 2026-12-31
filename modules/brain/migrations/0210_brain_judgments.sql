CREATE TABLE IF NOT EXISTS brain_judgments (
  id bigserial PRIMARY KEY,
  code text NOT NULL,
  version integer NOT NULL,
  trigger_id bigint NOT NULL REFERENCES brain_triggers (id),
  created_at timestamptz NOT NULL,
  direction text NOT NULL,
  thesis text NOT NULL,
  counter_evidence text NOT NULL,
  conclusion text NOT NULL,
  model text NOT NULL,
  receipt_id bigint,
  prompt_version text NOT NULL,
  UNIQUE (code, version),
  UNIQUE (trigger_id)
);
