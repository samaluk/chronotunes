import presenceTest from "@convex-dev/presence/test";
import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import { api } from "./_generated/api";
import { asSessionId } from "./lib/sessions";
import schema from "./schema";
import { modules } from "./test.setup";
import { factories } from "./test/factories";

async function setup(count: number, transfer: boolean, tracksAvailable = 9) {
  const t = convexTest(schema, modules);
  const tracks = await t.run(async (ctx) => {
    const ids = [];
    for (let n = 0; n < tracksAvailable; n += 1) {
      ids.push(
        await ctx.db.insert("tracks", {
          artist: "Cloud Count",
          title: `Fiction ${n}`,
          source: "test",
          links: {},
          externalIds: { youtubeVideoId: "unavailable" },
          createdAt: n,
          year: 1970 + n * 5,
        }),
      );
    }
    return ids;
  });
  const host = asSessionId("creator");
  const {
    id: lobbyId,
    record: { code },
    playerIds: ids,
    roundId,
    gameId,
  } = await factories.lobbies.createWithGame(t, host, count - 1);
  await t.run(async (ctx) => {
    for (const [i, id] of ids.entries()) {
      const year = 1975 + i * 5;
      await ctx.db.patch(id, {
        timeline: [{ trackId: tracks[i + 1], year, earnedAtRoundNumber: 0, earnedBy: "initial" }],
        timelineSize: 1,
      });
    }
  });
  const move = (i: number) => ({
    lobbyId,
    roundId,
    sessionId: i ? asSessionId(`player-${i}-session`) : host,
  });
  if (transfer)
    await t.mutation(api.lobbies.transferHost, { code, newHostPlayerId: ids[1], sessionId: host });
  const leave = (i: number) =>
    t.mutation(api.lobbies.leave, { code, sessionId: move(i).sessionId });
  const current = () => t.query(api.rounds.getCurrent, { lobbyId });
  const players = () => t.query(api.players.list, { lobbyId });
  const place = async (i: number) => {
    await t.mutation(api.rounds.setPlacementPreview, { ...move(i), proposedIndex: 1 });
    await t.mutation(api.rounds.submitPlacement, move(i));
  };
  const lock = async (i: number) => {
    await t.mutation(api.bets.preview, { ...move(i), proposedIndex: 0 });
    await t.mutation(api.bets.lockIn, move(i));
  };
  const resolve = async (skip: number, owner = 1) => {
    for (let i = 1; i < count; i += 1)
      if (i !== skip) await t.mutation(api.rounds.declineBet, move(i));
    return t.mutation(api.games.resolveRound, move(owner));
  };
  return {
    t,
    ids,
    code,
    lobbyId,
    gameId,
    roundId,
    move,
    leave,
    current,
    players,
    place,
    lock,
    resolve,
  };
}

for (const count of [2, 3, 4]) {
  for (const transfer of [false, true]) {
    const role = transfer ? "guest" : "host";
    for (const preview of [false, true]) {
      test(`${count} players, ${role} leaves before placement, preview=${preview}`, async () => {
        const { t, ids, move, leave, current, players, place, resolve } = await setup(
          count,
          transfer,
        );
        if (preview)
          await t.mutation(api.rounds.setPlacementPreview, { ...move(0), proposedIndex: 1 });
        const before = await current();
        await leave(0);
        const roster = await players();
        expect(roster.map((p) => p._id)).toStrictEqual(ids.slice(1));
        expect(roster.filter((p) => p.isHost).map((p) => p._id)).toStrictEqual([ids[1]]);
        const round = await current();
        expect(round?.track).toStrictEqual(before?.track);
        expect(round?.turnPlayerId).toBe(ids[1]);
        expect(round?.placementPreview).toBeUndefined();
        await expect(t.mutation(api.rounds.submitPlacement, move(0))).rejects.toThrow(
          "Player not found",
        );
        await expect(t.mutation(api.rounds.submitPlacement, move(1))).rejects.toThrow("preview");
        await place(1);
        expect((await resolve(1)).awardedPlayerIds).toStrictEqual([]);
        expect((await players())[0]).toMatchObject({ coins: 3, timelineSize: 1 });
        expect(await t.mutation(api.games.resolveAndNext, move(1))).toMatchObject({
          gameEnded: false,
        });
      });
    }
    for (const paid of [false, true]) {
      test(`${count} players, ${role} leaves during betting twice, paid=${paid}`, async () => {
        const { t, ids, move, leave, current, players, place, lock, resolve } = await setup(
          count,
          transfer,
        );
        await place(0);
        if (paid) await lock(1);
        const before = await current();
        const departures = await Promise.allSettled([leave(0), leave(0)]);
        expect(departures.map((result) => result.status).sort()).toStrictEqual([
          "fulfilled",
          "rejected",
        ]);
        const round = await current();
        expect(round?.track).toStrictEqual(before?.track);
        expect(round?.track.year).toBeUndefined();
        expect(round?.departedTimeline?.map((card) => card.year)).toStrictEqual([1975]);
        await expect(t.mutation(api.lobbies.recoverTurn, move(1))).rejects.toThrow(
          "cannot be recovered",
        );
        if (!paid) await lock(1);
        expect((await resolve(1)).awardedPlayerIds).toStrictEqual([ids[1]]);
        expect((await players())[0]).toMatchObject({ coins: 2, timelineSize: 2 });
        expect(await t.mutation(api.games.resolveAndNext, move(1))).toMatchObject({
          gameEnded: false,
        });
      });
    }
    test(`${count} players, ${role} leaves after resolution`, async () => {
      const { t, move, leave, current, place, lock, resolve } = await setup(count, transfer);
      await place(0);
      await lock(1);
      await resolve(1, transfer ? 1 : 0);
      const before = await current();
      await leave(0);
      expect(await current()).toStrictEqual(before);
      expect(await t.mutation(api.games.resolveAndNext, move(1))).toMatchObject({
        gameEnded: false,
      });
    });
  }
}

