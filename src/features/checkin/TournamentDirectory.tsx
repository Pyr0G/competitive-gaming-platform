import { Link, useNavigate } from "react-router-dom";
import { tournamentIdPattern } from "../../../shared/checkin";
import { useSession } from "../../app/contexts";
import { EmptyState } from "../../components/EmptyState";
import { Alert, Loading } from "../../components/ui";
import { useLocale } from "../../i18n";
import { useResource } from "./api";

export function LoadState({
  failed,
  reload,
}: {
  failed: boolean;
  reload: () => void;
}) {
  const { t } = useLocale();
  if (!failed) return <Loading />;
  return (
    <div>
      <Alert code="unavailable" />
      <button className="button button-secondary" onClick={reload}>
        {t("common.retry")}
      </button>
    </div>
  );
}

export function TournamentDirectory({
  compact = false,
  demo = false,
}: {
  compact?: boolean;
  demo?: boolean;
}) {
  const { account } = useSession();
  const navigate = useNavigate();
  const { t } = useLocale();
  const resource = useResource<{ tournamentIds: string[] }>(
    "/tournaments/checkins",
  );
  const ids = resource.data?.tournamentIds;
  const organizer = account?.isAdmin && !compact;
  if (demo && !organizer && ids?.length === 0) return null;
  return (
    <section className="panel tournament-directory">
      {!compact && <h2 className="section-title">{t("checkin.events")}</h2>}
      {!ids ? (
        <LoadState {...resource} />
      ) : ids.length ? (
        <div className="button-row">
          {(compact ? ids.slice(0, 3) : ids).map((id) => (
            <Link
              key={id}
              className="button button-secondary"
              to={`/tournaments/${id}`}
            >
              {id}
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState
          compact
          icon="trophy"
          tone="red"
          title={t("empty.tournaments")}
          help={t("empty.tournamentsHelp")}
          actions={[
            { to: "/teams", label: t("empty.ctaTeam"), primary: true },
            { to: "/guide", label: t("empty.ctaGuide") },
          ]}
        />
      )}
      {organizer && (
        <form
          className="checkin-register"
          onSubmit={(event) => {
            event.preventDefault();
            const id = String(new FormData(event.currentTarget).get("id"));
            if (tournamentIdPattern.test(id))
              navigate(`/tournaments/${id}?setup=1`);
          }}
        >
          <label>
            {t("checkin.admin.id")}
            <input
              name="id"
              required
              minLength={2}
              maxLength={48}
              pattern="[a-z0-9][a-z0-9\-]{1,47}"
              autoCapitalize="none"
            />
            <small>{t("checkin.admin.idHelp")}</small>
          </label>
          <button className="button">{t("checkin.admin.setup")}</button>
        </form>
      )}
    </section>
  );
}
