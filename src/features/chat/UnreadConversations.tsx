import { useEffect, useState } from "react";
import { Bell, ChevronRight } from "lucide-react";
import type { UnreadConversationsResponse } from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { Alert, Avatar, Loading } from "../../components/ui";
import { useLocale } from "../../i18n";
import { RequestError } from "../../lib/api";

export function UnreadConversations({
  select,
}: {
  select: (id: string) => void;
}) {
  const { request } = useSession();
  const { t } = useLocale();
  const [conversations, setConversations] = useState<
    UnreadConversationsResponse["conversations"]
  >([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [page, setPage] = useState<{ before: number | null }>({ before: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const query = page.before === null ? "" : `?before=${page.before}`;
    request<UnreadConversationsResponse>(`/conversations/unread${query}`, {
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setConversations((current) =>
          page.before === null
            ? result.conversations
            : [...current, ...result.conversations],
        );
        setNextBefore(result.nextBefore);
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(failure instanceof RequestError ? failure.code : "generic");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, request]);

  function load(before: number | null) {
    setError("");
    setLoading(true);
    setPage({ before });
  }

  return (
    <div className="notification-list">
      {conversations.map((item) => (
        <button
          className="notification-item"
          key={item.id}
          onClick={() => select(item.id)}
        >
          <Avatar
            name={
              item.playerDeleted ? t("privacy.deletedPlayer") : item.username
            }
          />
          <span>
            <strong>
              {t("notifications.from", {
                name: item.playerDeleted
                  ? t("privacy.deletedPlayer")
                  : item.username,
              })}
            </strong>
            {(item.playerDeleted || item.preview) && (
              <small>
                {item.playerDeleted
                  ? t("privacy.deletedMessage")
                  : item.preview}
              </small>
            )}
          </span>
          <ChevronRight size={18} />
        </button>
      ))}
      {loading ? (
        <Loading />
      ) : error ? (
        <>
          <Alert code={error} />
          <button
            className="button button-secondary"
            onClick={() => load(page.before)}
          >
            {t("common.retry")}
          </button>
        </>
      ) : nextBefore !== null ? (
        <button
          className="button button-secondary"
          onClick={() => load(nextBefore)}
        >
          {t("common.more")}
        </button>
      ) : (
        conversations.length === 0 && (
          <div className="empty-state compact">
            <Bell size={28} />
            <h3>{t("notifications.empty")}</h3>
            <p>{t("notifications.help")}</p>
          </div>
        )
      )}
    </div>
  );
}
