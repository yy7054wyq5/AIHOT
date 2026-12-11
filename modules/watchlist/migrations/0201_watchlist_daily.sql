CREATE TABLE IF NOT EXISTS watchlist_daily (
  code text NOT NULL,
  trade_date date NOT NULL,
  open numeric ( 12 , 3 ),
  high numeric ( 12 , 3 ),
  low numeric ( 12 , 3 ),
  close numeric ( 12 , 3 ) NOT NULL,
  volume_lots numeric ( 18 , 3 ),
  PRIMARY KEY (code, trade_date)
);
