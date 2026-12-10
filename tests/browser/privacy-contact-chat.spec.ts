import { expect, test } from "@playwright/test";
import { registerUsingApi } from "./account-mail";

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
    await page.goto(`/players/${sender.account.id}`);
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    const chat = page.getByRole("dialog", { name: "Messages", exact: true });
    const history = chat.getByRole("log");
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
    ).toBeVisible({ timeout: 15000 });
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
