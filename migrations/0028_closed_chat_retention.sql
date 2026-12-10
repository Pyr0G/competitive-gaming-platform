CREATE INDEX reports_conversation ON reports(conversation_id);
CREATE INDEX reports_message ON reports(message_id);

CREATE VIEW unneeded_conversations AS
SELECT c.id FROM conversations c
JOIN users lo ON lo.id = c.user_low
JOIN users hi ON hi.id = c.user_high
WHERE lo.deleted_at IS NOT NULL AND hi.deleted_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM reports WHERE conversation_id = c.id);

DELETE FROM conversations WHERE id IN (SELECT id FROM unneeded_conversations);

CREATE TRIGGER erase_departed_conversations AFTER UPDATE OF deleted_at ON users
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  DELETE FROM conversations
  WHERE (user_low = NEW.id OR user_high = NEW.id)
    AND EXISTS (SELECT 1 FROM unneeded_conversations c WHERE c.id = conversations.id);
END;

CREATE TRIGGER erase_released_conversation AFTER DELETE ON reports
BEGIN
  DELETE FROM conversations
  WHERE id = OLD.conversation_id AND id IN (
    SELECT id FROM unneeded_conversations WHERE id = OLD.conversation_id
  );
END;
