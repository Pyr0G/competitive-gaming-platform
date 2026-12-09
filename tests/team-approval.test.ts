import { expect, it } from "vitest";
import { env } from "cloudflare:workers";
import type {
  TeamDetails,
  TeamSummary,
  TeamsResponse,
} from "../shared/contracts";
import { teamIconSize } from "../shared/team-icon";
import { register, request, type Client } from "./client";

it("lets only the captain correct a rejected team and preserves its roster and identifiers", async () => {
  const captain = await register("CaptainReview");
  const admin = await register("ModeratorReview");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  const submission = { name: "Review Team", tag: "CHECK", iconPixels: null };
  const created = await request("/teams", "POST", submission, captain);
  expect(created.status).toBe(201);
  const { team } = (await created.json()) as { team: TeamSummary };
  expect(team).toMatchObject({ status: "pending", iconPixels: null });
  const teams = async (path: string, client: Client) => {
    const response = await request(path, "GET", undefined, client);
    expect(response.status).toBe(200);
    return ((await response.json()) as TeamsResponse).teams;
  };
  expect(await teams("/admin/teams/pending", admin)).toEqual([team]);
  expect(
    (await request(`/admin/teams/${team.id}/reject`, "POST", submission, admin))
      .status,
  ).toBe(200);
  expect(await teams("/admin/teams/pending", admin)).toEqual([]);
  expect(await teams("/teams", admin)).toEqual([]);
  expect(await teams("/teams", captain)).toEqual([
    expect.objectContaining({ id: team.id, status: "rejected" }),
  ]);
  const iconPixels = btoa("x".repeat(teamIconSize * teamIconSize * 4));
  const resubmit = (actor: Client) =>
    request(
      `/teams/${team.id}/resubmit`,
      "POST",
      { ...submission, iconPixels },
      actor,
    );
  expect((await resubmit(admin)).status).toBe(409);
  expect((await resubmit(captain)).status).toBe(200);
  expect((await resubmit(captain)).status).toBe(409);
  expect(await teams("/admin/teams/pending", admin)).toEqual([
    { ...team, iconPixels },
  ]);
  expect(
    (
      await request(
        `/admin/teams/${team.id}/approve`,
        "POST",
        submission,
        admin,
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await request(
        `/admin/teams/${team.id}/approve`,
        "POST",
        { ...submission, iconPixels },
        admin,
      )
    ).status,
  ).toBe(200);
  expect((await resubmit(captain)).status).toBe(409);
  const published = await request(`/teams/${team.id}`, "GET", undefined, admin);
  expect(published.status).toBe(200);
  expect(
    ((await published.json()) as { team: TeamDetails }).team,
  ).toMatchObject({
    ...team,
    status: "approved",
    iconPixels,
    members: [
      expect.objectContaining({ id: captain.account.id, role: "captain" }),
    ],
  });
});

it("accepts an omitted icon and rejects malformed snapshots and external URLs", async () => {
  const captain = await register("CaptainIcons");
  const values = { name: "Team Icon", tag: "ICON" };
  for (const extra of [
    { iconPixels: "short" },
    { iconPixels: "!".repeat(5464) },
    { iconUrl: "https://example.com/icon.png" },
  ]) {
    expect(
      (await request("/teams", "POST", { ...values, ...extra }, captain))
        .status,
    ).toBe(400);
  }
  expect((await request("/teams", "POST", values, captain)).status).toBe(201);
});
