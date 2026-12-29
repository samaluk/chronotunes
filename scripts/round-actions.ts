import { expect, test, type Page, type BrowserContext } from "@playwright/test";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import en from "../messages/en.json" with { type: "json" };
import es from "../messages/es.json" with { type: "json" };
import { button, join, makeGuestHost, roomSession, seat } from "./room-browser";

const client = new ConvexHttpClient("http://127.0.0.1:37853");
const toast = (page: Page, text: string) =>
  page.locator('[data-slot="toast-title"]').filter({ hasText: text });

function heldActions() {
  type Frame = { reject: () => void; forward: () => void };
  const held = new Map<string, (frame: Frame) => void>();
  const hold = (path: string, reject: () => void, forward: () => void) => {
    const accept = held.get(path);
    if (!accept) return false;
    accept({ reject, forward });
    return true;
  };
  function capture(path: string) {
    const frames: Frame[] = [];
    const first = Promise.withResolvers<Frame>();
    held.set(path, (frame) => {
      frames.push(frame);
      first.resolve(frame);
    });
    return { frames, first: first.promise, stop: () => held.delete(path) };
  }
  const rejectTwice = async (
    page: Page,
    path: string,
    label: string,
    failure: string,
    escape = false,
  ) => {
    const pending = capture(path);
    const target = button(page, label);
    await expect(target).toBeEnabled();
    await target.evaluate((node: HTMLButtonElement) => {
      node.click();
      node.click();
    });
    if (escape) {
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(target).toHaveCount(0);
    }
    (await pending.first).reject();
    await expect(toast(page, failure)).toBeVisible();
    await expect(target).toBeEnabled();
    pending.stop();
    expect(pending.frames).toHaveLength(1);
  };
  return { hold, rejectTwice, capture };
}

async function pickRoles(seats: Awaited<ReturnType<typeof seat>>[], code: string) {
  const room = await client.query(api.lobbies.get, { code });
  if (!room || room.settings.showLiveBets) throw new Error("Missing private table");
  const lobbyId = room._id;
  const round = await client.query(api.rounds.getCurrent, { lobbyId });
  const players = await client.query(api.players.list, { lobbyId });
  const name = players.find((player) => player._id === round?.turnPlayerId)?.displayName;
  const turn = seats.find((s) => s.name === name);
  if (!turn) throw new Error("Missing turn");
  const [owner, other] = seats.filter((s) => s !== turn);
  if (owner !== seats[0]) await makeGuestHost(seats[0].page, code, owner.name);
  return { turn: turn.page, turnName: turn.name, code, owner, other: other.page, lobbyId };
}

async function deal(
  contexts: BrowserContext[],
  errors: string[],
  hold: ReturnType<typeof heldActions>["hold"],
) {
  const seats = await Promise.all(
    contexts.map((ctx, i) => seat(ctx, `Sky ${i}`, errors, undefined, hold)),
  );
  const creator = seats[0].page;
  await button(creator, "Create Game").click();
  const code = await creator.locator("header code").innerText();
  await Promise.all(seats.slice(1).map((s) => join(s.page, code)));
  await Promise.all(seats.map((s) => s.present));
  await button(creator, "Game Settings").click();
  await creator.locator("#toggle-showLiveBets").click();
  await button(creator, "Start Game").click();
  await expect(creator.getByText("Video unavailable")).toBeVisible();
  return pickRoles(seats, code);
}

