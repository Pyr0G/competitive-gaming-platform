CREATE INDEX conversation_reads_unread_inbox
ON conversation_reads(user_id, latest_message_id DESC)
WHERE unread_count > 0;
