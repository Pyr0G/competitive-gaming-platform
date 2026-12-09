ALTER TABLE player_reviews ADD COLUMN request_id TEXT
  CHECK(request_id IS NULL OR length(request_id) = 36);

CREATE UNIQUE INDEX player_reviews_actor_request ON player_reviews(actor_id, request_id);