for (const [locale, copy] of [
  ["en", en],
  ["es", es],
] as const) {
  test(`${locale} retries each round action once and keeps hidden bets anonymous`, async ({
    browser,
    context,
  }) => {
    const errors: string[] = [];
    const { hold, rejectTwice, capture } = heldActions();
    await using second = await browser.newContext({ serviceWorkers: "block" });
    await using third = await browser.newContext({ serviceWorkers: "block" });
    const { turn, owner, other, lobbyId } = await deal([context, second, third], errors, hold);
    const host = owner.page;
    if (locale === "es")
      await Promise.all(
        [turn, host, other].map(async (page) => {
          await page
            .context()
            .addCookies([{ name: "locale", value: locale, url: "http://127.0.0.1:37856" }]);
          await page.reload();
        }),
      );
    const { game, placing, betting, timer, results, gameOver } = copy;
    await rejectTwice(host, "lobbies:resumeRound", game.resumeRound, game.failedResume);
    await button(host, game.resumeRound).click();
    await expect(toast(host, game.stillWaiting)).toBeVisible();
    await rejectTwice(
      turn,
      "rounds:submitPlacement",
      placing.confirmPlacement,
      placing.failedSubmit,
    );
    const before = await client.query(api.rounds.getCurrent, { lobbyId });
    expect(before?.placementPreview?.proposedIndex).toBe(0);
    const preview = capture("rounds:setPlacementPreview");
    const quickPick = () =>
      turn.evaluate(() => {
        for (const key of ["ArrowDown", "ArrowDown", "Enter"])
          window.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }));
      });
    await quickPick();
    (await preview.first).reject();
    await expect(toast(turn, placing.failedPreview)).toBeVisible();
    expect(await client.query(api.rounds.getCurrent, { lobbyId })).toStrictEqual(before);
    expect(preview.frames).toHaveLength(1);
    preview.stop();
    const retry = capture("rounds:setPlacementPreview");
    await quickPick();
    const delayed = await retry.first;
    expect(await client.query(api.rounds.getCurrent, { lobbyId })).toStrictEqual(before);
    delayed.forward();
    await expect(button(host, betting.openSlot)).toBeEnabled();
    retry.stop();
    expect(retry.frames).toHaveLength(1);
    expect((await client.query(api.rounds.getCurrent, { lobbyId }))?.placement?.proposedIndex).toBe(
      1,
    );
    await rejectTwice(host, "bets:preview", betting.openSlot, betting.failedToPreview);
    await button(host, betting.openSlot).click();
    await expect(button(host, betting.confirmBet)).toBeEnabled();
    for (const page of [turn, other]) {
      const open = button(page, betting.openSlot);
      await expect(open).not.toContainText(owner.name);
      await expect(open.getByTitle(owner.name)).toHaveCount(0);
    }
    await rejectTwice(host, "bets:cancel", copy.common.cancel, betting.failedToCancel);
    await button(host, copy.common.cancel).click();
    await expect(button(host, betting.confirmBet)).toHaveCount(0);
    const cancel = capture("bets:cancel");
    await button(host, betting.openSlot).evaluate((node: HTMLButtonElement) => {
      node.click();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    });
    (await cancel.first).forward();
    await expect(button(host, betting.confirmBet)).toHaveCount(0);
    cancel.stop();
    expect(cancel.frames).toHaveLength(1);
    expect(await client.query(api.bets.listForRound, { lobbyId })).toStrictEqual([]);
    await button(host, betting.openSlot).click();
    await rejectTwice(host, "bets:lockIn", betting.confirmBet, betting.failedToLockIn);
    await button(host, betting.confirmBet).click();
    for (const page of [other, turn]) {
      const locked = button(page, betting.slotTaken);
      await expect(locked).toBeDisabled();
      await expect(locked).not.toContainText(owner.name);
      await expect(locked.getByTitle(owner.name)).toHaveCount(0);
    }
    await rejectTwice(other, "rounds:declineBet", betting.declineBet, betting.failedToDecline);
    await button(other, betting.declineBet).click();
    await rejectTwice(host, "games:resolveRound", timer.resolveRound, timer.failedResolve);
    await button(host, timer.resolveRound).click();
    await expect(host.getByRole("dialog")).toContainText("Cloud Count");
    await rejectTwice(
      host,
      "games:resolveAndNext",
      results.startNextRound,
      results.failedToAdvance,
      true,
    );
    await button(host, results.startNextRound).click();
    await rejectTwice(host, "games:playAgain", gameOver.playAgain, gameOver.failedToPlayAgain);
    await button(host, gameOver.playAgain).click();
    await expect(button(host, copy.startGame.startGame)).toBeEnabled();
    expect(errors).toStrictEqual([]);
  });
}

