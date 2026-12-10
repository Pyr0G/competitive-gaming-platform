CREATE VIEW retained_player_names AS
SELECT id, CASE WHEN deleted_at IS NULL THEN username ELSE '' END AS username FROM users;
