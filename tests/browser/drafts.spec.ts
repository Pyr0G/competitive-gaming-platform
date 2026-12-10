import { expect, test, type Page } from "@playwright/test";

async function register(page: Page, username: string, password: string) {
  await page.getByLabel(/^Username/).fill(username);
  await page
    .getByLabel(/^Email address/)
    .fill(`${username.toLowerCase()}@example.com`);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByLabel("Confirm password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

test("resumes a guest team draft after signup and a recruitment draft after sign-in", async ({
  page,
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
  await register(page, username, password);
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
