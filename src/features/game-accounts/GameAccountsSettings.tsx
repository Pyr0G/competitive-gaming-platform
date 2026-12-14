import { useState, type FormEvent } from "react";
import { BadgeCheck, Clock3, Link2, RefreshCw, Unlink } from "lucide-react";
import {
  gameAccountProviders,
  providerGames,
  riotRegions,
  type GameAccountProvider,
  type GameAccountResponse,
  type GameAccountSource,
  type OwnGameAccount,
  type RiotRegion,
} from "../../../shared/game-accounts";
import { useSession } from "../../app/contexts";
import { Alert, useAction } from "../../components/ui";
import { useLocale, type MessageKey } from "../../i18n";
import { json } from "../../lib/api";
import { gameLabels } from "../showcase/format";
import { useOwnGameAccounts } from "./api";
import { SteamCallback, SteamLink } from "./SteamLink";
import { SteamPrivacyLink, SteamStorage } from "./SteamPrivacy";

type Store = ReturnType<typeof useOwnGameAccounts>;

function helpKey(
  account: OwnGameAccount,
  mode: GameAccountSource,
): MessageKey | null {
  if (account.source !== mode)
    return account.source === "sandbox"
      ? "gameAccounts.help.sandboxRelink"
      : "gameAccounts.help.unavailable";
  if (account.steamRelinkRequired) return "gameAccounts.help.steam";
  if (account.verification === "verified") return null;
  if (mode === "sandbox") return "gameAccounts.help.sandbox";
  return `gameAccounts.help.${account.provider}`;
}

