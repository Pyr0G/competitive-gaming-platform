import { RequireAccount } from "../../components/ui";
import { CaptainAlerts } from "../moderation/CaptainAlerts";
import { ModerationPage } from "../moderation/ModerationPage";
import type { ExtensionRoute } from "./types";

export const moderationRoutes: ExtensionRoute[] = [
  {
    path: "/admin/moderation",
    element: (
      <RequireAccount admin>
        <ModerationPage />
      </RequireAccount>
    ),
  },
];

export function ModerationHost() {
  return <CaptainAlerts />;
}
