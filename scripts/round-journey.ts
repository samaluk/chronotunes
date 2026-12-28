import { test, chromium, expect, type BrowserContextOptions, type Page } from "@playwright/test";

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

async function paste(page: Page, label: string, text: string) {
  const input = page.getByRole("textbox", { name: label });
  await input.focus();
  await input.press("ControlOrMeta+a");
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await input.press("ControlOrMeta+v");
}

test("two players can paste padded names and codes and reopen the same lobby", async ({
  browser,
}) => {
  const errors: string[] = [];
  const options: BrowserContextOptions = {
    serviceWorkers: "block",
    permissions: ["clipboard-read", "clipboard-write"],
  };
  await using first = await browser.newContext(options);
  await using second = await browser.newContext(options);
  const { page: host } = await seat(first, "", errors);
  const { page: guest } = await seat(second, "  Mira ", errors);
  const name = "🌙".repeat(10);
  const field = host.getByRole("textbox", { name: "Display Name" });
  await paste(host, "Display Name", name + "x");
  await button(host, "Create Game").click();
  await expect(host.getByText("Display name must be between 1 and 20 characters")).toBeVisible();
  await paste(host, "Display Name", `  ${name}\u00a0`);
  await expect(field).toHaveValue(`  ${name}\u00a0`);
  await button(host, "Create Game").click();
  await host.waitForURL("**/lobby/*");
  const url = new URL(host.url());
  const code = url.pathname.split("/").at(-1);
  if (!code) throw new Error("Missing room code");
  await button(host, "Copy Code").click();
  await expect(host.getByText("Copied!", { exact: true })).toBeVisible();
  expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(code);
  await button(guest, "Join Game").click();
  const input = guest.getByRole("textbox", { name: "Lobby Code" });
  await input.pressSequentially("ab");
  await expect(input).toHaveValue("ab");
  await paste(guest, "Lobby Code", `${code}x`);
  await expect(input).toHaveValue("");
  await paste(guest, "Lobby Code", "Ａbc234");
  await expect(input).toHaveValue("");
  const padded = `\u00a0${code.toLowerCase()}\ufeff`;
  await paste(guest, "Lobby Code", padded);
  await button(guest, "Join Game").click();
  await guest.waitForURL(host.url());
  await expect(button(host, "Start Game")).toBeEnabled();
  await expect(host.getByText("Mira", { exact: true })).toBeVisible();
  await guest.goto(`${url.origin}/lobby/${encodeURIComponent(padded)}`);
  await expect(guest.getByText(code, { exact: true })).toBeVisible();
  await expect(guest.getByText(name, { exact: true })).toBeVisible();
  await expect(guest.getByText("Waiting for host to start the game...")).toBeVisible();
  await button(guest, "Leave").click();
  await guest.waitForURL(`${url.origin}/`);
  await guest.reload();
  await expect(guest.getByLabel("Display Name")).toHaveValue("Mira");
  await join(guest, code);
  await host.reload();
  await expect(button(host, "Start Game")).toBeEnabled();
  await expect(host.getByText("Mira", { exact: true })).toBeVisible();
  expect(errors).toStrictEqual([]);
});
