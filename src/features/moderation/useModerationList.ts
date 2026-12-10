import { useEffect, useState } from "react";
import { useSession } from "../../app/contexts";
import { RequestError } from "../../lib/api";
import type {
  BannedUser,
  ModeratedTeam,
  ModerationLogEntry,
  TeamAlertRecord,
} from "../../../shared/moderation";

interface ListRow {
  users: BannedUser;
  teams: ModeratedTeam;
  entries: ModerationLogEntry;
  alerts: TeamAlertRecord;
}

export function useModerationList<K extends keyof ListRow>(
  path: string,
  field: K,
) {
  const { request } = useSession();
  const [rows, setRows] = useState<ListRow[K][]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const separator = path.includes("?") ? "&" : "?";
    const url = cursor
      ? `${path}${separator}cursor=${encodeURIComponent(cursor)}`
      : path;
    request<Record<K, ListRow[K][]> & { nextCursor: string | null }>(url, {
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        const pageRows: ListRow[K][] = result[field];
        setRows((current) => (cursor ? [...current, ...pageRows] : pageRows));
        setNextCursor(result.nextCursor);
        setError("");
      })
      .catch((failure) => {
        if (!controller.signal.aborted) {
          setError(failure instanceof RequestError ? failure.code : "generic");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [request, path, field, cursor, revision]);

  function fetchPage(after: string | null) {
    setError("");
    setLoading(true);
    setCursor(after);
    setRevision((value) => value + 1);
  }

  function reset() {
    setRows([]);
    setNextCursor(null);
    fetchPage(null);
  }

  return {
    rows,
    nextCursor,
    loading,
    error,
    reset,
    loadMore: () => fetchPage(nextCursor),
    retry: () => fetchPage(cursor),
  };
}
