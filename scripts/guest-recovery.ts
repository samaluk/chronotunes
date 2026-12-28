import { expect, test, type Page } from "@playwright/test";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { button, join, makeGuestHost, profile, seat } from "./room-browser";

const resume = (page: Page) => button(page, "Continue without disconnected players");
const client = new ConvexHttpClient("http://127.0.0.1:37853");

async function roles(seats: Awaited<ReturnType<typeof seat>>[], code: string, hostLeaves: boolean) {
  const lobby = await client.query(api.lobbies.get, { code });
  if (!lobby) throw new Error("Missing lobby");
  const lobbyId = lobby._id;
  const game = await client.query(api.games.getCurrent, { lobbyId });
  if (!game?.turnPlayerId) throw new Error("Missing turn");
  const players = await client.query(api.players.list, { lobbyId });
  const { turnOrder } = game;
  const at = turnOrder.indexOf(game.turnPlayerId);
  function player(offset: number) {
    const id = turnOrder[(at + offset) % turnOrder.length];
    const name = players.find((p) => p._id === id)?.displayName;
    const match = seats.find((s) => s.name === name);
    if (!match) throw new Error("Missing player");
    return match;
  }
  const [turn, guest, survivor] = [0, 1, 2].map(player);
  const owner = hostLeaves ? turn : survivor;
  if (owner.page !== seats[0].page) await makeGuestHost(seats[0].page, code, owner.name);
  return { turn: turn.page, guest, survivor: survivor.page };
}

for (const phase of ["placing", "betting"]) {
  for (const timing of ["before", "after"]) {
    test(`next guest disconnects ${timing} Leave during ${phase}`, async ({ browser, context }) => {
      const errors: string[] = [];
      await using second = await browser.newContext({ serviceWorkers: "block" });
      await using third = await browser.newContext({ serviceWorkers: "block" });
      const seats = await Promise.all(
        [context, second, third].map((ctx, i) => seat(ctx, `Seat ${i}`, errors)),
      );
      const host = seats[0].page;
      await button(host, "Create Game").click();
      const code = await host.locator("header code").innerText();
      await Promise.all(seats.slice(1).map((s) => join(s.page, code)));
      await Promise.all(seats.map((s) => s.present));
      await expect(host.getByText("3 players ready")).toBeVisible();
      await button(host, "Start Game").click();
      await expect(host.getByText("Video unavailable")).toBeVisible();
      const { turn, guest, survivor } = await roles(seats, code, timing === "before");
      await expect(button(turn, "Confirm Placement")).toBeEnabled();
      if (phase === "betting") {
        await button(turn, "Confirm Placement").click();
        await button(survivor, "Open slot").click();
        await button(survivor, "Confirm Bet").click();
        await expect(survivor.getByText("Your bet is locked in!")).toBeVisible();
      }
      await guest.page.close();
      const disconnect = async () =>
        client.mutation(api.presence.disconnectPresence, { sessionToken: await guest.present });
      if (timing === "before") await disconnect();
      await button(turn, "Leave").click();
      await expect(turn.getByLabel("Display Name")).toBeVisible();
      if (timing === "after") {
        await resume(survivor).click();
        await expect(
          survivor
            .locator('[data-slot="toast-title"]')
            .filter({ hasText: /Still waiting for the current decision/ }),
        ).toBeVisible();
        await disconnect();
        await resume(survivor).click();
      }
      if (phase === "placing") await button(survivor, "Confirm Placement").click();
      await expect(resume(survivor)).toHaveCount(0);
      await button(survivor, "Resolve Round").click();
      await expect(survivor.getByRole("dialog")).toContainText("Cloud Count");
      await button(survivor, "Start Next Round").click();
      await expect(survivor.getByText("Game Over!")).toBeVisible();
      await button(survivor, "Play Again").click();
      await button(survivor, "Start Game").click();
      await button(survivor, "Confirm Placement").click();
      await button(survivor, "Resolve Round").click();
      await button(survivor, "Start Next Round").click();
      const { page: returned, present } = await profile(guest.page.context(), errors);
      await returned.goto(guest.page.url());
      await present;
      await expect(returned.getByText("Video unavailable")).toBeVisible();
      await button(survivor, "Confirm Placement").click();
      await button(returned, "Don't bet").click();
      await button(survivor, "Resolve Round").click();
      await expect(survivor.getByRole("dialog")).toContainText("Cloud Count");
      expect(errors).toStrictEqual([]);
    });
  }
}