export function AccountStats({ account }: { account: OwnGameAccount }) {
  const { t, number } = useLocale();
  const facts: [MessageKey, string][] = [];
  if (account.elo != null)
    facts.push(["gameAccounts.elo", number(account.elo)]);
  if (account.skillLevel != null)
    facts.push(["gameAccounts.level", number(account.skillLevel)]);
  if (account.rankLabel) facts.push(["gameAccounts.rank", account.rankLabel]);
  if (account.playHours != null)
    facts.push(["gameAccounts.hours", number(account.playHours)]);
  if (!facts.length) return null;
  return (
    <dl className="game-account-stats">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{t(label)}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function LinkForm({
  provider,
  store,
}: {
  provider: GameAccountProvider;
  store: Store;
}) {
  const { t } = useLocale();
  const { request, captureSession } = useSession();
  const action = useAction();
  const [identifier, setIdentifier] = useState("");
  const [region, setRegion] = useState<RiotRegion>("europe");
  function submit(event: FormEvent) {
    event.preventDefault();
    void action.run(async () => {
      const current = captureSession();
      const result = await request<GameAccountResponse>(
        "/account/game-accounts",
        json("POST", {
          provider,
          identifier,
          ...(provider === "riot" ? { region } : {}),
        }),
      );
      if (!current()) return;
      setIdentifier("");
      store.replace(result.account);
    });
  }
  return (
    <form className="game-account-form" onSubmit={submit}>
      <label>
        {t(`gameAccounts.identifier.${provider}`)}
        <input
          required
          minLength={2}
          maxLength={120}
          autoComplete="off"
          spellCheck={false}
          placeholder={t(`gameAccounts.placeholder.${provider}`)}
          value={identifier}
          disabled={action.busy}
          onChange={(event) => setIdentifier(event.target.value)}
        />
      </label>
      {provider === "riot" && (
        <label>
          {t("gameAccounts.region")}
          <select
            value={region}
            disabled={action.busy}
            onChange={(event) => setRegion(event.target.value as RiotRegion)}
          >
            {riotRegions.map((item) => (
              <option key={item} value={item}>
                {t(`gameAccounts.region.${item}`)}
              </option>
            ))}
          </select>
        </label>
      )}
      <Alert code={action.error} />
      <button className="button" disabled={action.busy}>
        <Link2 size={16} aria-hidden="true" />
        {t("gameAccounts.link")}
      </button>
    </form>
  );
}

function LinkedAccount({
  account,
  mode,
  store,
}: {
  account: OwnGameAccount;
  mode: GameAccountSource;
  store: Store;
}) {
  const { t, date } = useLocale();
  const { request, captureSession } = useSession();
  const action = useAction();
  const verified = account.verification === "verified";
  const help = helpKey(account, mode);
  const liveSteam = account.provider === "steam" && account.source === "live";
  const countries = store.data?.steamCountries ?? [];
  const relink = liveSteam && (!verified || account.steamRelinkRequired);
  const available =
    account.source === mode && (!liveSteam || countries.length > 0);
  const canVerify =
    available &&
    !liveSteam &&
    !verified &&
    (mode === "sandbox" || account.provider !== "riot");
  function call(path: string, method: string, message: MessageKey) {
    void action.run(async () => {
      const current = captureSession();
      if (method === "DELETE") {
        await request(path, { method });
        if (current()) store.remove(account.provider);
        return;
      }
      const result = await request<GameAccountResponse>(path, json(method));
      if (current()) store.replace(result.account);
    }, message);
  }
  const base = `/account/game-accounts/${account.provider}`;
  return (
    <div className="game-account-linked">
      <div className="game-account-identity">
        <strong>{account.displayName}</strong>
        <span
          className={`game-account-status ${verified ? "is-verified" : "is-pending"}`}
        >
          {verified ? (
            <BadgeCheck size={14} aria-hidden="true" />
          ) : (
            <Clock3 size={14} aria-hidden="true" />
          )}
          {t(
            verified
              ? "gameAccounts.status.verified"
              : "gameAccounts.status.pending",
          )}
        </span>
      </div>
      <AccountStats account={account} />
      <p className="muted game-account-synced">
        {t("gameAccounts.synced", {
          date: date(account.syncedAt, {
            dateStyle: "medium",
            timeStyle: "short",
          }),
        })}
      </p>
      {liveSteam && (
        <div className="steam-link">
          <SteamStorage countries={countries} />
          <SteamPrivacyLink />
        </div>
      )}
      {help && (
        <p className="game-account-help">
          {t(help, {
            provider: t(`gameAccounts.provider.${account.provider}`),
          })}
        </p>
      )}
      <Alert code={action.error} />
      <Alert code={action.success} success />
      <div className="button-row">
        {canVerify && (
          <button
            type="button"
            className="button"
            disabled={action.busy}
            onClick={() =>
              call(`${base}/verify`, "POST", "gameAccounts.verified")
            }
          >
            <BadgeCheck size={16} aria-hidden="true" />
            {t("gameAccounts.verify")}
          </button>
        )}
        {!relink && (
          <button
            type="button"
            className="button button-secondary"
            disabled={!available || action.busy}
            onClick={() =>
              call(`${base}/sync`, "POST", "gameAccounts.syncedNotice")
            }
          >
            <RefreshCw size={16} aria-hidden="true" />
            {t("gameAccounts.sync")}
          </button>
        )}
        <button
          type="button"
          className="text-button"
          disabled={action.busy}
          onClick={() => call(base, "DELETE", "gameAccounts.unlinked")}
        >
          <Unlink size={16} aria-hidden="true" />
          {t("gameAccounts.unlink")}
        </button>
      </div>
    </div>
  );
}

export function GameAccountsSettings() {
  const { t } = useLocale();
  const store = useOwnGameAccounts();
  if (store.failed)
    return <p className="alert alert-error">{t("gameAccounts.loadFailed")}</p>;
  if (!store.data)
    return (
      <div className="game-account-grid" aria-busy="true">
        {gameAccountProviders.map((provider) => (
          <div key={provider} className="game-account-card is-loading" />
        ))}
      </div>
    );
  const { accounts, modes, steamCountries = [] } = store.data;
  return (
    <div className="game-accounts">
      <p className="muted">{t("gameAccounts.intro")}</p>
      <div className="game-account-grid">
        {gameAccountProviders.map((provider) => {
          const account = accounts.find((item) => item.provider === provider);
          const source = account?.source ?? modes[provider];
          return (
            <article
              key={provider}
              className={`game-account-card is-${provider}`}
              aria-labelledby={`game-account-${provider}`}
            >
              <header>
                <span className="game-account-mark" aria-hidden="true">
                  {t(`gameAccounts.mark.${provider}`)}
                </span>
                <div>
                  <h3 id={`game-account-${provider}`}>
                    {t(`gameAccounts.provider.${provider}`)}
                  </h3>
                  <small>{gameLabels[providerGames[provider]]}</small>
                </div>
                <span className={`game-account-mode is-${source}`}>
                  {t(`gameAccounts.mode.${source}`)}
                </span>
              </header>
              {provider === "steam" && (
                <SteamCallback
                  key={account?.linkedAt ?? "unlinked"}
                  account={account}
                />
              )}
              {account ? (
                <LinkedAccount
                  account={account}
                  mode={modes[provider]}
                  store={store}
                />
              ) : provider === "steam" && source === "live" ? (
                <SteamLink
                  key={steamCountries.join(",")}
                  countries={steamCountries}
                />
              ) : (
                <LinkForm provider={provider} store={store} />
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
