import { useCallback, useEffect, useState } from "react";
import type {
  AdminDisputesResponse,
  CheckInResponse,
  LobbyResponse,
} from "../../../shared/checkin";
import { useSession } from "../../app/contexts";
import { useAction } from "../../components/ui";
import { json } from "../../lib/api";

type Loaded<T> = { key: string; value: T | null; failed: boolean };

export function useResource<T>(path: string | null, refreshMs = 0) {
  const { request, account } = useSession();
  const key = path ? `${account?.id ?? ""}:${path}` : "";
  const [state, setState] = useState<Loaded<T>>({
    key: "",
    value: null,
    failed: false,
  });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    request<T>(path, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) setState({ key, value, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setState((current) => ({ ...current, key, failed: true }));
      });
    return () => controller.abort();
  }, [key, path, request, revision]);
  useEffect(() => {
    if (!path || !refreshMs) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible")
        setRevision((value) => value + 1);
    }, refreshMs);
    return () => window.clearInterval(timer);
  }, [path, refreshMs]);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  const replace = useCallback(
    (value: T) => setState({ key, value, failed: false }),
    [key],
  );
  const current = state.key === key ? state : null;
  return {
    data: current?.value ?? null,
    failed: current?.failed ?? false,
    reload,
    replace,
  };
}

export function useMutation<T>(onDone: (value: T) => void) {
  const { request, captureSession } = useSession();
  const action = useAction();
  function send(path: string, method: string, body?: unknown, message = "") {
    void action.run(async () => {
      const current = captureSession();
      const value = await request<T>(path, json(method, body));
      if (current()) onDone(value);
    }, message);
  }
  return { ...action, send };
}

export function useCheckIn(tournamentId: string) {
  return useResource<CheckInResponse>(
    `/tournaments/${encodeURIComponent(tournamentId)}/checkin`,
    30000,
  );
}

export function useLobby(matchId: string, tournamentId: string | null) {
  const query = tournamentId
    ? `?tournament=${encodeURIComponent(tournamentId)}`
    : "";
  return useResource<LobbyResponse>(
    `/matches/${encodeURIComponent(matchId)}/lobby${query}`,
    30000,
  );
}

export function useAdminDisputes(status: "open" | "resolved") {
  return useResource<AdminDisputesResponse>(`/admin/disputes?status=${status}`);
}

export function useClock(serverTime: string | null) {
  const [offset, setOffset] = useState(0);
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (!serverTime) return;
    const timer = window.setTimeout(
      () => setOffset(Date.parse(serverTime) - Date.now()),
      0,
    );
    return () => window.clearTimeout(timer);
  }, [serverTime]);
  useEffect(() => {
    const timer = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return tick + offset;
}

export function nextBracketMatch(
  matchId: string,
  exists: (id: string) => boolean,
): { id: string; slot: "a" | "b" } | null {
  const parsed = /^(.*)~r(\d+)~m(\d+)$/.exec(matchId);
  if (!parsed) return null;
  const round = Number(parsed[2]);
  const index = Number(parsed[3]);
  const id = `${parsed[1]}~r${round + 1}~m${Math.ceil(index / 2)}`;
  return exists(id) ? { id, slot: index % 2 === 1 ? "a" : "b" } : null;
}
