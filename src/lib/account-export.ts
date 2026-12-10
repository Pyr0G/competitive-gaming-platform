import type { ExportPage } from "../../shared/account-export";
import { json, type Request } from "./api";

export async function accountArchive(
  request: Request,
  currentPassword: string,
  signal: AbortSignal,
) {
  const page = (
    body: { currentPassword: string } | NonNullable<ExportPage["continuation"]>,
  ) =>
    request<ExportPage>("/account/privacy/export", {
      ...json("POST", body),
      signal,
    });
  let result = await page({ currentPassword });
  const account = JSON.stringify(result.account);
  const sections = {
    faceitLinks: [] as Blob[],
    teamMemberships: [] as Blob[],
    messages: [] as Blob[],
  };
  for (;;) {
    for (const key of ["faceitLinks", "teamMemberships", "messages"] as const) {
      if (result[key].length) {
        const chunk = JSON.stringify(result[key]).slice(1, -1);
        sections[key].push(new Blob([sections[key].length ? "," : "", chunk]));
      }
    }
    if (!result.continuation) break;
    result = await page(result.continuation);
  }
  return new Blob(
    [
      '{"version":1,"account":',
      account,
      ',"faceitLinks":[',
      ...sections.faceitLinks,
      '],"teamMemberships":[',
      ...sections.teamMemberships,
      '],"messages":[',
      ...sections.messages,
      "]}\n",
    ],
    { type: "application/json" },
  );
}