test("a correct departed placement beats a paid lock on the last track", async () => {
  const { t, ids, lobbyId, move, leave, current, players } = await setup(2, false, 3);
  await t.mutation(api.rounds.setPlacementPreview, { ...move(0), proposedIndex: 0 });
  await t.mutation(api.rounds.submitPlacement, move(0));
  await t.mutation(api.bets.preview, { ...move(1), proposedIndex: 1 });
  await t.mutation(api.bets.lockIn, move(1));
  await leave(0);
  expect(await t.mutation(api.games.resolveRound, move(1))).toMatchObject({
    turnPlayerWasCorrect: true,
    awardedPlayerIds: [],
  });
  expect((await current())?.track.year).toBe(1970);
  expect((await players())[0]).toMatchObject({ _id: ids[1], coins: 2, timelineSize: 1 });
  expect(await t.mutation(api.games.resolveAndNext, move(1))).toMatchObject({
    gameEnded: true,
    noTracksAvailable: true,
    winnerPlayerId: ids[1],
  });
  await t.mutation(api.games.playAgain, { lobbyId, sessionId: move(1).sessionId });
  expect(await current()).toBeNull();
  expect((await players())[0]).toMatchObject({ coins: 3, timelineSize: 0 });
});

test("host and turn skip unavailable seats, respecting the shuffled order", async () => {
  const { t, ids, gameId, move, leave, current, players, place } = await setup(4, false);
  await t.run(async (ctx) => {
    await ctx.db.patch(ids[1], { away: true });
    await ctx.db.patch(gameId, { turnOrder: [ids[0], ids[1], ids[3], ids[2]] });
  });
  await leave(0);
  expect((await players()).find((p) => p.isHost)?._id).toBe(ids[2]);
  expect((await current())?.turnPlayerId).toBe(ids[3]);
  await place(3);
  await t.mutation(api.rounds.declineBet, move(2));
  await t.mutation(api.games.resolveRound, move(2));
  expect(await t.mutation(api.games.resolveAndNext, move(2))).toMatchObject({
    nextTurnPlayerId: ids[2],
  });
});

test("last exit removes only this room's game, round and wagers", async () => {
  const { t, code, roundId, gameId, leave, place, lock } = await setup(2, false);
  const other = await factories.lobbies.createWithGame(t, "another", 1);
  await place(0);
  await lock(1);
  await leave(0);
  await leave(1);
  expect(await t.query(api.lobbies.get, { code })).toBeNull();
  expect(await t.run((ctx) => ctx.db.get(gameId))).toBeNull();
  expect(await t.run((ctx) => ctx.db.get(roundId))).toBeNull();
  expect(await t.run((ctx) => ctx.db.query("roundBets").collect())).toStrictEqual([]);
  expect(await t.run((ctx) => ctx.db.get(other.roundId))).not.toBeNull();
});

