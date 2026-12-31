CREATE TABLE IF NOT EXISTS brain_checks (
  judgment_id bigint NOT NULL REFERENCES brain_judgments (id),
  horizon smallint NOT NULL,
  status text NOT NULL,
  base_date date,
  target_date date,
  base_close numeric ( 12 , 3 ),
  target_close numeric ( 12 , 3 ),
  bench_base_close numeric ( 12 , 3 ),
  bench_target_close numeric ( 12 , 3 ),
  stock_return real,
  bench_return real,
  excess real,
  evaluated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (judgment_id, horizon)
);
