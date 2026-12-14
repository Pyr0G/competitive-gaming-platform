import { database, sql } from "./database";

export default function setup() {
  database("migrations", "apply", "cgp-local");
  sql(
    "DELETE FROM match_lobbies; DELETE FROM tournament_checkins; DELETE FROM lineup_events;",
  );
  sql("DELETE FROM privacy_requests; DELETE FROM faceit_privacy_reservations;");
  sql(
    "DELETE FROM local_email_outbox; DELETE FROM account_email_challenges; DELETE FROM activation_mail_budget; DELETE FROM email_change_mail_budget; DELETE FROM recovery_mail_budget;",
  );
  sql(
    "DELETE FROM faceit_link_requests; DELETE FROM faceit_links; DELETE FROM admin_actions; DELETE FROM moderation_log; DELETE FROM team_members; DELETE FROM teams; DELETE FROM posts; DELETE FROM player_reviews; DELETE FROM reports; DELETE FROM conversation_reads; DELETE FROM messages; DELETE FROM conversations; DELETE FROM blocks; DELETE FROM sessions; DELETE FROM users; DELETE FROM rate_limits;",
  );
  sql("DELETE FROM team_archives;");
}