for (const delivery of ["normal", "delayed", "rejected"]) {
  test(`same-task direction reversal confirms only the final preview (${delivery})`, async ({
    context,
    browser,
  }) => {
    await using second = await browser.newContext({ serviceWorkers: "block" });
    await using third = await browser.newContext({ serviceWorkers: "block" });
    const errors: string[] = [];
    const last = Promise.withResolvers<() => void>();
    let previews = 0;
    let submissions = 0;
    let armed = false;
    const { turn, owner, lobbyId } = await deal(
      [context, second, third],
      errors,
      (path, deny, forward) => {
        if (!armed) return false;
        if (path === "rounds:submitPlacement") submissions++;
        if (path === "rounds:setPlacementPreview" && ++previews === 2 && delivery !== "normal") {
          last.resolve(delivery === "rejected" ? deny : forward);
          return true;
        }
        return false;
      },
    );
    const current = () => client.query(api.rounds.getCurrent, { lobbyId });
    await expect(button(turn, en.placing.confirmPlacement)).toBeEnabled();
    await expect(button(owner.page, en.game.resumeRound)).toBeEnabled();
    await expect(
      owner.page.locator('button[aria-pressed="true"]').filter({ hasText: /pick/ }),
    ).toBeVisible();
    expect((await current())?.placementPreview?.proposedIndex).toBe(0);
    armed = true;
    await turn.evaluate(() => {
      for (const key of ["ArrowDown", "ArrowUp", "Enter"])
        window.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }));
    });
    if (delivery === "delayed") {
      await expect(
        owner.page.getByRole("button", { name: /^After /, pressed: true }),
      ).toBeVisible();
      expect(submissions).toBe(0);
      (await last.promise)();
    }
    if (delivery === "rejected") {
      (await last.promise)();
      await expect(toast(turn, en.placing.failedPreview)).toBeVisible();
      expect(submissions).toBe(0);
      await expect(
        turn.getByRole("button", { name: /^After /, pressed: true, disabled: false }),
      ).toBeVisible();
      expect(await current()).toMatchObject({
        phase: "placing",
        placementPreview: { proposedIndex: 1 },
      });
      await turn.keyboard.press("ArrowUp");
      await turn.keyboard.press("Enter");
    }
    await expect(button(owner.page, en.betting.openSlot)).toBeEnabled();
    expect(await current()).toMatchObject({ phase: "betting", placement: { proposedIndex: 0 } });
    expect(previews).toBe(delivery === "rejected" ? 3 : 2);
    expect(submissions).toBe(1);
    expect(errors).toStrictEqual([]);
  });
}

async function confirmAndLeave(turn: Page, click: boolean) {
  const confirm = await button(turn, en.placing.confirmPlacement).elementHandle();
  await button(turn, "Leave").evaluate(
    (leave: HTMLButtonElement, { confirm, click }) => {
      if (!(confirm instanceof HTMLButtonElement) || !confirm.isConnected)
        throw new Error("Missing placement control");
      const press = (key: string) =>
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }),
        );
      press("ArrowDown");
      if (click) confirm.click();
      else press("Enter");
      leave.click();
      leave.click();
    },
    { confirm, click },
  );
}

