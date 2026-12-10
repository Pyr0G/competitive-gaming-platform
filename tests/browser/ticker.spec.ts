import { expect, test } from "@playwright/test";

test("opens the match showing at the end of the ticker loop", async ({
  page,
}) => {
  await page.goto("/");
  const ticker = page.getByRole("region", { name: "Sample match scores" });
  const first = ticker.getByRole("link").first();
  const href = await first.getAttribute("href");
  await ticker.locator(".ticker-track").evaluate((track) => {
    const [animation] = track.getAnimations();
    animation.pause();
    animation.currentTime = Number(animation.effect!.getTiming().duration) - 1;
  });
  const repeated = first.locator(".ticker-clone");
  await expect(repeated).toBeInViewport({ ratio: 0.9 });
  await repeated.click();
  await expect(page).toHaveURL(href!);
});

test("tabs through each match once and respects reduced motion", async ({
  page,
}) => {
  await page.goto("/");
  const ticker = page.getByRole("region", { name: "Sample match scores" });
  const links = ticker.getByRole("link");
  await links.first().focus();
  const destinations = await links.evaluateAll((items) =>
    items.map((item) => item.getAttribute("href")),
  );
  expect(new Set(destinations).size).toBe(destinations.length);
  for (let index = 0; index < destinations.length; index++) {
    await expect(links.nth(index)).toBeFocused();
    await expect(links.nth(index)).toBeInViewport();
    await expect(ticker.locator(".ticker-track")).toHaveCSS(
      "animation-name",
      "none",
    );
    await page.keyboard.press("Tab");
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(ticker.locator(".ticker-clone").first()).toBeHidden();
  await expect(ticker.locator(".ticker-track")).toHaveCSS(
    "animation-name",
    "none",
  );
});

test.describe("touch ticker", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("opens a match from the scrollable list", async ({ page }) => {
    await page.goto("/");
    const ticker = page.getByRole("region", { name: "Sample match scores" });
    await expect(ticker.locator(".ticker-track")).toHaveCSS(
      "animation-name",
      "none",
    );
    const last = ticker.getByRole("link").last();
    const href = await last.getAttribute("href");
    await last.scrollIntoViewIfNeeded();
    await last.tap();
    await expect(page).toHaveURL(href!);
  });
});
