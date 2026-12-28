import presenceTest from "@convex-dev/presence/test";
import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import { storedNumbers } from "../engine/bridge/slots";
import { execute } from "./lib/rules_engine";
import { api } from "./_generated/api";
import { asSessionId } from "./lib/sessions";
import schema from "./schema";
import { factories } from "./test/factories";
import { modules } from "./test.setup";

async function game(coins: number) {
  const t = convexTest(schema, modules);
  const [roundTrack, deal, other] = await factories.tracks.createMany(t, 3);
  const {
    id: lobbyId,
    roundId,
    playerIds,
    record: { code },
  } = await factories.lobbies.createWithGame(t, "river", 1, {
    playerOverrides: [{ coins }],
  });
  const [turnId, guestId] = playerIds;
  await t.run(async ({ db }) => {
    await db.patch(roundId, { trackId: roundTrack.id });
    await db.patch(guestId, {
      timelineSize: 1,
      timeline: [
        { trackId: other.id, year: other.record.year, earnedBy: "initial", earnedAtRoundNumber: 0 },
      ],
    });
    await db.patch(turnId, {
      timelineSize: 1,
      timeline: [
        { trackId: deal.id, year: deal.record.year, earnedBy: "initial", earnedAtRoundNumber: 0 },
      ],
    });
  });
  const host = { lobbyId, roundId, sessionId: asSessionId("river") };
  const guest = { ...host, sessionId: asSessionId("player-1-session") };
  const player = () => t.run(({ db }) => db.get(guestId));
  const wager = () => t.run(({ db }) => db.query("roundBets").unique());
  const tracks = [deal, other, roundTrack].map(({ id, record }) => ({
    trackId: id,
    year: record.year,
  }));
  return { t, host, guest, guestId, player, wager, turnId, code, tracks };
}

function placementPlan(
  { turnId, guestId, tracks }: Awaited<ReturnType<typeof game>>,
  coins: number,
) {
  const turnOrder = [turnId, guestId];
  const initial = {
    targetTimelineSize: 10,
    round: null,
    game: null,
    players: turnOrder.map((playerId) => ({ playerId, coins: 0, timeline: [] })),
  };
  const { position } = execute(initial, { startGame: { turnOrder, tracks, startingCoins: 3 } });
  position.players[1].coins = storedNumbers({ coins: [coins], slots: [] }).coins[0];
  const preview = execute(position, { previewPlacement: { playerId: turnId, index: 0 } });
  const submit = execute(preview.position, {
    submitPlacement: { playerId: turnId, expected: { index: 0 } },
  });
  return { preview: preview.writes, submit: submit.writes };
}

const balances = [
  0,
  1,
  3,
  0.75,
  1.5,
  -0.25,
  Number.MAX_SAFE_INTEGER,
  2 ** 53,
  NaN,
  Infinity,
  -Infinity,
];

for (const coins of balances) {
  test(`placement reads ${coins} coins without spending or repairing them`, async () => {
    const table = await game(coins);
    const { t, host, player, wager, guest, guestId } = table;
    const { preview, submit } = placementPlan(table, coins);
    expect(preview.players).toStrictEqual([]);
    expect(submit.players).toStrictEqual([]);
    const before = await player();
    expect(before?.coins).toBe(coins);
    await t.mutation(api.rounds.setPlacementPreview, { ...host, proposedIndex: 0 });
    expect(await player()).toStrictEqual(before);
    await expect(
      t.mutation(api.rounds.submitPlacement, { ...host, expectedIndex: 1 }),
    ).rejects.toThrow("Your selection has changed");
    await t.mutation(api.rounds.submitPlacement, { ...host, expectedIndex: 0 });
    const auto = coins >= 1 && coins <= Number.MAX_SAFE_INTEGER ? [] : [guestId];
    expect(submit.insertBets.map((b) => b.playerId)).toStrictEqual(auto);
    const saved = await wager();
    const placedAt: unknown = expect.any(Number);
    expect(saved ? [saved] : []).toMatchObject(
      submit.insertBets.map((bet) => ({ ...bet, placedAt, roundId: host.roundId })),
    );
    await t.mutation(api.rounds.declineBet, { ...guest, expectedIndex: null });
    await t.mutation(api.games.resolveRound, host);
    expect(await player()).toStrictEqual(before);
    expect(await t.mutation(api.games.resolveAndNext, host)).toMatchObject({
      gameEnded: true,
      noTracksAvailable: true,
    });
    expect(await player()).toStrictEqual(before);
  });
}

