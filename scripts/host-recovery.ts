import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import { ConvexClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";

import { button, join, makeGuestHost, roomSession, seat } from "./room-browser";

type Scenario = "lobby" | "placing" | "betting" | "locked" | "standings";
interface Recovery {
  departing: Page;
  survivor: Page;
  errors: string[];
}

interface Profiles {
  sol: BrowserContext;
  kai: BrowserContext;
}

async function pair({ sol, kai }: Profiles, errors: string[], onHeartbeat: () => void) {
  const { page: host, present: hostPresent } = await seat(sol, "Sol", errors, onHeartbeat);
  const { page: guest, present: guestPresent } = await seat(kai, "Kai", errors, onHeartbeat);
  await button(host, "Create Game").click();
  await host.waitForURL("**/lobby/*");
  const code = new URL(host.url()).pathname.split("/").at(-1);
  if (!code) throw new Error("No lobby code");
  await join(guest, code);
  await Promise.all([hostPresent, guestPresent]);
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

const clock = (page: Page) => page.getByText(/^-?\d+:\d{2}$/);

async function freshWindow(page: Page) {
  await expect(clock(page)).toHaveText(/^0:1[3-5]$/);
  await expect(page.getByText("Time's up")).toHaveCount(0);
}

async function prepareRoom(
  profiles: Profiles,
  errors: string[],
  phase: Scenario,
  onHeartbeat: () => void,
) {
  const { host, guest, code } = await pair(profiles, errors, onHeartbeat);
  if (phase === "lobby") return { departing: host, survivor: guest, code };
  await button(host, "Start Game").click();
  if (phase === "standings") {
    for (let round = 0; round < 2; round += 1) {
      const turn = await turnOf(host, guest);
      await button(turn, "Confirm Placement").click();
      await button(turn === host ? guest : host, "Don't bet").click();
      await advance(host);
    }
    await expect(guest.getByText("Game Over!")).toBeVisible();
    await expect(button(host, "Play Again")).toBeEnabled();
    return { departing: host, survivor: guest, code };
  }
  const turn = await turnOf(host, guest);
  const bettor = turn === host ? guest : host;
  const departing = phase === "placing" ? turn : bettor;
  const survivor = departing === host ? guest : host;
  if (departing === guest) await makeGuestHost(host, code);
  await expect(button(turn, "Confirm Placement")).toBeEnabled();
  if (phase !== "placing") {
    await button(turn, "Confirm Placement").click();
    await freshWindow(bettor);
    await button(bettor, "Open slot").click();
    await expect(button(bettor, "Confirm Bet")).toBeEnabled();
    if (phase === "locked") {
      await button(bettor, "Confirm Bet").click();
      await expect(bettor.getByText("Your bet is locked in!")).toBeVisible();
    }
  }
  return {
    departing,
    survivor,
    code,
  };
}

// Observe the first guest heartbeat after the announced deadline. Whether the
// server promoted the guest is deliberately left to each journey to assert.
async function recoverRoom(profiles: Profiles, errors: string[], phase: Scenario) {
  let deadline = Infinity;
  const elapsed = Promise.withResolvers<void>();
  const { departing, survivor, code } = await prepareRoom(profiles, errors, phase, () => {
    if (Date.now() > deadline) elapsed.resolve();
  });
  await departing.close();
  const client = new ConvexClient("http://127.0.0.1:37853");
  const timeout = AbortSignal.timeout(105_000);
  timeout.addEventListener("abort", () =>
    elapsed.reject(new Error("No heartbeat after the scheduled host transfer")),
  );
  try {
    client.onUpdate(
      api.lobbies.get,
      { code },
      (lobby) => {
        if (!lobby) elapsed.reject(new Error("Lobby disappeared"));
        else if (lobby.hostTransferDeadline !== undefined) deadline = lobby.hostTransferDeadline;
      },
      elapsed.reject,
    );
    await elapsed.promise;
    return { departing, survivor, errors };
  } finally {
    await client.close();
  }
}

function recover(phase: Scenario) {
  return async ({ profiles }: { profiles: Profiles }, use: (room: Recovery) => Promise<void>) => {
    await use(await recoverRoom(profiles, [], phase));
  };
}

const presenceExpiryAndSetup = { timeout: 135_000 };
const test = base.extend<Record<Scenario, Recovery> & { profiles: Profiles }>({
  profiles: async ({ browser }, use) => {
    await using sol = await browser.newContext({ serviceWorkers: "block" });
    await using kai = await browser.newContext({ serviceWorkers: "block" });
    await use({ sol, kai });
  },
  lobby: [recover("lobby"), presenceExpiryAndSetup],
  placing: [recover("placing"), presenceExpiryAndSetup],
  betting: [recover("betting"), presenceExpiryAndSetup],
  locked: [recover("locked"), presenceExpiryAndSetup],
  standings: [recover("standings"), presenceExpiryAndSetup],
});

async function nextWindow({ departing, survivor }: Recovery) {
  await expect(survivor.getByText("Video unavailable")).toBeVisible();
  await advance(survivor);
  await button(survivor, "Confirm Placement").click();
  await freshWindow(survivor);
  await expect(button(survivor, "Resolve Round")).toBeEnabled();
  expect(departing.isClosed()).toBe(true);
}

async function finishWithGuest({ departing, survivor, errors }: Recovery, overtime = false) {
  const rejoined = await returnToRoom(departing, errors);
  await expect(rejoined.getByText("You declined to bet")).toBeVisible();
  if (overtime) {
    await expect(rejoined.getByText("2 coins", { exact: true })).toBeVisible();
    await expect(rejoined.getByText("Time's up")).toBeVisible();
  } else {
    await expect(clock(rejoined)).toHaveText(/^0:1[0-5]$/);
  }
  await expect(button(rejoined, "Resolve Round")).toHaveCount(0);
  await button(rejoined, "Open slot").first().click();
  await button(rejoined, "Confirm Bet").click();
  await expect(rejoined.getByText("Your bet is locked in!")).toBeVisible();
  await advance(survivor);
  await expect(survivor.getByText("Game Over!")).toBeVisible();
  expect(errors).toStrictEqual([]);
}

test("the lobby guest takes over and starts a game with the returning host", async ({ lobby }) => {
  const { departing, survivor, errors } = lobby;
  await expect(button(survivor, "Start Game")).toBeEnabled();
  const rejoined = await returnToRoom(departing, errors);
  await expect(rejoined.getByText("Waiting for host to start the game...")).toBeVisible();
  await expect(button(rejoined, "Start Game")).toHaveCount(0);
  await button(survivor, "Start Game").click();
  await expect(rejoined.getByText("Video unavailable")).toBeVisible();
  await expect(survivor.getByText("Video unavailable")).toBeVisible();
  expect(errors).toStrictEqual([]);
});

test("a delayed takeover starts betting at confirmation and reload keeps the remaining time", async ({
  placing,
}) => {
  const { survivor } = placing;
  await expect(button(survivor, "Confirm Placement")).toBeEnabled();
  await button(survivor, "Confirm Placement").click();
  await freshWindow(survivor);
  await expect(clock(survivor)).toHaveText(/^0:1[12]$/);
  await survivor.reload();
  await expect(clock(survivor)).toBeVisible();
  expect(await clock(survivor).innerText()).toMatch(/^0:(0[1-9]|1[0-2])$/);
  await expect(button(survivor, "Resolve Round")).toBeEnabled();
  await nextWindow(placing);
  await finishWithGuest(placing);
});

test("a pending preview lapses on takeover without restarting betting", async ({ betting }) => {
  await expect(button(betting.survivor, "Resolve Round")).toBeEnabled();
  await expect(betting.survivor.getByText("Time's up")).toBeVisible();
  await expect(clock(betting.survivor)).toHaveText(/^-/);
  await nextWindow(betting);
  await finishWithGuest(betting);
});

test("a locked wager survives takeover and the returning guest can bet in overtime", async ({
  locked,
}) => {
  await expect(button(locked.survivor, "Resolve Round")).toBeEnabled();
  await expect(locked.survivor.getByText("Time's up")).toBeVisible();
  await nextWindow(locked);
  await expect(locked.survivor.getByText("Time's up")).toBeVisible({ timeout: 20_000 });
  await finishWithGuest(locked, true);
});

test("the successor sees the standings and starts a rematch without the former host", async ({
  standings,
}) => {
  const { survivor, errors } = standings;
  await expect(button(survivor, "Play Again")).toBeEnabled();
  await expect(survivor.getByText("Game Over!")).toBeVisible();
  await button(survivor, "Play Again").click();
  await button(survivor, "Start Game").click();
  await expect(button(survivor, "Confirm Placement")).toBeEnabled();
  expect(errors).toStrictEqual([]);
});

test("two tabs race for the recovered turn and late playback cannot reveal the answer", async ({
  placing,
}) => {
  const { survivor, errors } = placing;
  await expect(button(survivor, "Confirm Placement")).toBeEnabled();
  const context = survivor.context();
  const moves: string[] = [];
  await context.addInitScript(() => {
    window.addEventListener("synthetic-player-start", (event) => {
      if (!(event instanceof CustomEvent)) return;
      const callbacks: unknown = event.detail;
      const isCallback = (value: unknown): value is () => void => typeof value === "function";
      if (
        callbacks &&
        typeof callbacks === "object" &&
        "onPlay" in callbacks &&
        isCallback(callbacks.onPlay)
      ) {
        const { onPlay } = callbacks;
        window.addEventListener("late-play", () => {
          onPlay();
          document.documentElement.dataset.delivered = "yes";
        });
      }
    });
  });
  const tabs = await Promise.all([context.newPage(), context.newPage()]);
  const url = survivor.url();
  await survivor.close();
  await Promise.all(
    tabs.map(async (tab) => {
      tab.on("pageerror", (error) => errors.push(error.message));
      tab.on("websocket", (socket) =>
        socket.on("framesent", ({ payload }) => {
          if (typeof payload === "string" && payload.includes('"rounds:submitPlacement"'))
            moves.push(tab.url());
        }),
      );
      await tab.goto(url);
    }),
  );
  const owner = await Promise.any(
    tabs.map(async (tab) => {
      await button(tab, "Confirm Placement").waitFor();
      return tab;
    }),
  );
  const standby = tabs[0] === owner ? tabs[1] : tabs[0];
  await expect(standby.getByText(/open in another tab/)).toBeVisible();
  await expect(button(standby, "Confirm Placement")).toHaveCount(0);
  await expect(owner.getByText("Video unavailable")).toBeVisible();
  await owner.evaluate(() => window.dispatchEvent(new Event("late-play")));
  await expect(owner.locator("html")).toHaveAttribute("data-delivered", "yes");
  await Promise.all(tabs.map((tab) => tab.keyboard.press("Enter")));
  await expect(button(owner, "Resolve Round")).toBeEnabled();
  await expect(owner.getByText("Video unavailable")).toBeVisible();
  expect(moves).toHaveLength(1);
  const code = new URL(url).pathname.split("/").at(-1);
  if (!code) throw new Error("Missing room code");
  const { client, lobby } = await roomSession(owner, code);
  const round = await client.query(api.rounds.getCurrent, { lobbyId: lobby._id });
  expect(round?.phase).toBe("betting");
  expect(round?.track).toStrictEqual({ trackId: round?._id, youtubeVideoId: "unavailable" });
  await expect(owner.getByRole("dialog")).toHaveCount(0);
  await owner.close();
  await expect(button(standby, "Resolve Round")).toBeEnabled();
  expect(errors).toStrictEqual([]);
});
