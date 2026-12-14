import { expect, test } from "@playwright/test";

for (const sample of [
  {
    id: "winter-cup~r1~m1",
    language: "en",
    label: "Sample match",
    footer: "Simulated final score",
  },
  {
    id: "winter-cup~r2~m1",
    language: "pl",
    label: "Przykładowy mecz",
    footer: "Symulacja meczu w toku",
  },
]) {
  test(`exports a labeled sample PNG without a public link in ${sample.language}`, async ({
    page,
  }) => {
    if (sample.language === "pl") {
      await page.setViewportSize({ width: 375, height: 812 });
    }
    await page.addInitScript((language) => {
      localStorage.setItem("cgp.demo.enabled", "true");
      localStorage.setItem(
        "cgp.preferences",
        JSON.stringify({ language, region: "PL", timeZone: "UTC" }),
      );
    }, sample.language);
    await page.goto(`/matches/${sample.id}`);
    const scoreboard = page.locator(".scoreboard");
    await expect(scoreboard.getByText(sample.label)).toBeVisible();
    await expect(
      scoreboard.getByRole("button", {
        name: /Copy public link|Kopiuj link publiczny/,
      }),
    ).toHaveCount(0);

    const labels = await page.evaluateHandle(() => {
      const drawn: string[] = [];
      const original = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (...args) {
        if (this.canvas.width === 1200 && this.canvas.height === 630) {
          drawn.push(args[0]);
        }
        original.apply(this, args);
      };
      return drawn;
    });
    await scoreboard.getByRole("button", { name: /PNG/ }).click();
    const dialog = page.getByRole("dialog");
    const image = dialog.getByRole("img", { name: new RegExp(sample.label) });
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute("src", /^data:image\/png;base64,/);
    const text = await labels.jsonValue();
    expect(text).toContain(sample.label.toUpperCase());
    expect(text).toContain(sample.footer);
    expect(text.join(" ")).not.toMatch(
      /verified match|zweryfikowany mecz|\/matches\//i,
    );
    await expect(
      dialog.getByRole("button", { name: /Copy image|Kopiuj obraz/ }),
    ).toBeEnabled();
    const download = page.waitForEvent("download");
    await dialog.getByRole("link", { name: /PNG/ }).click();
    expect((await download).suggestedFilename()).toMatch(/\.png$/);
  });
}
