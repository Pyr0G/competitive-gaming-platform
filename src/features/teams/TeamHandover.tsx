import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type {
  PendingTeamHandover,
  TeamDetails,
  TeamHandoverOffer,
  TeamHandoverPage,
} from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { Alert, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { json, RequestError } from "../../lib/api";

export function TeamHandover({
  team,
  updateTeam,
}: {
  team: TeamDetails;
  updateTeam: (team: TeamDetails | null) => void;
}) {
  const { account, request } = useSession();
  const { t } = useLocale();
  const [nomineeId, setNominee] = useState("");
  const [reason, setReason] = useState("");
  const offer = team.handoverOffer;
  const action = useAction();
  const members = team.members.filter((member) => member.role === "member");
  if (
    !(account?.id === team.captainId || (account?.isAdmin && team.frozen)) ||
    (!offer && !members.length)
  )
    return null;
  const nominee = members.find((member) => member.id === offer?.nomineeId);
  function changeOffer(change: () => Promise<void>, success: string) {
    return action.run(async () => {
      try {
        await change();
      } catch (failure) {
        if (failure instanceof RequestError && failure.status === 409) {
          try {
            const result = await request<{ team: TeamDetails }>(
              `/teams/${team.id}`,
            );
            updateTeam(result.team);
          } catch (refreshError) {
            if (
              refreshError instanceof RequestError &&
              refreshError.status === 404
            )
              updateTeam(null);
            else throw refreshError;
          }
          throw new RequestError("HANDOVER_CHANGED", 409);
        }
        throw failure;
      }
    }, success);
  }
  return (
    <section className="home-block">
      <h2 className="section-title">{t("handover.title")}</h2>
      {offer && (
        <div className="section-toolbar">
          <span>
            {nominee
              ? t("handover.current", { name: nominee.username })
              : t("handover.outcome.pending")}
          </span>
          <button
            className="button button-secondary"
            disabled={action.busy}
            onClick={() =>
              void changeOffer(async () => {
                await request(
                  `/teams/${team.id}/handover/${offer.id}`,
                  json("DELETE"),
                );
                updateTeam({ ...team, handoverOffer: undefined });
              }, "handover.withdrawn")
            }
          >
            {t("handover.withdraw")}
          </button>
        </div>
      )}
      {members.length > 0 && (
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void changeOffer(async () => {
              const result = await request<{ offer: PendingTeamHandover }>(
                `/teams/${team.id}/handover`,
                json("POST", {
                  nomineeId,
                  expectedOfferId: offer?.id ?? null,
                  ...(team.frozen ? { reason } : {}),
                }),
              );
              updateTeam({ ...team, handoverOffer: result.offer });
              setReason("");
            }, "handover.sent");
          }}
        >
          <label>
            {t("handover.nominee")}
            <select
              required
              value={nomineeId}
              onChange={(event) => setNominee(event.target.value)}
            >
              <option value="">{t("handover.choose")}</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.username}
                </option>
              ))}
            </select>
          </label>
          {team.frozen && (
            <label>
              {t("mod.field.reason")}
              <textarea
                required
                minLength={3}
                maxLength={1000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          )}
          <button
            className="button button-secondary"
            disabled={!nomineeId || action.busy}
          >
            {t("handover.offer")}
          </button>
        </form>
      )}
      <Alert code={action.error} />
      <Alert success code={action.success} />
    </section>
  );
}

export function TeamHandoverInbox() {
  const { t } = useLocale();
  const { request } = useSession();
  const navigate = useNavigate();
  const [offers, setOffers] = useState<TeamHandoverOffer[]>([]);
  const [error, setError] = useState("");
  const [page, setPage] = useState<{ cursor: string | null }>({ cursor: null });
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const action = useAction();
  useEffect(() => {
    const controller = new AbortController();
    const query = page.cursor
      ? `?cursor=${encodeURIComponent(page.cursor)}`
      : "";
    request<TeamHandoverPage>(`/me/team-handovers${query}`, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) {
          setOffers((current) =>
            page.cursor ? [...current, ...result.offers] : result.offers,
          );
          setNextCursor(result.nextCursor);
          setError("");
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(failure instanceof RequestError ? failure.code : "generic");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [request, page]);

  function load(cursor: string | null) {
    setLoading(true);
    setError("");
    setPage({ cursor });
  }

  function decide(offer: TeamHandoverOffer, decision: "accept" | "decline") {
    void action.run(async () => {
      try {
        await request(
          `/me/team-handovers/${offer.id}/${decision}`,
          json("POST"),
        );
        if (decision === "accept") navigate(`/teams/${offer.teamId}`);
      } finally {
        load(null);
      }
    });
  }

  return (
    <section className="home-block" aria-labelledby="handover-inbox-title">
      <div className="section-toolbar">
        <h2 id="handover-inbox-title" className="section-title">
          {t("handover.inbox")}
        </h2>
        <button
          className="button button-secondary button-small"
          disabled={loading || action.busy}
          onClick={() => load(null)}
        >
          {t("common.refresh")}
        </button>
      </div>
      {!offers.length && !error && (
        <p role="status">{t(loading ? "common.loading" : "handover.empty")}</p>
      )}
      {offers.map((offer) => (
        <div className="section-toolbar" key={offer.id}>
          <span>{offer.teamName}</span>
          <button
            className="button"
            disabled={loading || action.busy}
            onClick={() => decide(offer, "accept")}
          >
            {t("handover.accept")}
          </button>
          <button
            className="button button-secondary"
            disabled={loading || action.busy}
            onClick={() => decide(offer, "decline")}
          >
            {t("handover.decline")}
          </button>
        </div>
      ))}
      <Alert code={error || action.error} />
      {(error ? page.cursor : nextCursor) && (
        <button
          className="button button-secondary"
          disabled={loading || action.busy}
          onClick={() => load(error ? page.cursor : nextCursor)}
        >
          {t(error ? "common.retry" : "common.more")}
        </button>
      )}
    </section>
  );
}