for (const outcome of [
  "keyboard",
  "button",
  "failed",
  "unconfirmed",
  "rapid Enter",
  "rapid click",
  "rapid rejection",
]) {
  test(`Leave respects placement confirmation (${outcome})`, async ({ browser, context }) => {
    await using second = await browser.newContext({ serviceWorkers: "block" });
    await using third = await browser.newContext({ serviceWorkers: "block" });
    const errors: string[] = [];
    const { hold, capture } = heldActions();
    const { turn, owner, turnName, code, lobbyId } = await deal(
      [context, second, third],
      errors,
      hold,
    );
    const leave = button(turn, "Leave");
    await expect(button(owner.page, en.game.resumeRound)).toBeEnabled();
    await expect(button(turn, en.placing.confirmPlacement)).toBeEnabled();
    await expect(owner.page.getByRole("button", { name: /^Before /, pressed: true })).toBeVisible();
    const rapid = outcome.startsWith("rapid");
    if (outcome === "rapid click") {
      await makeGuestHost(owner.page, code, turnName);
      await expect(button(owner.page, en.game.resumeRound)).toHaveCount(0);
    }
    const preview = capture("rounds:setPlacementPreview");
    const confirm = capture("rounds:submitPlacement");
    const departures = capture("lobbies:leave");
    if (rapid) await confirmAndLeave(turn, outcome === "rapid click");
    else await turn.keyboard.press("ArrowDown");
    const pending = await preview.first;
    if (outcome === "unconfirmed") {
      departures.stop();
      await expect(leave).toBeEnabled();
      await leave.click();
      await expect(turn.getByLabel("Display Name")).toBeVisible();
      pending.reject();
    } else {
      if (outcome === "button") await button(turn, en.placing.confirmPlacement).click();
      else if (!rapid) await turn.keyboard.press("Enter");
      await expect(leave).toBeDisabled();
      expect(departures.frames).toHaveLength(0);
      expect(confirm.frames).toHaveLength(0);
      if (outcome !== "failed" && outcome !== "rapid rejection") {
        pending.forward();
        const submitting = await confirm.first;
        await expect(leave).toBeDisabled();
        expect(departures.frames).toHaveLength(0);
        expect(confirm.frames).toHaveLength(1);
        submitting.forward();
        await expect(button(owner.page, en.betting.openSlot)).toBeEnabled();
        expect(
          (await client.query(api.rounds.getCurrent, { lobbyId }))?.placement?.proposedIndex,
        ).toBe(1);
      } else {
        pending.reject();
        await expect(toast(turn, en.placing.failedPreview)).toBeVisible();
        await expect(button(turn, en.placing.confirmPlacement)).toBeEnabled();
        expect(confirm.frames).toHaveLength(0);
      }
      await expect(leave).toBeEnabled();
      expect(departures.frames).toHaveLength(0);
      departures.stop();
      await leave.click();
      await expect(turn.getByLabel("Display Name")).toBeVisible();
    }
    expect(errors).toStrictEqual([]);
  });
}

test("a returning bettor waits for the saved preview before declining", async ({
  browser,
  context,
}) => {
  await using second = await browser.newContext({ serviceWorkers: "block" });
  await using third = await browser.newContext({ serviceWorkers: "block" });
  const errors: string[] = [];
  const { turn, owner, lobbyId } = await deal([context, second, third], errors, heldActions().hold);
  const { page } = owner;
  await button(turn, en.placing.confirmPlacement).click();
  await button(page, en.betting.openSlot).click();
  await expect(button(page, en.betting.confirmBet)).toBeEnabled();
  expect(await client.query(api.bets.listForRound, { lobbyId })).toMatchObject([
    { proposedIndex: 1 },
  ]);
  const subscribed = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.routeWebSocket("ws://127.0.0.1:37853/**", (socket) => {
    const server = socket.connectToServer();
    let waiting = false;
    socket.onMessage(async (frame) => {
      if (typeof frame === "string" && frame.includes('"bets:listForRound"')) {
        waiting = true;
        subscribed.resolve();
      }
      if (waiting) await release.promise;
      server.send(frame);
    });
  });
  await page.reload();
  await subscribed.promise;
  await expect(page.getByText(en.common.loading, { exact: true })).toBeVisible();
  await expect(button(page, en.betting.declineBet)).toHaveCount(0);
  release.resolve();
  await expect(button(page, en.betting.confirmBet)).toBeEnabled();
  await button(page, en.betting.declineBet).click();
  await expect(page.getByText(en.betting.declinedToBet)).toBeVisible();
  expect(errors).toStrictEqual([]);
});

