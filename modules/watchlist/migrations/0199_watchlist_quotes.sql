CREATE TABLE IF NOT EXISTS watchlist_quotes (
  code text PRIMARY KEY,
  name text NOT NULL,
  price numeric ( 12 , 3 ),
  change_pct numeric ( 8 , 3 ),
  change_amount numeric ( 12 , 3 ),
  volume_lots bigint,
  turnover bigint,
  turnover_rate numeric ( 8 , 3 ),
  volume_ratio numeric ( 8 , 3 ),
  day_high numeric ( 12 , 3 ),
  day_low numeric ( 12 , 3 ),
  day_open numeric ( 12 , 3 ),
  prev_close numeric ( 12 , 3 ),
  quoted_at timestamptz NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now()
);
