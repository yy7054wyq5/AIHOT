CREATE INDEX CONCURRENTLY IF NOT EXISTS watchlist_relevance_code_idx ON watchlist_relevance (code, score DESC);
