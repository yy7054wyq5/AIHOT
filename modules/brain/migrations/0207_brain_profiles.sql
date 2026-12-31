CREATE TABLE IF NOT EXISTS brain_profiles (
  code text NOT NULL,
  version integer NOT NULL,
  logic text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (code, version)
);
