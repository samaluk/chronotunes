import { test, chromium, expect, type Browser, type Page } from "@playwright/test";

// The separate, disposable Convex instance has four fictional tracks, all with
// youtubeVideoId "unavailable". Never let a fixture connect to another backend.
const app = "http://127.0.0.1:37856";
const backend = "ws://127.0.0.1:37853";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function seat(browser: Browser, name: string, errors: string[]) {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(10000);
  await page.context().addCookies([{ name: "locale", value: "en", url: app }]);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin === app) await route.continue();
    else await route.abort();
  });
  await page.routeWebSocket("**/*", (socket) => {
    if (new URL(socket.url()).origin === backend) socket.connectToServer();
    else {
      errors.push("Unexpected socket");
      void socket.close();
    }
  });
  await page.goto(app);
  await expect(button(page, "Create Game")).toBeEnabled();
  await page.getByLabel("Display Name").fill(name);
  return page;
}

async function join(page: Page, code: string) {
  await button(page, "Join Game").click();
  await page.getByRole("textbox", { name: "Lobby Code" }).pressSequentially(code.toLowerCase());
  await button(page, "Join Game").click();
  await page.waitForURL(`**/lobby/${code}`);
}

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
    const host = await seat(browser, "Sol", errors);
    const kai = await seat(browser, "Kai", errors);
    const lou = await seat(browser, "Lou", errors);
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
