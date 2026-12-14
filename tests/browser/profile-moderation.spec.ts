import { expect, test, type APIRequestContext } from "@playwright/test";
import { registerUsingApi } from "./account-mail";
import { sql } from "./database";

async function createTeam(
  request: APIRequestContext,
  origin: string,
  suffix: string,
) {
  const signup = await registerUsingApi(
    request,
    origin,
    `RailCaptain${suffix}`,
    "Synthetic rail captain password 42!",
  );
  expect(signup.status()).toBe(201);
  const { account, csrfToken } = await signup.json();
  const headers = { Origin: origin, "X-CSRF-Token": csrfToken };
  const created = await request.post("/api/teams", {
    headers,
    data: { name: `Rail Lineup ${suffix}`, tag: `RL${suffix}` },
  });
  expect(created.status()).toBe(201);
  const { team } = await created.json();
  return { team, account };
}

async function moderatorHeaders(
  request: APIRequestContext,
  origin: string,
  username: string,
) {
  const signup = await registerUsingApi(
    request,
    origin,
    username,
    "Synthetic rail administrator password 42!",
  );
  expect(signup.status()).toBe(201);
  const { account, csrfToken } = await signup.json();
  sql(`UPDATE users SET is_admin = 1 WHERE id = '${account.id}'`);
  return { Origin: origin, "X-CSRF-Token": csrfToken };
}

test.beforeEach(() => {
  sql("DELETE FROM rate_limits; DELETE FROM activation_mail_budget;");
});

test("moderates a stored team from its profile and refreshes a stale decision", async ({
  page,
  browser,
  baseURL,
}, info) => {
  const origin = new URL(baseURL!).origin;
  const { team } = await createTeam(page.request, origin, "One");
  const profile = `/teams/${team.id}`;
  const admin = await browser.newContext({ baseURL });
  try {
    const headers = await moderatorHeaders(
      admin.request,
      origin,
      "RailModerator",
    );
    const moderator = await admin.newPage();
    await moderator.addInitScript(() =>
      localStorage.setItem("cgp.demo.enabled", "false"),
    );
    await moderator.goto(profile);
    const rail = moderator.getByRole("toolbar", {
      name: "Admin quick actions",
    });
    const action = (name: string) =>
      rail.getByRole("button", { name, exact: true });
    const dialog = moderator.getByRole("dialog");
    const reason = dialog.getByLabel(/^Reason/);
    const confirm = dialog.getByRole("button", { name: "Confirm" });
    await expect(rail).not.toContainText("Local preview");
    await expect(rail).toBeVisible();
    await moderator.locator(".team-profile").screenshot({
      path: info.outputPath("team-moderation.png"),
      animations: "disabled",
    });
    await action("Edit team").click();
    await dialog.getByLabel("Team name").fill("Rail Updated");
    await reason.fill("Captain requested this correction.");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(
      moderator.getByRole("heading", { name: "Rail Updated" }),
    ).toBeVisible();

    await action("Suspend team").click();
    const conflict = await admin.request.post(`/api/admin${profile}/status`, {
      headers,
      data: {
        status: "review",
        expectedStatus: "active",
        expectedRevision: 0,
        reason: "A newer decision already exists.",
      },
    });
    expect(conflict.status()).toBe(200);
    await reason.fill("This older decision must be rejected.");
    await confirm.click();
    await expect(dialog.getByRole("alert")).toContainText("conflicts");
    await expect(confirm).toBeDisabled();
    await moderator.keyboard.press("Escape");
    await action("Clear review flag").click();
    await reason.fill("Review complete.");
    await confirm.click();
    await expect(action("Mark under review")).toBeEnabled();

    await action("Suspend team").click();
    await dialog.getByLabel("Duration").selectOption("24");
    await reason.fill("Temporary suspension for a profile correction.");
    await confirm.click();
    await expect(action("Restore team")).toBeEnabled();
    await expect(action("Mark under review")).toHaveCount(0);
    const expiry = await moderator
      .locator(".team-notice time")
      .getAttribute("datetime");
    expect(expiry).toBeTruthy();
    await page.goto(profile);
    await expect(page.locator(".team-notice time")).toHaveAttribute(
      "datetime",
      expiry!,
    );
    await expect(
      page.getByRole("heading", { name: "Rail Updated" }),
    ).toBeVisible();
    await expect(
      page.getByRole("toolbar", { name: "Admin quick actions" }),
    ).toHaveCount(0);
    await action("Restore team").click();
    await reason.fill("The correction has been made.");
    await confirm.click();
    await expect(action("Suspend team")).toBeEnabled();
    await expect(moderator.locator(".team-notice time")).toHaveCount(0);

    await action("Send official alert").click();
    const message = "Please check your captain contact details.";
    await dialog.getByLabel("Message to the captain").fill(message);
    await dialog.getByRole("button", { name: "Send official alert" }).click();
    await expect(rail).toContainText("Open alerts 1");
    await action("Alert history").click();
    await expect(dialog.getByText(message)).toBeVisible();
    await moderator.keyboard.press("Escape");
    await page.reload();
    await expect(
      page.getByRole("alert").filter({ hasText: message }),
    ).toBeVisible();

    await action("Delete team").click();
    await reason.fill("Confirmed request to remove the team.");
    await dialog.getByRole("button", { name: "Delete team" }).click();
    await expect(moderator).toHaveURL("/teams");
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Team not found" }),
    ).toBeVisible();
  } finally {
    await admin.close();
  }
});

