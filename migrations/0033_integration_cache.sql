CREATE TABLE integration_cache (
  provider TEXT NOT NULL CHECK(provider IN ('faceit', 'steam', 'riot')),
  resource TEXT NOT NULL CHECK(length(resource) BETWEEN 1 AND 200),
  source TEXT NOT NULL CHECK(source IN ('live', 'sandbox')),
  payload TEXT NOT NULL CHECK(length(payload) <= 65536),
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (provider, resource)
);
CREATE INDEX integration_cache_expiry ON integration_cache(expires_at);
