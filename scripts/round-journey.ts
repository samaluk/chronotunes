import { test, chromium, expect, type Page } from "@playwright/test";

import { button, seat, join } from "./room-browser";
async function place(pages: Page[]) {
  const turn = await Promise.any(
    pages.map(async (page) => {
      await button(page, "Confirm Placement").waitFor();
      return page;
    }),
  );
  await turn.keyboard.press("ArrowDown");
  await button(turn, "Confirm Placement").click();
  return pages.filter((page) => page !== turn);
}

test("three independent sessions contend for one slot, reveal, exhaust the catalog and replay", async () => {
  const browser = await chromium.launch();
  const errors: string[] = [];
  try {
    const { page: host } = await seat(
      await browser.newContext({ serviceWorkers: "block" }),
      "Sol",
      errors,
    );
    const { page: kai } = await seat(
      await browser.newContext({ serviceWorkers: "block" }),
      "Kai",
      errors,
    );
    const { page: lou } = await seat(
      await browser.newContext({ serviceWorkers: "block" }),
      "Lou",
      errors,
    );
    const pages = [host, kai, lou];
    await button(host, "Create Game").click();
    await host.waitForURL("**/lobby/*");
    const code = new URL(host.url()).pathname.split("/").at(-1);
    if (!code) throw new Error("No lobby code");
    await Promise.all([join(kai, code), join(lou, code)]);
    await expect(host.getByText("3 players ready")).toBeVisible();
    await button(host, "Game Settings").click();
    await expect(host.getByRole("slider")).toHaveCount(6);
    await button(host, "Start Game").click();
    await Promise.all(
      pages.map((page) => expect(page.getByText("Video unavailable")).toBeVisible()),
    );
    await kai.reload();
    await expect(kai.getByText("Video unavailable")).toBeVisible();
    await kai.getByRole("button", { name: /^(TURN )?Lou / }).click();
    await expect(kai.getByRole("dialog")).toContainText("Cloud Count");
    await kai.keyboard.press("Escape");
    await expect(kai.getByRole("dialog")).toHaveCount(0);
    const bettors = await place(pages);
    await button(bettors[0], "Don't bet").click();
    await expect(bettors[0].getByText("You declined to bet")).toBeVisible();
    await Promise.all(bettors.map((page) => button(page, "Open slot").click()));
    await Promise.all(bettors.map((page) => expect(button(page, "Confirm Bet")).toBeEnabled()));
    await button(bettors[0], "Confirm Bet").click();
    await expect(bettors[1].getByText("Preview discarded")).toBeVisible();
    await button(bettors[1], "Don't bet").click();
    await button(host, "Resolve Round").click();
    await expect(host.getByRole("dialog")).toContainText("Cloud Count");
    await button(host, "Start Next Round").click();
    await expect(host.getByText("Game Over!")).toBeVisible();
    await button(host, "Play Again").click();
    await expect(button(host, "Start Game")).toBeEnabled();
    await button(host, "Leave").click();
    await expect(host.getByLabel("Display Name")).toHaveValue("Sol");
    const successor = await Promise.any(
      [kai, lou].map(async (page) => {
        await button(page, "Start Game").waitFor();
        return page;
      }),
    );
    await button(successor, "Start Game").click();
    await expect(successor.getByText("Video unavailable")).toBeVisible();
    expect(errors).toStrictEqual([]);
  } finally {
    await browser.close();
  }
});