test("keeps captain alerts available during a ban and hides them for a vacancy", async ({
  page,
  request,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const { team, account } = await createTeam(request, origin, "Ban");
  const headers = await moderatorHeaders(
    page.request,
    origin,
    "RailAlertStaff",
  );
  const ban = await page.request.post(`/api/admin/users/${account.id}/ban`, {
    headers,
    data: {
      reason: "Temporary player restriction",
      durationHours: 24,
      expectedRevision: 0,
    },
  });
  expect(ban.status()).toBe(200);
  const rail = page.getByRole("toolbar", { name: "Admin quick actions" });
  const row = page.getByRole("row").filter({ hasText: team.name });
  const alert = { name: "Send official alert" };
  for (const assigned of [true, false]) {
    if (!assigned)
      sql(`UPDATE teams SET captain_id = NULL WHERE id = '${team.id}'`);
    await page.goto(`/teams/${team.id}`);
    await expect(rail).toBeVisible();
    await expect(page.getByText(/Captain unavailable/)).toBeVisible();
    await expect(page.getByText(account.username, { exact: true })).toHaveCount(
      0,
    );
    await expect(rail.getByRole("button", alert)).toHaveCount(assigned ? 1 : 0);
    await page.goto("/admin/moderation");
    await expect(row).toBeVisible();
    await expect(row.getByRole("button", alert)).toHaveCount(assigned ? 1 : 0);
  }
});

test("reloads a suspension imposed while a captain was revising a rejected team", async ({
  page,
  request,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const { team } = await createTeam(page.request, origin, "Fix");
  const headers = await moderatorHeaders(request, origin, "RailReviewStaff");
  sql(`UPDATE teams SET status = 'rejected' WHERE id = '${team.id}'`);
  await page.goto(`/teams/${team.id}`);
  const resubmit = { name: "Edit and resubmit" };
  await page.getByRole("button", resubmit).click();
  const dialog = page.getByRole("dialog", resubmit);
  await dialog.getByLabel(/^Team name/).fill("Revised lineup");
  const result = await request.post(`/api/admin/teams/${team.id}/status`, {
    headers,
    data: {
      expectedStatus: "active",
      expectedRevision: 0,
      status: "suspended",
      durationHours: 24,
      reason: "Suspended while a revision was open",
    },
  });
  expect(result.status()).toBe(200);
  const profile = await request.get(`/api/teams/${team.id}`);
  const { suspendedUntil } = (await profile.json()).team;
  expect(suspendedUntil).toBeTruthy();
  await dialog.getByRole("button", resubmit).click();
  await expect(
    page.getByText("Pending approval", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".team-notice time")).toHaveAttribute(
    "datetime",
    suspendedUntil,
  );
});

test("supports a timed suspension with a keyboard on a narrow Polish profile", async ({
  page,
  baseURL,
}, info) => {
  const { team, account } = await createTeam(
    page.request,
    new URL(baseURL!).origin,
    "PL",
  );
  sql(
    `UPDATE users SET is_admin = 1, language = 'pl', locale = 'pl-PL', time_zone = 'Europe/Warsaw' WHERE id = '${account.id}'`,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/teams/${team.id}`);
  const rail = page.getByRole("toolbar", { name: "Szybkie akcje admina" });
  const suspend = rail.getByRole("button", { name: "Zawieś drużynę" });
  await expect(suspend).toBeVisible();
  await suspend.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Zawieś drużynę" });
  const duration = dialog.getByLabel("Czas trwania");
  await duration.selectOption({ label: "7 dni" });
  await dialog.getByLabel(/^Powód/).fill("Naruszenie zasad rozgrywek.");
  await page.screenshot({
    path: info.outputPath("suspension-mobile.png"),
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 680 });
  await expect
    .poll(() =>
      rail.evaluate(
        (element) =>
          element.scrollWidth <= element.clientWidth &&
          element.getBoundingClientRect().right <= innerWidth,
      ),
    )
    .toBe(true);
});

test("keeps local preview actions separate and removes the rail after administrator revocation", async ({
  page,
  baseURL,
}) => {
  const { team, account } = await createTeam(
    page.request,
    new URL(baseURL!).origin,
    "Two",
  );
  const rail = page.getByRole("toolbar", { name: "Admin quick actions" });
  await page.goto("/teams/polar-echo");
  await page
    .getByRole("group", { name: "Preview mode" })
    .getByRole("button", { name: "Admin", exact: true })
    .click();
  await expect(rail.getByText("Local preview")).toBeVisible();
  await rail.getByRole("button", { name: "Mark under review" }).click();
  await expect(
    rail.getByRole("button", { name: "Clear review flag" }),
  ).toBeVisible();
  await page.goto(`/teams/${team.id}`);
  const heading = page.getByRole("heading", { name: team.name });
  await expect(heading).toBeVisible();
  await expect(rail).toHaveCount(0);

  sql(`UPDATE users SET is_admin = 1 WHERE id = '${account.id}'`);
  await page.reload();
  await rail.getByRole("button", { name: "Mark under review" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel(/^Reason/)
    .fill("Cannot be applied after revocation.");
  sql(`UPDATE users SET is_admin = 0 WHERE id = '${account.id}'`);
  const response = page.waitForResponse(`**/api/admin/teams/${team.id}/status`);
  await dialog.getByRole("button", { name: "Confirm" }).click();
  expect((await response).status()).toBe(403);
  await expect(rail).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await expect(heading).toBeVisible();
  const result = await page.request.get(`/api/teams/${team.id}`);
  const current = (await result.json()).team;
  expect(current.moderationStatus).toBe("active");
  expect(current).not.toHaveProperty("adminModeration");
});
