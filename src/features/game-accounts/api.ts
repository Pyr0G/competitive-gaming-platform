import { useCallback, useEffect, useState } from "react";
import {
  gameAccountProviders,
  type GameAccountProvider,
  type OwnGameAccount,
  type OwnGameAccountsResponse,
  type PlayerGameAccountsResponse,
  type PublicGameAccount,
} from "../../../shared/game-accounts";
import { useSession } from "../../app/contexts";

type Loaded<T> = { key: string; value: T | null; failed: boolean };

const order = (account: { provider: GameAccountProvider }) =>
  gameAccountProviders.indexOf(account.provider);

export function useOwnGameAccounts() {
  const { account, request } = useSession();
  const key = account ? `${account.id}:${account.faceit?.linkId ?? ""}` : "";
  const [state, setState] = useState<Loaded<OwnGameAccountsResponse>>({
    key: "",
    value: null,
    failed: false,
  });
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    request<OwnGameAccountsResponse>("/account/game-accounts", {
      signal: controller.signal,
    })
      .then((value) => {
        if (!controller.signal.aborted) setState({ key, value, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setState({ key, value: null, failed: true });
      });
    return () => controller.abort();
  }, [key, request]);
  const replace = useCallback(
    (next: OwnGameAccount) => {
      setState((current) =>
        current.value && current.key === key
          ? {
              ...current,
              value: {
                ...current.value,
                accounts: [
                  ...current.value.accounts.filter(
                    (item) => item.provider !== next.provider,
                  ),
                  next,
                ].sort((a, b) => order(a) - order(b)),
              },
            }
          : current,
      );
    },
    [key],
  );
  const remove = useCallback(
    (provider: GameAccountProvider) => {
      setState((current) =>
        current.value && current.key === key
          ? {
              ...current,
              value: {
                ...current.value,
                accounts: current.value.accounts.filter(
                  (item) => item.provider !== provider,
                ),
              },
            }
          : current,
      );
    },
    [key],
  );
  const current = key && state.key === key ? state : null;
  return {
    data: current?.value ?? null,
    failed: current?.failed ?? false,
    replace,
    remove,
  };
}

export function usePlayerGameAccounts(playerId: string) {
  const { request } = useSession();
  const [state, setState] = useState<Loaded<PublicGameAccount[]>>({
    key: "",
    value: null,
    failed: false,
  });
  useEffect(() => {
    const controller = new AbortController();
    request<PlayerGameAccountsResponse>(
      `/players/${encodeURIComponent(playerId)}/game-accounts`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (!controller.signal.aborted)
          setState({ key: playerId, value: result.accounts, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setState({ key: playerId, value: [], failed: true });
      });
    return () => controller.abort();
  }, [playerId, request]);
  return state.key === playerId ? (state.value ?? []) : [];
}

export const sampleVerifiedListings = new Set(["nvg", "freeAgent"]);
