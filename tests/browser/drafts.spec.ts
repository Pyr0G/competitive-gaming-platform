import { expect, test } from "@playwright/test";
import { inboxLink, register, registerUsingApi } from "./account-mail";
import { sql } from "./database";

test("keeps the latest guest team action and clears an abandoned invitation", async ({
  page,
}) => {
  await page.goto("/teams");
  await page
    .locator(".section-toolbar")
    .getByRole("button", { name: "Create team" })
    .click();
  const team = page.getByRole("dialog", { name: "Create team" });
  await team.getByLabel(/^Team name/).fill("Abandoned Lineup");
  await team.getByLabel(/^Tag/).fill("ALP");
  await team.getByRole("button", { name: "Create team" }).click();
  await expect(page).toHaveURL("/register?next=/teams");
  const code = crypto.randomUUID();
  await page.goto(`/teams#invite=${code}`);
  const invite = page.getByRole("dialog", { name: "Join a team" });
  await expect(invite.getByLabel("Invitation code or link")).toHaveValue(code);
  await expect(page).toHaveURL("/teams");
  await invite.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/login?next=/teams");
  const drafts = () =>
    page.evaluate(() => [
      sessionStorage.getItem("cgp.draft.team"),
      sessionStorage.getItem("cgp.draft.invitation"),
    ]);
  expect(await drafts()).toEqual([null, JSON.stringify(code)]);
  await page.goto("/teams");
  await expect.poll(drafts).toEqual([null, null]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("resumes a guest team draft after signup and a recruitment draft after sign-in", async ({
  page,
  context,
}) => {
  const username = "DraftCaptain";
  const password = "Synthetic draft password 42!";
  await page.goto("/teams");
  await page
    .locator(".section-toolbar")
    .getByRole("button", { name: "Create team" })
    .click();
  const team = page.getByRole("dialog", { name: "Create team" });
  await team.getByLabel(/^Team name/).fill("Draft Roster");
  await team.getByLabel(/^Tag/).fill("DRFT");
  await team.getByRole("group", { name: "Game" }).getByText("Valorant").click();
  await team.getByRole("button", { name: "Create team" }).click();
  await expect(page).toHaveURL(/\/register\?next=\/teams$/);
  const mailTab = await context.newPage();
  await register(page, username, password, "draftcaptain@example.com", mailTab);
  await expect(mailTab).toHaveURL(/\/account$/);
  await mailTab.close();
  await expect(page).toHaveURL(/\/teams$/);
  await expect(team.getByLabel(/^Team name/)).toHaveValue("Draft Roster");
  await expect(team.getByLabel(/^Tag/)).toHaveValue("DRFT");
  await expect(team.getByRole("radio", { name: "Valorant" })).toBeChecked();
  await team.getByRole("button", { name: "Create team" }).click();
  await expect(
    page.getByRole("heading", { name: "Draft Roster" }),
  ).toBeVisible();
  await page.locator('summary[aria-label="Your account"]').click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/recruitment");
  await page
    .locator(".section-toolbar")
    .getByRole("button", { name: "Create listing" })
    .click();
  const listing = page.getByRole("dialog", { name: "Create listing" });
  const description = "Available for weekend practices.";
  await listing.getByLabel("Listing type").selectOption("team");
  await listing.getByLabel(/^Headline/).fill("Weekend roster");
  await listing
    .getByRole("group", { name: "Game" })
    .getByText("Valorant")
    .click();
  await listing.getByLabel("Role").selectOption("support");
  await listing.getByLabel("Level").fill("7");
  await listing.getByLabel("Description").fill(description);
  await listing.getByRole("button", { name: "Create listing" }).click();
  await page
    .locator(".auth-switch")
    .getByRole("link", { name: "Sign in" })
    .click();
  await expect(page).toHaveURL(/\/login\?next=\/recruitment$/);
  await page.reload();
  await page.getByLabel("Username or email").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/recruitment$/);
  await expect(listing.getByLabel("Listing type")).toHaveValue("team");
  await expect(listing.getByLabel(/^Headline/)).toHaveValue("Weekend roster");
  await expect(listing.getByRole("radio", { name: "Valorant" })).toBeChecked();
  await expect(listing.getByLabel("Role")).toHaveValue("support");
  await expect(listing.getByLabel("Level")).toHaveValue("7");
  await expect(listing.getByLabel("Description")).toHaveValue(description);
  await listing.locator("form").getByRole("button", { name: "Close" }).click();
  await expect(listing).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Recruitment", exact: true }),
  ).toBeVisible();
  await expect(listing).toHaveCount(0);
  await page.goto("/login?next=//example.invalid");
  await expect(page).toHaveURL(/\/account$/);
});

test("keeps only the requested draft and discards it when the owner signs out from another tab", async ({
  page,
  context,
}) => {
  const password = "Synthetic handoff password 42!";
  await page.goto("/recruitment");
  await page
    .locator(".section-toolbar")
    .getByRole("button", { name: "Create listing" })
    .click();
  const listing = page.getByRole("dialog", { name: "Create listing" });
  await listing.getByLabel("Description").fill("An unfinished guest listing.");
  await listing.getByRole("button", { name: "Create listing" }).click();
  await expect(page).toHaveURL(/\/register\?next=\/recruitment$/);
  await page.goto("/teams");
  await page
    .locator(".section-toolbar")
    .getByRole("button", { name: "Create team" })
    .click();
  const team = page.getByRole("dialog", { name: "Create team" });
  await team.getByLabel(/^Team name/).fill("Unpublished Roster");
  await team.getByLabel(/^Tag/).fill("UNPUB");
  await team.getByRole("button", { name: "Create team" }).click();
  await register(page, "HandoffCaptain", password);
  await expect(team.getByLabel(/^Team name/)).toHaveValue("Unpublished Roster");
  await page.goto("/recruitment");
  await expect(
    page.getByRole("heading", { name: "Recruitment", exact: true }),
  ).toBeVisible();
  await expect(listing).toHaveCount(0);
  await page.goto("/teams");
  await expect(team.getByLabel(/^Team name/)).toHaveValue("Unpublished Roster");

  const otherTab = await context.newPage();
  await otherTab.goto("/");
  await otherTab.locator('summary[aria-label="Your account"]').click();
  await otherTab.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Sign in to browse teams" }),
  ).toBeVisible();
  await expect(team).toHaveCount(0);
  await otherTab.goto("/register");
  await register(otherTab, "HandoffPlayer", password);
  await expect(otherTab).toHaveURL(/\/account$/);
  await expect(page.getByLabel("Search teams by name or tag")).toBeVisible();
  await expect(team).toHaveCount(0);
  await page
    .locator(".section-toolbar")
    .getByRole("button", { name: "Create team" })
    .click();
  await expect(team.getByLabel(/^Team name/)).toHaveValue("");
  await expect(team.getByLabel(/^Tag/)).toHaveValue("");
});