test("only a successful lock spends whole coins, and winning does not refund them", async () => {
  const { t, guest, host, player, wager, guestId, turnId } = await game(2.75);
  await t.run(({ db }) => db.patch(turnId, { coins: 1.5 }));
  await t.mutation(api.rounds.setPlacementPreview, { ...host, proposedIndex: 1 });
  await t.mutation(api.rounds.submitPlacement, host);
  const preview = { ...guest, proposedIndex: 0 };
  await t.mutation(api.bets.preview, preview);
  const saved = await wager();
  await t.mutation(api.bets.preview, preview);
  expect(await wager()).toStrictEqual(saved);
  await t.mutation(api.bets.cancel, { ...guest, expectedIndex: 0 });
  expect(await wager()).toBeNull();
  await t.mutation(api.rounds.declineBet, guest);
  await t.mutation(api.bets.preview, preview);
  const restored = await wager();
  await expect(t.mutation(api.bets.lockIn, { ...guest, expectedIndex: null })).rejects.toThrow(
    "Your selection has changed",
  );
  expect((await player())?.coins).toBe(2.75);
  await t.mutation(api.bets.lockIn, { ...guest, expectedIndex: 0 });
  expect(await wager()).toStrictEqual({ ...restored, lockedIn: true });
  expect((await player())?.coins).toBe(1);
  await expect(t.mutation(api.bets.lockIn, guest)).rejects.toThrow("Bet is already locked in");
  await expect(t.mutation(api.games.skipTurn, host)).rejects.toThrow(
    "Bet has already been locked in",
  );
  expect(await t.mutation(api.games.resolveRound, host)).toMatchObject({
    awardedPlayerIds: [guestId],
  });
  expect(await wager()).toStrictEqual({ ...restored, lockedIn: true, status: "won" });
  expect(await player()).toMatchObject({ coins: 1, timelineSize: 2 });
  expect(await t.run(({ db }) => db.get(turnId))).toMatchObject({ coins: 1.5 });
});

test("skip and stale requests leave old bets alone until a rematch resets the seats", async () => {
  const { t, host, guest, player, wager, guestId } = await game(3.5);
  await factories.tracks.createWithYear(t, 2012);
  await t.mutation(api.rounds.setPlacementPreview, { ...host, proposedIndex: 1 });
  await t.mutation(api.rounds.submitPlacement, host);
  await t.mutation(api.bets.preview, { ...guest, proposedIndex: 0 });
  const saved = await wager();
  const next = await t.mutation(api.games.skipTurn, host);
  await expect(t.mutation(api.bets.cancel, guest)).rejects.toThrow("This round is already over");
  expect(await wager()).toStrictEqual(saved);
  expect((await player())?.coins).toBe(3.5);
  if (!next.nextRoundId) throw new Error("Expected another round");
  expect(
    await t.mutation(api.games.skipTurn, { ...host, roundId: next.nextRoundId }),
  ).toMatchObject({ noTracksAvailable: true });
  expect((await player())?.coins).toBe(3.5);
  const { lobbyId, sessionId } = host;
  await t.mutation(api.games.playAgain, { lobbyId, sessionId });
  expect(await player()).toMatchObject({ timeline: [], timelineSize: 0, coins: 3 });
  await t.run(({ db }) => db.patch(guestId, { coins: 3.5 }));
  await t.mutation(api.games.start, { lobbyId, sessionId });
  expect(await player()).toMatchObject({ timelineSize: 1, coins: 3 });
});

test("a departed deal stays unavailable without rounding the successor's balance", async () => {
  const { t, host, guest, code, player, guestId } = await game(1.5);
  presenceTest.register(t);
  await t.mutation(api.rounds.setPlacementPreview, { ...host, proposedIndex: 0 });
  await t.mutation(api.rounds.submitPlacement, host);
  await t.mutation(api.lobbies.leave, { code, sessionId: host.sessionId });
  await t.mutation(api.rounds.declineBet, guest);
  await t.mutation(api.games.resolveRound, guest);
  expect(await t.mutation(api.games.resolveAndNext, guest)).toMatchObject({
    gameEnded: true,
    noTracksAvailable: true,
    winnerPlayerId: guestId,
  });
  expect((await player())?.coins).toBe(1.5);
});
