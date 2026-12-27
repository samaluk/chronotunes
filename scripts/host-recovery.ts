import { chromium, expect, type Browser, type Page } from "@playwright/test";
import { ConvexHttpClient } from "convex/browser";
import { validate } from "convex-helpers/validators";
import { vSessionId } from "convex-helpers/server/sessions";
import { api } from "../convex/_generated/api.js";

// The separate, disposable Convex instance has four fictional tracks, all with
// youtubeVideoId "unavailable". Never let a fixture connect to another backend.
const app = "http://127.0.0.1:37856";
const backend = "ws://127.0.0.1:37853";
export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

export async function seat(browser: Browser, name: string, errors: string[]) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await context.addCookies([{ name: "locale", value: "en", url: app }]);
  page.on("pageerror", (error) => errors.push(error.message));
  await context.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin === app) await route.continue();
    else await route.abort();
  });
  await context.routeWebSocket("**/*", (socket) => {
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

export async function join(page: Page, code: string) {
  await button(page, "Join Game").click();
  await page.getByRole("textbox", { name: "Lobby Code" }).pressSequentially(code.toLowerCase());
  await button(page, "Join Game").click();
  await page.waitForURL(`**/lobby/${code}`);
}

// Only takeover waits through component expiry and the real grace period.
const takeover = { timeout: 105000 };

async function pair(browser: Browser, errors: string[]) {
  const host = await seat(browser, "Sol", errors);
  const guest = await seat(browser, "Kai", errors);
  await button(host, "Create Game").click();
  await host.waitForURL("**/lobby/*");
  const code = new URL(host.url()).pathname.split("/").at(-1);
  if (!code) throw new Error("No lobby code");
  await join(guest, code);
  await expect(button(host, "Start Game")).toBeEnabled();
  await expect(guest.getByText("Waiting for host to start the game...")).toBeVisible();
  return { host, guest, code };
}

async function returnToRoom(closed: Page, errors: string[]) {
  const rejoined = await closed.context().newPage();
  rejoined.on("pageerror", (error) => errors.push(error.message));
  await rejoined.goto(closed.url());
  return rejoined;
}

async function lobbyRecovery(browser: Browser, errors: string[]) {
  const { host, guest } = await pair(browser, errors);
  await host.close();
  await expect(button(guest, "Start Game")).toBeEnabled(takeover);
  const rejoined = await returnToRoom(host, errors);
  await expect(rejoined.getByText("Waiting for host to start the game...")).toBeVisible();
  await expect(button(rejoined, "Start Game")).toHaveCount(0);
  await button(guest, "Start Game").click();
  await expect(rejoined.getByText("Video unavailable")).toBeVisible();
  await expect(guest.getByText("Video unavailable")).toBeVisible();
}

// Use the public transfer mutation to select the desired role after a random deal.
async function makeGuestHost(host: Page, code: string) {
  const client = new ConvexHttpClient("http://127.0.0.1:37853");
  const raw = await host.evaluate(() => localStorage.getItem("chronotunes-session-id"));
  const sessionId: unknown = raw && JSON.parse(raw);
  const lobby = await client.query(api.lobbies.get, { code });
  if (!lobby || !validate(vSessionId, sessionId)) throw new Error("Missing host");
  const players = await client.query(api.players.list, { lobbyId: lobby._id });
  const guest = players.find((p) => !p.isHost);
  if (!guest) throw new Error("Missing guest");
  await client.mutation(api.lobbies.transferHost, { code, sessionId, newHostPlayerId: guest._id });
}

async function turnOf(host: Page, guest: Page) {
  return Promise.any(
    [host, guest].map(async (page) => {
      await button(page, "Confirm Placement").waitFor();
      return page;
    }),
  );
}

async function advance(host: Page) {
  await button(host, "Resolve Round").click();
  await expect(host.getByRole("dialog")).toContainText("Cloud Count");
  await button(host, "Start Next Round").click();
}

async function activeRecovery(
  browser: Browser,
  errors: string[],
  phase: "placing" | "betting" | "locked",
) {
  const { host, guest, code } = await pair(browser, errors);
  await button(host, "Start Game").click();
  const turn = await turnOf(host, guest);
  const bettor = turn === host ? guest : host;
  const departing = phase === "placing" ? turn : bettor;
  const survivor = departing === host ? guest : host;
  if (departing === guest) await makeGuestHost(host, code);
  await expect(button(turn, "Confirm Placement")).toBeEnabled();
  if (phase !== "placing") {
    await button(turn, "Confirm Placement").click();
    await button(bettor, "Open slot").click();
    await expect(button(bettor, "Confirm Bet")).toBeEnabled();
    if (phase === "locked") {
      await button(bettor, "Confirm Bet").click();
      await expect(bettor.getByText("Your bet is locked in!")).toBeVisible();
    }
  }
  await departing.close();
  if (phase === "placing") {
    await expect(button(survivor, "Confirm Placement")).toBeEnabled(takeover);
    await button(survivor, "Confirm Placement").click();
  }
  await expect(button(survivor, "Resolve Round")).toBeEnabled(takeover);
  await expect(survivor.getByText("Video unavailable")).toBeVisible();
  await advance(survivor);
  await button(survivor, "Confirm Placement").click();
  await expect(button(survivor, "Resolve Round")).toBeEnabled();
  expect(departing.isClosed()).toBe(true);
  const rejoined = await returnToRoom(departing, errors);
  await expect(rejoined.getByText("You declined to bet")).toBeVisible();
  await expect(button(rejoined, "Resolve Round")).toHaveCount(0);
  await button(rejoined, "Open slot").first().click();
  await button(rejoined, "Confirm Bet").click();
  await expect(rejoined.getByText("Your bet is locked in!")).toBeVisible();
  await advance(survivor);
  await expect(survivor.getByText("Game Over!")).toBeVisible();
}

async function standingsRecovery(browser: Browser, errors: string[]) {
  const { host, guest } = await pair(browser, errors);
  await button(host, "Start Game").click();
  for (let round = 0; round < 2; round += 1) {
    const turn = await turnOf(host, guest);
    await button(turn, "Confirm Placement").click();
    await button(turn === host ? guest : host, "Don't bet").click();
    await advance(host);
  }
  await expect(guest.getByText("Game Over!")).toBeVisible();
  await expect(button(host, "Play Again")).toBeEnabled();
  await host.close();
  await expect(button(guest, "Play Again")).toBeEnabled(takeover);
  await expect(guest.getByText("Game Over!")).toBeVisible();
  await button(guest, "Play Again").click();
  await button(guest, "Start Game").click();
  await expect(button(guest, "Confirm Placement")).toBeEnabled();
}

async function verifyRecovery() {
  const browser = await chromium.launch();
  const errors: string[] = [];
  try {
    await Promise.all([
      lobbyRecovery(browser, errors),
      activeRecovery(browser, errors, "placing"),
      activeRecovery(browser, errors, "betting"),
      activeRecovery(browser, errors, "locked"),
      standingsRecovery(browser, errors),
    ]);
    expect(errors).toStrictEqual([]);
  } finally {
    await browser.close();
  }
}
if (import.meta.main) await verifyRecovery();