test("keeps failed guest drafts editable and completes signed-in team creation with storage denied", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new DOMException("Session storage is disabled.", "SecurityError");
      },
    });
  });
  await page.goto("/recruitment");
  await page
    .locator(".section-toolbar")
    .getByRole("button", { name: "Create listing" })
    .click();
  const listing = page.getByRole("dialog", { name: "Create listing" });
  await listing.getByLabel("Description").fill("Available on weekends.");
  await listing.getByRole("button", { name: "Create listing" }).click();
  await expect(listing.getByRole("alert")).toContainText(
    "Your browser could not save this draft",
  );
  await expect(listing.getByLabel("Description")).toHaveValue(
    "Available on weekends.",
  );
  await listing.getByRole("button", { name: "Close", exact: true }).click();
  await expect(listing).toHaveCount(0);

  await page.goto("/teams");
  const openTeam = page
    .locator(".section-toolbar")
    .getByRole("button", { name: "Create team" });
  await openTeam.click();
  const team = page.getByRole("dialog", { name: "Create team" });
  await team.getByLabel(/^Team name/).fill("Storage Free Team");
  await team.getByLabel(/^Tag/).fill("SFT");
  await team.getByRole("button", { name: "Create team" }).click();
  await expect(team.getByRole("alert")).toContainText(
    "Your browser could not save this draft",
  );
  await expect(team.getByLabel(/^Team name/)).toHaveValue("Storage Free Team");
  await page.keyboard.press("Escape");
  await expect(team).toHaveCount(0);

  await page.goto("/register");
  await register(page, "StorageFreeCaptain", "Synthetic storage password 42!");
  await expect(page).toHaveURL(/\/account$/);
  await page.goto("/teams");
  await openTeam.click();
  await team.getByLabel(/^Team name/).fill("Storage Free Team");
  await team.getByLabel(/^Tag/).fill("SFT");
  await team.getByRole("button", { name: "Create team" }).click();
  await expect(page).toHaveURL(/\/teams\/[a-f0-9-]+$/);
  await expect(
    page.getByRole("heading", { name: "Storage Free Team" }),
  ).toBeVisible();
  await expect(
    page.getByText("Pending approval", { exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe("drafts after password recovery", () => {
  test.beforeEach(() => {
    sql(
      "DELETE FROM rate_limits; DELETE FROM activation_mail_budget; DELETE FROM recovery_mail_budget;",
    );
  });

  for (const flow of [
    "same tab",
    "separate tab",
    "different account",
  ] as const) {
    test(`handles a guest recruitment draft after recovery with ${flow}`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      const username = "Draft" + flow.replaceAll(" ", "");
      const email = username.toLowerCase() + "@example.com";
      const password = "Synthetic original draft passphrase!";
      const replacement = "Synthetic recovered draft passphrase!";
      const origin = new URL(baseURL!).origin;
      expect(
        (await registerUsingApi(request, origin, username, password)).status(),
      ).toBe(201);
      if (flow === "different account") {
        expect(
          (
            await registerUsingApi(request, origin, "OtherDraftUser", password)
          ).status(),
        ).toBe(201);
      }

      await page.goto("/recruitment");
      const openListing = page
        .locator(".section-toolbar")
        .getByRole("button", { name: "Create listing" });
      await openListing.click();
      const listing = page.getByRole("dialog", { name: "Create listing" });
      await listing.getByLabel("Description").fill("Weekend roster draft");
      await listing.getByRole("button", { name: "Create listing" }).click();
      await page
        .locator(".auth-switch")
        .getByRole("link", { name: "Sign in" })
        .click();
      await page.getByRole("link", { name: "Forgot your password?" }).click();
      await expect(page).toHaveURL(/\/forgot-password\?next=\/recruitment$/);
      await page.getByLabel("Email address", { exact: true }).fill(email);
      const requested = page.waitForResponse("**/api/auth/recovery/request");
      await page.getByRole("button", { name: "Send reset link" }).click();
      expect((await requested).status()).toBe(202);

      const mailTab = flow === "separate tab" ? await context.newPage() : page;
      await mailTab.goto(inboxLink(email, "recovery", origin));
      await mailTab.getByLabel(/^New password/).fill(replacement);
      await mailTab
        .getByLabel("Confirm password", { exact: true })
        .fill(replacement);
      await mailTab.getByRole("button", { name: "Reset password" }).click();
      await mailTab
        .getByRole("main")
        .getByRole("link", { name: "Sign in" })
        .click();
      await mailTab
        .getByLabel("Username or email")
        .fill(flow === "different account" ? "OtherDraftUser" : username);
      await mailTab
        .getByLabel("Password", { exact: true })
        .fill(flow === "different account" ? password : replacement);
      await mailTab.getByRole("button", { name: "Sign in" }).click();

      if (flow === "different account") {
        await expect(page).toHaveURL(/\/account$/);
        await page.goto("/recruitment");
        await expect(listing).toHaveCount(0);
        await openListing.click();
        await expect(listing.getByLabel("Description")).toHaveValue("");
      } else {
        if (flow === "separate tab")
          await expect(mailTab).toHaveURL(/\/account$/);
        await expect(page).toHaveURL(/\/recruitment$/);
        await expect(listing.getByLabel("Description")).toHaveValue(
          "Weekend roster draft",
        );
      }
    });
  }
});

test("clears account drafts when a tab returns after erasure and preserves guest drafts", async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const password = "Synthetic cold tab password 42!";
  const registration = await registerUsingApi(
    page.request,
    origin,
    "ColdTabOwner",
    password,
  );
  expect(registration.status()).toBe(201);
  const { account, csrfToken } = await registration.json();
  await page.goto("/account");
  await expect(
    page.getByRole("button", { name: "Delete my account", exact: true }),
  ).toBeVisible();
  const owned = [
    "cgp.draft.team." + account.id,
    "cgp.draft.recruit." + account.id,
  ];
  await page.evaluate((keys) => {
    keys.forEach((key) => sessionStorage.setItem(key, "private draft"));
  }, owned);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Delete my account", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      (keys) => keys.map((key) => sessionStorage.getItem(key)),
      owned,
    ),
  ).toEqual(["private draft", "private draft"]);
  await page.evaluate(() =>
    sessionStorage.setItem("cgp.draft.team", "guest draft"),
  );

  await page.goto("about:blank");
  const erased = await page.request.post(
    origin + "/api/account/privacy/delete",
    {
      headers: { Origin: origin, "X-CSRF-Token": csrfToken },
      data: { currentPassword: password, confirm: true },
    },
  );
  expect(erased.status()).toBe(204);
  await page.goto("/login");
  await expect
    .poll(() =>
      page.evaluate(
        (keys) =>
          [...keys, "cgp.draft.team"].map((key) => sessionStorage.getItem(key)),
        owned,
      ),
    )
    .toEqual([null, null, "guest draft"]);
});