test("language controls isolate keyboard events from a saved wager", async ({
  browser,
  context,
}) => {
  await using second = await browser.newContext({ serviceWorkers: "block" });
  await using third = await browser.newContext({ serviceWorkers: "block" });
  const errors: string[] = [];
  const { turn, owner, lobbyId } = await deal([context, second, third], errors, heldActions().hold);
  const { page } = owner;
  await button(turn, en.placing.confirmPlacement).click();
  await button(page, en.betting.openSlot).click();
  await expect(button(page, en.betting.confirmBet)).toBeEnabled();
  const language = button(page, en.locale.selectLanguage);
  await language.press("Enter");
  await button(page, "English").press("Escape");
  await expect(language).toBeFocused();
  await language.press("Enter");
  await page.getByText(en.locale.selectLanguage, { exact: true }).click();
  await expect(language).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(language).toHaveAttribute("aria-expanded", "false");
  await expect(language).toBeFocused();
  await expect(button(page, en.betting.confirmBet)).toBeEnabled();
  await language.press("Enter");
  await language.evaluate((trigger) => trigger.blur());
  await page.keyboard.press("Escape");
  await expect(language).toBeFocused();
  await expect(language).toHaveAttribute("aria-expanded", "false");
  await language.press("Enter");
  await button(page, "Español").press("Tab");
  await expect(button(page, en.lobby.leave)).toBeFocused();
  await expect(language).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Escape");
  await expect(button(page, en.betting.confirmBet)).toBeEnabled();
  expect(await client.query(api.bets.listForRound, { lobbyId })).toMatchObject([
    { proposedIndex: 1 },
  ]);
  await button(page, en.betting.confirmBet).press("Escape");
  await expect(button(page, en.betting.confirmBet)).toHaveCount(0);
  expect(await client.query(api.bets.listForRound, { lobbyId })).toStrictEqual([]);
  expect(errors).toStrictEqual([]);
});

test("an external preview removal cannot submit a second decline", async ({ browser, context }) => {
  await using second = await browser.newContext({ serviceWorkers: "block" });
  await using third = await browser.newContext({ serviceWorkers: "block" });
  const errors: string[] = [];
  const { capture, hold } = heldActions();
  const { turn, owner, code } = await deal([context, second, third], errors, hold);
  const { page } = owner;
  await button(turn, en.placing.confirmPlacement).click();
  await button(page, en.betting.openSlot).click();
  const sibling = await page.context().newPage();
  await sibling.goto(page.url());
  await expect(sibling.getByText(en.lobby.otherTab)).toBeVisible();
  await expect(button(sibling, en.betting.confirmBet)).toHaveCount(0);
  await expect(button(page, en.betting.confirmBet)).toBeEnabled();
  const request = capture("rounds:declineBet");
  const decline = button(page, en.betting.declineBet);
  await decline.click();
  const pending = await request.first;
  const { sessionId, lobby } = await roomSession(sibling, code);
  const round = await client.query(api.rounds.getCurrent, { lobbyId: lobby._id });
  if (!round) throw new Error("Missing round");
  await client.mutation(api.bets.cancel, { sessionId, lobbyId: lobby._id, roundId: round._id });
  await expect(button(page, en.betting.confirmBet)).toHaveCount(0);
  await expect(decline).toBeDisabled();
  pending.forward();
  await expect(toast(page, en.betting.failedToDecline)).toBeVisible();
  request.stop();
  await decline.click();
  await expect(page.getByText(en.betting.declinedToBet)).toBeVisible();
  expect(errors).toStrictEqual([]);
});

test("host transfers keep a pending decline and a queued cancellation", async ({
  browser,
  context,
}) => {
  await using second = await browser.newContext({ serviceWorkers: "block" });
  await using third = await browser.newContext({ serviceWorkers: "block" });
  const errors: string[] = [];
  const { capture, hold } = heldActions();
  const { owner, turn, turnName, code } = await deal([context, second, third], errors, hold);
  const { page } = owner;
  await button(turn, en.placing.confirmPlacement).click();
  await button(page, en.betting.openSlot).click();
  const decline = capture("rounds:declineBet");
  const buttonDecline = button(page, en.betting.declineBet);
  await buttonDecline.click();
  const pending = await decline.first;
  await makeGuestHost(page, code, turnName);
  await expect(button(turn, en.game.resumeRound)).toBeEnabled();
  await expect(buttonDecline).toBeDisabled();
  pending.reject();
  await expect(toast(page, en.betting.failedToDecline)).toBeVisible();
  await button(page, en.common.cancel).click();
  await expect(button(page, en.common.cancel)).toHaveCount(0);
  const preview = capture("bets:preview");
  const cancel = capture("bets:cancel");
  await button(page, en.betting.openSlot).click();
  const saved = await preview.first;
  await page.keyboard.press("Escape");
  await makeGuestHost(turn, code, owner.name);
  await expect(button(turn, en.game.resumeRound)).toHaveCount(0);
  saved.forward();
  await expect(page.getByText(en.betting.cancellingBet)).toBeVisible();
  (await cancel.first).forward();
  await expect(button(page, en.common.cancel)).toHaveCount(0);
  expect([decline.frames.length, preview.frames.length, cancel.frames.length]).toStrictEqual([
    1, 1, 1,
  ]);
  expect(errors).toStrictEqual([]);
});

