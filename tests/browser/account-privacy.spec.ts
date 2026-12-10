import { expect, test } from "@playwright/test";
import { text } from "node:stream/consumers";
import type { ExportPage } from "../../shared/account-export";
import { registerUsingApi } from "./account-mail";
import { sql } from "./database";

test("downloads the owner's JSON file, reviews deletion and signs out permanently", async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const password = "Synthetic account privacy password 42!";
  const username = "BrowserPrivacyPlayer";
  expect(
    (await registerUsingApi(page.request, origin, username, password)).status(),
  ).toBe(201);
  sql(`INSERT INTO users(id,username,username_key,email,email_key,password_hash)
    VALUES('11111111-1111-4111-8111-111111111119','ExportBrowserPeer','exportbrowserpeer','exportbrowserpeer@example.com','exportbrowserpeer@example.com','disabled');
    INSERT INTO conversations(id,user_low,user_high)
    SELECT '11111111-1111-4111-8111-111111111118',min(id,'11111111-1111-4111-8111-111111111119'),max(id,'11111111-1111-4111-8111-111111111119') FROM users WHERE username='BrowserPrivacyPlayer';
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<101)
    INSERT INTO messages(conversation_id,sender_id,body,client_id)
    SELECT '11111111-1111-4111-8111-111111111118', users.id, 'Practice '||i, 'fixture-'||i FROM n,users WHERE username='BrowserPrivacyPlayer';
    INSERT INTO messages(conversation_id,sender_id,body,client_id) VALUES('11111111-1111-4111-8111-111111111118','11111111-1111-4111-8111-111111111119','Private incoming text','peer-message');`);
  await page.goto("/account");
  const section = page.getByRole("region", { name: "Account privacy" });
  await section.getByRole("button", { name: "Download my data" }).click();
  const downloadDialog = page.getByRole("dialog", { name: "Download my data" });
  await expect(downloadDialog.getByLabel("Current password")).toBeFocused();
  await downloadDialog.getByLabel("Current password").fill(password);
  const event = page.waitForEvent("download");
  await downloadDialog
    .getByRole("button", { name: "Download my data" })
    .click();
  const download = await event;
  expect(download.suggestedFilename()).toBe("cgp-account.json");
  const file = await download.createReadStream();
  const archive = JSON.parse(await text(file!)) as ExportPage;
  expect(archive.account.username).toBe(username);
  expect(archive.account.email).toBe("browserprivacyplayer@example.com");
  expect(archive.messages.map(({ body }) => body)).toEqual(
    Array.from({ length: 101 }, (_, index) => "Practice " + (index + 1)),
  );
  expect(
    new Set(archive.messages.map(({ conversation }) => conversation)).size,
  ).toBe(1);
  expect(archive.continuation).toBeUndefined();
  await expect(section.getByRole("status")).toBeVisible();

  await page.setViewportSize({ width: 360, height: 740 });
  const start = section.getByRole("button", { name: "Delete my account" });
  await start.click();
  const confirmation = page.getByRole("dialog", { name: "Delete my account" });
  await expect(confirmation).toContainText("immediate and permanent");
  await expect(confirmation).toContainText("90 days");
  await expect(confirmation).toContainText("A solo team disbands");
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(start).toBeFocused();
  await page
    .getByRole("contentinfo")
    .getByRole("button", { name: "Language & region" })
    .click();
  const locale = page.getByRole("dialog", { name: "Language & region" });
  await locale.getByRole("combobox", { name: "Language", exact: true }).click();
  await page.getByRole("option", { name: "Polski", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Zamknij", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Usuń moje konto", exact: true })
    .click();
  const polishDialog = page.getByRole("dialog", { name: "Usuń moje konto" });
  await expect(polishDialog).toContainText("90 dni");
  await polishDialog.getByLabel("Obecne hasło").fill(password);
  await polishDialog
    .getByRole("button", { name: "Trwale usuń moje konto" })
    .click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Twoje konto CGP zostało usunięte." }),
  ).toBeVisible();
  expect(await (await page.request.get("/api/auth/me")).json()).toMatchObject({
    account: null,
  });
});

test("localizes an erased news author while preserving a matching legacy display name", async ({
  page,
}) => {
  const author = "44444444-4444-4444-8444-444444444401";
  const legacy = "44444444-4444-4444-8444-444444444402";
  const deletedPost = "44444444-4444-4444-8444-444444444403";
  const legacyPost = "44444444-4444-4444-8444-444444444404";
  try {
    sql(`INSERT INTO users(id,username,username_key,email,email_key,password_hash) VALUES
      ('${author}','FormerNewsWriter','formernewswriter','writer@example.com','writer@example.com','disabled'),
      ('${legacy}','Deleted player','deleted player','legacy-writer@example.com','legacy-writer@example.com','disabled');
      INSERT INTO posts(id,author_id,title,body) VALUES
      ('${deletedPost}','${author}','Former author','First article.'), ('${legacyPost}','${legacy}','Current author','Second article.');
      UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = '${author}';`);
    await page.addInitScript(() => {
      localStorage.setItem(
        "cgp.preferences",
        JSON.stringify({ language: "pl", region: "PL", timeZone: "UTC" }),
      );
    });
    await page.goto("/news/post-" + deletedPost);
    await expect(page.getByText(/Usunięty gracz/)).toBeVisible();
    await page.goto("/news/post-" + legacyPost);
    await expect(page.getByText(/Deleted player/)).toBeVisible();
  } finally {
    sql(`DELETE FROM posts WHERE id IN ('${deletedPost}', '${legacyPost}');
      DELETE FROM users WHERE id IN ('${author}', '${legacy}');`);
  }
});
