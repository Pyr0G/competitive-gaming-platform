import { expect, test, type Page } from "@playwright/test";
import { registerUsingApi } from "./account-mail";
import { sql } from "./database";

async function createTeam(page: Page, origin: string, suffix: string) {
  const signup = await registerUsingApi(
    page.request,
    origin,
    `RailCaptain${suffix}`,
    "Synthetic rail captain password 42!",
  );
  expect(signup.status()).toBe(201);
  const { account, csrfToken } = await signup.json();
  const headers = { Origin: origin, "X-CSRF-Token": csrfToken };
  const created = await page.request.post("/api/teams", {
    headers,
    data: { name: `Rail Lineup ${suffix}`, tag: `RL${suffix}` },
  });
  expect(created.status()).toBe(201);
  const { team } = await created.json();
  return { team, account, headers };
}

test.beforeEach(() => {
  sql("DELETE FROM rate_limits");
});

test("moderates a stored team from its profile and refreshes a stale decision", async ({
  page,
  browser,
  baseURL,
}, info) => {
  const origin = new URL(baseURL!).origin;
  const { team } = await createTeam(page, origin, "One");
  const profile = `/teams/${team.id}`;
  const admin = await browser.newContext({ baseURL });
  try {
    const signup = await registerUsingApi(
      admin.request,
      origin,
      "RailModerator",
      "Synthetic rail administrator password 42!",
    );
    expect(signup.status()).toBe(201);
    const { account, csrfToken } = await signup.json();
    sql(`UPDATE users SET is_admin = 1 WHERE id = '${account.id}'`);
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
      headers: { Origin: origin, "X-CSRF-Token": csrfToken },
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

test("supports a timed suspension with a keyboard on a narrow Polish profile", async ({
  page,
  baseURL,
}, info) => {
  const { team, account } = await createTeam(
    page,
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
    page,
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