async function observePlayer(page: Page) {
  await page.addInitScript(() => {
    window.addEventListener("synthetic-player-state", (event) => {
      if (event instanceof CustomEvent)
        document.documentElement.dataset["playback"] = JSON.stringify(event.detail);
    });
  });
}

test("active games read saved player preferences independently without rewriting them", async ({
  browser,
  context,
}) => {
  await using second = await browser.newContext({ serviceWorkers: "block" });
  await using third = await browser.newContext({ serviceWorkers: "block" });
  const errors: string[] = [];
  const { owner } = await deal([context, second, third], errors, heldActions().hold);
  const { page } = owner;
  await observePlayer(page);
  for (const [volume, muted, display, silent] of [
    [null, null, 80, false],
    ["0", "false", 0, false],
    ["42", "false", 42, false],
    ["45", "true", 0, true],
    ["-20", "false", 0, false],
    ["275", "false", 100, false],
    ["null", "false", 80, false],
    ['"50"', "true", 0, true],
    ["39", "null", 39, false],
    ["37", '"no"', 37, false],
    ["{", "true", 0, true],
    ["[]", "{}", 80, false],
    ["42.5", "false", 42.5, false],
    ["1e999", "false", 80, false],
    ["y", "n", 80, false],
  ] as const) {
    await page.evaluate(
      ({ volume, muted }) => {
        for (const [key, value] of [
          ["chronotunes-volume", volume],
          ["chronotunes-muted", muted],
        ] as const) {
          if (value === null) localStorage.removeItem(key);
          else localStorage.setItem(key, value);
        }
      },
      { volume, muted },
    );
    await page.reload();
    await expect(page.getByText(en.player.videoUnavailable)).toBeVisible();
    await expect(page.getByRole("slider", { name: en.player.volume })).toHaveAttribute(
      "aria-valuetext",
      String(display),
    );
    await expect(button(page, silent ? en.player.unmute : en.player.mute)).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute(
      "data-playback",
      JSON.stringify({ volume: display / 100, muted: silent, playing: true }),
    );
    expect(
      await page.evaluate(() => [
        localStorage.getItem("chronotunes-volume"),
        localStorage.getItem("chronotunes-muted"),
      ]),
    ).toStrictEqual([volume, muted]);
  }
  expect(errors).toStrictEqual([]);
});

test("compact player gates audio and ignores late SDK notifications after failure", async ({
  browser,
  context,
}) => {
  await using second = await browser.newContext({ serviceWorkers: "block" });
  await using third = await browser.newContext({ serviceWorkers: "block" });
  const errors: string[] = [];
  const { owner } = await deal([context, second, third], errors, heldActions().hold);
  const { page } = owner;
  await observePlayer(page);
  await page.addInitScript(() => {
    window.addEventListener("synthetic-player-start", (event) => {
      if (!(event instanceof CustomEvent)) return;
      event.preventDefault();
      const handlers: unknown = event.detail;
      if (!handlers || typeof handlers !== "object") throw new Error("Missing SDK callbacks");
      const isCallback = (value: unknown): value is () => void => typeof value === "function";
      for (const [name, callback] of Object.entries(handlers)) {
        if (isCallback(callback)) window.addEventListener(name, callback);
      }
    });
  });
  const signal = async (name: string) =>
    page.evaluate((type) => window.dispatchEvent(new Event(type)), name);
  const playback = (volume: number, muted: boolean, playing: boolean) =>
    expect(page.locator("html")).toHaveAttribute(
      "data-playback",
      JSON.stringify({ volume, muted, playing }),
    );
  await page.setViewportSize({ width: 767, height: 900 });
  await page.reload();
  await playback(0, true, false);
  await page.setViewportSize({ width: 768, height: 900 });
  await playback(0.8, false, true);
  await page.setViewportSize({ width: 767, height: 900 });
  await button(page, en.player.tapToEnableAudio).click();
  await signal("onPlay");
  await expect(page.getByText(en.player.playingAudio)).toBeVisible();
  await page.getByRole("slider", { name: en.player.volume }).press("ArrowDown");
  await playback(0.79, false, true);
  await button(page, en.player.mute).click();
  await playback(0, true, true);
  await button(page, en.player.unmute).click();
  await playback(0.79, false, true);
  await signal("onError");
  await expect(page.getByText(en.player.videoUnavailable)).toBeVisible();
  await signal("onReady");
  await signal("onPlay");
  await expect(page.getByText(en.player.videoUnavailable)).toBeVisible();
  expect(errors).toStrictEqual([]);
});

