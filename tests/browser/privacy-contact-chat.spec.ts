import { expect, test } from "@playwright/test";
import { registerUsingApi } from "./account-mail";
import { sql } from "./database";

test("publishes the Steam notice and storage countries to guests in English and Polish", async ({
  page,
}) => {
  let countries = ["PL", "DE"];
  await page.route("**/api/steam/privacy", (route) =>
    route.fulfill({ json: { countries } }),
  );
  await page.goto("/");
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name: "Privacy policy" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Privacy policy" }),
  ).toBeInViewport();
  await page.getByRole("link", { name: "Steam data and privacy" }).click();
  await expect(page).toHaveURL("/privacy#steam");
  const notice = page.getByRole("region", { name: "Steam data and privacy" });
  await expect(notice).toContainText("Poland and Germany");
  await expect(notice).toContainText("OpenID");
  await expect(notice).toContainText("SteamID64");
  await expect(notice).toContainText("Cloudflare D1");
  await expect(notice).toContainText("unsolicited marketing");
  const terms = notice.getByRole("link", {
    name: "Steam Web API Terms of Use",
  });
  await expect(terms).toHaveAttribute(
    "href",
    "https://steamcommunity.com/dev/apiterms",
  );
  await expect(terms).not.toHaveAttribute("rel", /nofollow/);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.evaluate(() => {
    localStorage.setItem(
      "cgp.preferences",
      JSON.stringify({ language: "pl", region: "PL", timeZone: "UTC" }),
    );
  });
  await page.reload();
  const polish = page.getByRole("region", { name: "Dane Steam i prywatność" });
  await expect(polish.getByRole("heading", { level: 2 })).toBeInViewport();
  await expect(polish).toContainText("Polska i Niemcy");
  await expect(polish).toContainText("wycofać zgodę");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  countries = [];
  await page.reload();
  await expect(polish).toContainText(
    "Nie potwierdzono krajów przechowywania danych",
  );
  await expect(polish).not.toContainText("Polska i Niemcy");
  await page
    .getByRole("main")
    .getByRole("link", { name: "Wnioski dotyczące prywatności" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Wnioski dotyczące prywatności" }),
  ).toBeInViewport();
  await expect(page.getByLabel("Twój adres e-mail do kontaktu")).toBeVisible();
});

test("sends a private request from the footer while signed out", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name: "Privacy requests" })
    .click();
  await page
    .getByLabel("Email where we can reach you")
    .fill("privacy-contact@example.com");
  await page
    .getByRole("combobox", { name: "Request", exact: true })
    .selectOption("access");
  await page.getByRole("button", { name: "Send private request" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText(
    "Your request has been received",
  );
});

test("redacts an open conversation when its other participant deletes their account", async ({
  page,
  browser,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const password = "Synthetic account privacy password 42!";
  const other = await browser.newContext({ baseURL });
  try {
    const recipient = await (
      await registerUsingApi(
        page.request,
        origin,
        "PrivacyChatReader",
        password,
      )
    ).json();
    const sender = await (
      await registerUsingApi(
        other.request,
        origin,
        "PrivacyChatWriter",
        password,
      )
    ).json();
    const headers = { Origin: origin, "X-CSRF-Token": sender.csrfToken };
    const conversation = await other.request.post("/api/conversations", {
      headers,
      data: { playerId: recipient.account.id },
    });
    const { conversationId } = await conversation.json();
    const sent = await other.request.post(
      `/api/conversations/${conversationId}/messages`,
      {
        headers,
        data: {
          body: "A message that will be erased",
          clientId: crypto.randomUUID(),
        },
      },
    );
    expect(sent.ok()).toBe(true);
    sql("UPDATE users SET is_admin = 1 WHERE username = 'PrivacyChatReader'");
    const noticeText = "Synthetic notice for the scheduled review";
    const notice = await page.request.post(
      `/api/admin/users/${sender.account.id}/review`,
      {
        headers: { Origin: origin, "X-CSRF-Token": recipient.csrfToken },
        data: {
          requestId: crypto.randomUUID(),
          meetingAt: "2040-06-15T13:40Z",
          message: noticeText,
        },
      },
    );
    expect(notice.status()).toBe(200);
    await page.goto(`/players/${sender.account.id}`);
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    const chat = page.getByRole("dialog", { name: "Messages", exact: true });
    const history = chat.getByRole("log");
    await expect(history).toContainText(noticeText);
    await expect(
      history.getByText("A message that will be erased"),
    ).toBeVisible();
    await chat
      .getByRole("textbox", { name: "Message", exact: true })
      .fill("My own reply");
    await chat
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    await expect(history.getByText("My own reply")).toBeVisible();
    const deleted = await other.request.post("/api/account/privacy/delete", {
      headers,
      data: { currentPassword: password, confirm: true },
    });
    expect(deleted.status()).toBe(204);
    await expect(
      history.getByText("Message deleted", { exact: true }),
    ).toHaveCount(2, { timeout: 15000 });
    await expect(history).not.toContainText(noticeText);
    await expect(chat).not.toContainText("A message that will be erased");
    await expect(history.getByText("My own reply")).toBeVisible();
    await expect(
      chat.getByRole("button", { name: "Report message" }),
    ).toHaveCount(0);
    await expect(chat.getByRole("textbox", { name: "Message" })).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test("refreshes an open, paginated unread list when a sender erases their account", async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  expect(
    (
      await registerUsingApi(
        page.request,
        origin,
        "PrivacyInboxViewer",
        "Synthetic inbox password 42!",
      )
    ).status(),
  ).toBe(201);
  sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<21)
    INSERT INTO users(id,username,username_key,email,email_key,password_hash)
    SELECT printf('10000000-0000-4000-8000-%012d',i), 'NoticePeer'||i, 'noticepeer'||i,
      'notice'||i||'@example.com', 'notice'||i||'@example.com', 'disabled' FROM n;
    INSERT INTO conversations(id,user_low,user_high)
    SELECT '2'||substr(p.id,2), min(p.id,viewer.id), max(p.id,viewer.id)
    FROM users p, users viewer WHERE p.username GLOB 'NoticePeer[0-9]*' AND viewer.username='PrivacyInboxViewer';
    INSERT INTO messages(conversation_id,sender_id,body,client_id)
    SELECT '2'||substr(id,2),id,'Practice note from '||username,'fixture' FROM users
    WHERE username GLOB 'NoticePeer[0-9]*' ORDER BY id;`);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Open notifications", exact: true })
    .click();
  const panel = page.getByRole("dialog", { name: "Notifications" });
  const more = panel.getByRole("button", { name: "Load more" });
  await more.click();
  await expect(
    panel.getByText("Practice note from NoticePeer1", { exact: true }),
  ).toBeVisible();
  await expect(more).toHaveCount(0);
  sql(
    "UPDATE users SET deleted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE username='NoticePeer1'",
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(more).toBeVisible({ timeout: 30000 });
  await more.click();
  await expect(
    panel.getByText("Message deleted", { exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText("Practice note from NoticePeer1", { exact: true }),
  ).toHaveCount(0);
});