for (const paid of [false, true]) {
  test(`legacy missing turn replays the same hidden track once, paid=${paid}`, async () => {
    const { t, ids, roundId, move, place, lock, current, players } = await setup(3, true);
    if (paid) {
      await place(0);
      await lock(2);
    }
    const recover = (i: number) => t.mutation(api.lobbies.recoverTurn, move(i));
    await expect(recover(1)).rejects.toThrow("cannot be recovered");
    const before = await t.run((ctx) => ctx.db.get(roundId));
    await t.run((ctx) => ctx.db.delete(ids[0]));
    await expect(recover(2)).rejects.toThrow("Only the host");
    await recover(1);
    await expect(recover(1)).rejects.toThrow("cannot be recovered");
    const round = await current();
    if (!round) throw new Error("Missing replay");
    expect(round.phase).toBe("placing");
    expect(round.turnPlayerId).toBe(ids[1]);
    expect(round.track.trackId).toBe(round._id);
    expect(round.track.title).toBeUndefined();
    expect((await players()).map((p) => p.coins)).toStrictEqual([3, 3]);
    expect((await t.run((ctx) => ctx.db.get(round._id)))?.trackId).toBe(before?.trackId);
    expect(round._id).not.toBe(roundId);
    await expect(t.mutation(api.bets.lockIn, move(2))).rejects.toThrow("already over");
    const next = { ...move(1), roundId: round._id };
    await t.mutation(api.rounds.setPlacementPreview, { ...next, proposedIndex: 0 });
    await t.mutation(api.rounds.submitPlacement, next);
    await t.mutation(api.rounds.declineBet, { ...move(2), roundId: round._id });
    await t.mutation(api.games.resolveRound, next);
    expect((await current())?.phase).toBe("resolved");
  });
}

for (const count of [2, 3, 4]) {
  for (const mode of ["present", "departed", "legacy"]) {
    for (const extra of [1, 5]) {
      test(`skip cannot abandon charged bets with ${count} seats, ${mode}, ${extra} extra tracks`, async () => {
        const { t, ids, move, leave, current, players, place, lock, lobbyId } = await setup(
          count,
          true,
          count + extra,
        );
        await place(0);
        await lock(1);
        if (mode === "departed") await leave(0);
        if (mode === "legacy") await t.run((ctx) => ctx.db.delete(ids[0]));
        const before = await current();
        for (const args of [move(1), { sessionId: move(1).sessionId, lobbyId }]) {
          await expect(t.mutation(api.games.skipTurn, args)).rejects.toThrow("locked");
          expect(await current()).toStrictEqual(before);
          expect(await t.query(api.games.getResults, { lobbyId })).toBeNull();
        }
        expect((await players()).find((p) => p._id === ids[1])?.coins).toBe(2);
      });
    }
  }
}

test("a committed bet is judged on the departed timeline even if the same slot loses on the host's", async () => {
  const { t, ids, move, leave, players, place, lock } = await setup(2, true);
  const [turn, host] = await players();
  await t.run((ctx) => ctx.db.patch(ids[1], { timeline: [{ ...host.timeline[0], year: 1960 }] }));
  await place(0);
  await lock(1);
  await leave(0);
  const result = await t.mutation(api.games.resolveRound, move(1));
  expect(result).toMatchObject({ turnPlayerWasCorrect: false, awardedPlayerIds: [host._id] });
  expect((await players())[0].timeline.map((card) => card.year)).toStrictEqual([1960, 1970]);
  expect(turn.timeline[0].year).toBe(1975);
});

test("a lone away successor resumes the same unplaced song without inheriting a preview", async () => {
  const { t, ids, lobbyId, move, leave, current, place, resolve } = await setup(2, false);
  presenceTest.register(t);
  await t.mutation(api.rounds.setPlacementPreview, { ...move(0), proposedIndex: 1 });
  const before = await current();
  await t.run((ctx) => ctx.db.patch(ids[1], { away: true }));
  await leave(0);
  await expect(
    t.mutation(api.rounds.setPlacementPreview, { ...move(1), proposedIndex: 0 }),
  ).rejects.toThrow("Player not found");
  await t.mutation(api.presence.sendHeartbeat, { roomId: lobbyId, sessionId: move(1).sessionId });
  expect((await current())?.track).toStrictEqual(before?.track);
  expect((await current())?.placementPreview).toBeUndefined();
  await place(1);
  expect((await resolve(1)).success).toBe(true);
});