for (const [locale, copy] of [
  ["en", en],
  ["es", es],
] as const) {
  test(`${locale} placing shortcuts leave focused controls alone`, async ({ browser, context }) => {
    await using second = await browser.newContext({ serviceWorkers: "block" });
    await using third = await browser.newContext({ serviceWorkers: "block" });
    const errors: string[] = [];
    const { hold, capture } = heldActions();
    const { turn, owner, lobbyId } = await deal([context, second, third], errors, hold);
    await turn
      .context()
      .addCookies([{ name: "locale", value: locale, url: "http://127.0.0.1:37856" }]);
    await turn.setViewportSize({ width: 767, height: 900 });
    await turn.addInitScript(() =>
      window.addEventListener("synthetic-player-start", (event) => event.preventDefault()),
    );
    await turn.reload();
    const first = turn.getByRole("button", {
      name: /^(Before |Antes de )/,
      pressed: true,
      disabled: false,
    });
    await expect(first).toBeEnabled();
    await expect(owner.page.getByRole("button", { name: /^Before /, pressed: true })).toBeVisible();
    const submit = capture("rounds:submitPlacement");
    const preview = capture("rounds:setPlacementPreview");
    const label = copy.locale.selectLanguage;
    const language = button(turn, label);
    for (const focus of ["heading", "document"]) {
      await language.press("Enter");
      if (focus === "heading") await turn.getByText(label, { exact: true }).click();
      else await language.evaluate((trigger) => trigger.blur());
      for (const key of ["ArrowDown", "ArrowUp", "Enter"]) await turn.keyboard.press(key);
      await expect(language).toHaveAttribute("aria-expanded", "true");
      await turn.keyboard.press("Escape");
      await expect(language).toBeFocused();
      await expect(language).toHaveAttribute("aria-expanded", "false");
    }
    const mute = button(turn, copy.player.mute);
    await mute.press("ArrowDown");
    await mute.press("Enter");
    await expect(button(turn, copy.player.unmute)).toBeVisible();
    expect(await turn.evaluate(() => localStorage.getItem("chronotunes-muted"))).toBe("true");
    await button(turn, copy.player.unmute).press("Space");
    const slider = turn.getByRole("slider", { name: copy.player.volume });
    await slider.press("ArrowDown");
    await expect(slider).toHaveValue("79");
    await slider.press("ArrowUp");
    await expect(slider).toHaveValue("80");
    const enable = button(turn, copy.player.tapToEnableAudio);
    await enable.press("ArrowDown");
    await enable.press("Enter");
    await expect(turn.getByText(copy.player.loadingAudio)).toBeVisible();
    const timeline = turn.getByRole("button").filter({ hasText: owner.name }).first();
    await timeline.press("ArrowDown");
    await timeline.press("Enter");
    await expect(turn.getByRole("dialog")).toBeVisible();
    await turn.keyboard.press("Escape");
    await expect(turn.getByRole("dialog")).toHaveCount(0);
    expect(submit.frames).toHaveLength(0);
    expect(preview.frames).toHaveLength(0);
    expect(await client.query(api.rounds.getCurrent, { lobbyId })).toMatchObject({
      phase: "placing",
      placementPreview: { proposedIndex: 0 },
    });
    preview.stop();
    await first.press("ArrowDown");
    await expect(owner.page.getByRole("button", { name: /^After /, pressed: true })).toBeVisible();
    if (locale === "es")
      await turn.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
    await turn.keyboard.press("Enter");
    (await submit.first).forward();
    await expect(button(owner.page, en.betting.openSlot)).toBeEnabled();
    expect(submit.frames).toHaveLength(1);
    expect(errors).toStrictEqual([]);
  });
}
