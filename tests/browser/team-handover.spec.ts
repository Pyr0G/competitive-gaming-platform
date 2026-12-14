import { expect, test } from "@playwright/test";
import { registerUsingApi } from "./account-mail";
import { sql } from "./database";

test("offers captaincy from the team profile and lets the nominee accept in Teams", async ({
  page,
  browser,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const password = "Synthetic team handover passphrase!";
  const captain = await registerUsingApi(
    page.request,
    origin,
    "HandoverCaptain",
    password,
  );
  expect(captain.status()).toBe(201);
  const { csrfToken } = await captain.json();
  const response = await page.request.post(`${origin}/api/teams`, {
    headers: { Origin: origin, "X-CSRF-Token": csrfToken },
    data: { name: "Handover Lineup", tag: "HAND" },
  });
  expect(response.status()).toBe(201);
  const { team } = await response.json();

  const context = await browser.newContext({ baseURL });
  try {
    const member = await registerUsingApi(
      context.request,
      origin,
      "HandoverMember",
      password,
    );
    expect(member.status()).toBe(201);
    sql(
      "INSERT INTO team_members(team_id,user_id,role) SELECT teams.id, users.id, 'member' FROM teams JOIN users WHERE teams.tag_key = 'hand' AND users.username_key = 'handovermember'",
    );
    const teammate = await context.newPage();
    await teammate.goto("/teams");
    const inbox = teammate.getByRole("region", { name: "Captaincy offers" });
    const refresh = inbox.getByRole("button", { name: "Refresh" });
    const accept = inbox.getByRole("button", { name: "Accept captaincy" });
    await expect(inbox.getByText("No pending captaincy offers.")).toBeVisible();
    await page.goto(`/teams/${team.id}`);
    await page
      .getByLabel("New captain")
      .selectOption({ label: "HandoverMember" });
    await page.getByRole("button", { name: "Offer captaincy" }).click();
    await expect(page.getByText(/^Offer sent\./)).toBeVisible();
    await refresh.click();
    await expect(accept).toBeVisible();
    await expect(inbox).toContainText("Team unavailable");
    await expect(inbox).not.toContainText("Handover Lineup");

    await page.reload();
    const withdraw = page.getByRole("button", { name: "Withdraw offer" });
    await expect(withdraw).toBeVisible();
    const replacement = await page.request.post(
      `${origin}/api/teams/${team.id}/handover`,
      {
        headers: { Origin: origin, "X-CSRF-Token": csrfToken },
        data: { nomineeId: (await member.json()).account.id },
      },
    );
    expect(replacement.ok()).toBe(true);
    await withdraw.click();
    await expect(
      page.getByText("The handover changed. Review the current team details."),
    ).toBeVisible();
    await withdraw.click();
    await expect(page.getByText("Offer withdrawn.")).toBeVisible();
    await refresh.click();
    await expect(inbox.getByText("No pending captaincy offers.")).toBeVisible();
    await expect(accept).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Withdraw offer" }),
    ).toHaveCount(0);
    await page
      .getByLabel("New captain")
      .selectOption({ label: "HandoverMember" });
    await page.getByRole("button", { name: "Offer captaincy" }).click();
    await expect(
      page.getByRole("button", { name: "Withdraw offer" }),
    ).toBeVisible();

    await refresh.click();
    await accept.click();
    await expect(teammate).toHaveURL(`${origin}/teams/${team.id}`);
    await expect(teammate.getByLabel("New captain")).toBeVisible();
    await expect(
      teammate.getByLabel("New captain").locator("option"),
    ).toContainText(["Choose a roster member", "HandoverCaptain"]);
    await page.goto(`/players/${team.captainId}`);
    const identity = page.locator(".player-card-identity");
    await expect(identity).toContainText("Team unavailable");
    await expect(identity).not.toContainText("Handover Lineup");
    await identity.getByRole("button", { name: "Leave team" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Leave team" })
      .click();
    await expect(identity).toContainText("No visible team");
  } finally {
    await context.close();
  }
});
