import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import type { TeamSummary } from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { showFlash } from "../../components/Flash";
import { json, RequestError } from "../../lib/api";
import { showcaseListings } from "../showcase";
import {
  applicationsStore,
  clearDraft,
  draftStore,
  ownListingsStore,
  saveDraft,
  teamGamesStore,
} from "./drafts";

export function DraftFinalizer() {
  const { account, request } = useSession();
  const drafts = draftStore.use();
  const navigate = useNavigate();
  const busy = useRef(false);
  const accountId = account?.id;
  useEffect(() => {
    if (!accountId || busy.current) return;
    const { team, listing, application } = drafts;
    if (team && !team.error) {
      busy.current = true;
      request<{ team: TeamSummary }>(
        "/teams",
        json("POST", { name: team.name, tag: team.tag }),
      )
        .then((result) => {
          teamGamesStore.update((games) => ({
            ...games,
            [result.team.id]: team.game,
          }));
          clearDraft("team");
          showFlash("funnel.teamCreated", { name: team.name });
          navigate(`/teams/${result.team.id}`);
        })
        .catch((failure) => {
          saveDraft("team", {
            ...team,
            error: failure instanceof RequestError ? failure.code : "generic",
          });
          navigate("/teams");
        })
        .finally(() => {
          busy.current = false;
        });
      return;
    }
    if (listing) {
      ownListingsStore.update((items) => [
        {
          id: `own-${crypto.randomUUID()}`,
          kind: listing.kind,
          game: listing.game,
          role: listing.role,
          level: listing.level,
          title: { en: listing.title, pl: listing.title },
          text: { en: listing.text, pl: listing.text },
          tags: [listing.role],
          createdAt: new Date().toISOString(),
        },
        ...items,
      ]);
      clearDraft("listing");
      showFlash("funnel.listingPublished");
      navigate("/recruitment");
      return;
    }
    if (application) {
      const target = showcaseListings.find(
        (item) => item.id === application.listingId,
      );
      applicationsStore.update((items) =>
        items.includes(application.listingId)
          ? items
          : [...items, application.listingId],
      );
      clearDraft("application");
      showFlash("funnel.applicationSent", { name: target?.author ?? "" });
      navigate("/recruitment");
    }
  }, [accountId, drafts, navigate, request]);
  return null;
}
