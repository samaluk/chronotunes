import presenceTest from "@convex-dev/presence/test";
import { convexTest } from "convex-test";
import { expect, test, vi } from "vite-plus/test";

import { api, internal } from "./_generated/api";
import { asSessionId } from "./lib/sessions";
import schema from "./schema";
import { modules } from "./test.setup";

const host = asSessionId("Sol");
const guest = asSessionId("Kai");

async function deal(turn: typeof host, years = [1963, 1981, 1999, 2018]) {
  const t = convexTest(schema, modules);
  presenceTest.register(t);
  const { code } = await t.mutation(api.lobbies.create, { displayName: "Sol", sessionId: host });
  const { lobbyId } = await t.mutation(api.lobbies.join, {
    code,
    displayName: "Kai",
    sessionId: guest,
  });
  await t.mutation(api.tracks.importTracks, {
    tracks: years.map((year) => ({
      artist: "Cloud Count",
      title: String(year),
      year,
      youtubeVideoId: "unavailable",
    })),
  });
  const { gameId, roundId } = await t.mutation(api.games.start, { lobbyId, sessionId: host });
  const me = (sessionId: typeof host) => t.query(api.players.getMe, { lobbyId, sessionId });
  const sol = await me(host);
  const kai = await me(guest);
  if (!sol || !kai) throw new Error("Missing seats");
  const turnPlayerId = turn === host ? sol._id : kai._id;
  await t.run(async (ctx) => {
    await ctx.db.patch(gameId, { turnPlayerId });
    await ctx.db.patch(roundId, { turnPlayerId });
  });
  const beat = (sessionId: string) =>
    t.mutation(api.presence.sendHeartbeat, { roomId: lobbyId, sessionId });
  const drop = async () => t.mutation(api.presence.disconnectPresence, await beat(host));
  const expire = async () => {
    await beat(guest);
    await t.run((ctx) => ctx.db.patch(lobbyId, { hostTransferDeadline: Date.now() - 1 }));
    await beat(guest);
  };
  const takeover = async () => {
    await drop();
    await expire();
  };
  const move = { lobbyId, roundId, sessionId: guest };
  const old = { ...move, sessionId: host };
  const place = async (args: typeof move, proposedIndex = 0) => {
    await t.mutation(api.rounds.setPlacementPreview, { ...args, proposedIndex });
    await t.mutation(api.rounds.submitPlacement, { ...args, expectedIndex: proposedIndex });
  };
  return {
    t,
    code,
    lobbyId,
    gameId,
    roundId,
    sol,
    kai,
    move,
    old,
    me,
    beat,
    drop,
    expire,
    takeover,
    place,
  };
}

test("the successor takes the same mystery track with a fresh placement, then plays on until the guest returns", async () => {
  const { t, lobbyId, roundId, sol, kai, move, old, me, beat, takeover, place } = await deal(host);
  await t.mutation(api.rounds.setPlacementPreview, { ...old, proposedIndex: 1 });
  const before = await t.run((ctx) => ctx.db.get(roundId));
  await takeover();
  const after = await t.run((ctx) => ctx.db.get(roundId));
  expect(after).toMatchObject({ turnPlayerId: kai._id, trackId: before?.trackId });
  expect(after?.placementPreview).toBeUndefined();
  await expect(t.mutation(api.rounds.submitPlacement, old)).rejects.toThrow("Player not found");
  await place(move);
  await expect(t.mutation(api.games.resolveRound, old)).rejects.toThrow("Only the host");
  await t.mutation(api.games.resolveRound, move);
  const attempts = await Promise.allSettled([
    t.mutation(api.games.resolveAndNext, move),
    t.mutation(api.games.resolveAndNext, move),
  ]);
  expect(attempts.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  const next = await t.query(api.rounds.getCurrent, { lobbyId });
  expect(next).toMatchObject({ turnPlayerId: kai._id, roundNumber: 2 });
  if (!next) throw new Error("Missing next round");
  await place({ ...move, roundId: next._id });
  await beat(host);
  expect(await me(host)).toMatchObject({
    _id: sol._id,
    isHost: false,
    coins: sol.coins,
    timeline: sol.timeline,
  });
  await t.mutation(api.bets.preview, { ...old, roundId: next._id, proposedIndex: 1 });
  await expect(t.mutation(api.games.resolveRound, { ...move, roundId: next._id })).rejects.toThrow(
    "Not all players",
  );
});

test.each(["missing", "preview", "locked"])(
  "a disconnected bettor with a %s decision cannot stall settlement or lose a paid bet",
  async (state) => {
    const { t, lobbyId, roundId, sol, kai, move, old, me, takeover, place } = await deal(guest);
    const track = await t.run(async (ctx) => {
      const round = await ctx.db.get(roundId);
      if (!round) throw new Error("Missing round");
      return ctx.db.get(round.trackId);
    });
    if (!track) throw new Error("Missing track");
    const proposedIndex = track.year > kai.timeline[0].year ? 1 : 0;
    await place(move, 1 - proposedIndex);
    if (state !== "missing") await t.mutation(api.bets.preview, { ...old, proposedIndex });
    if (state === "locked") await t.mutation(api.bets.lockIn, old);
    await takeover();
    await expect(t.mutation(api.bets.preview, { ...old, proposedIndex })).rejects.toThrow(
      "Player not found",
    );
    const [late, resolved] = await Promise.allSettled([
      t.mutation(api.bets.lockIn, { ...old, expectedIndex: proposedIndex }),
      t.mutation(api.games.resolveRound, move),
    ]);
    expect(late.status).toBe("rejected");
    expect(resolved.status).toBe("fulfilled");
    const locked = state === "locked";
    expect(await me(host)).toMatchObject({
      coins: sol.coins - Number(locked),
      timelineSize: 1 + Number(locked),
    });
    expect(await t.query(api.bets.listForRound, { lobbyId })).toMatchObject([
      {
        playerId: sol._id,
        lockedIn: locked,
        declinedToBet: !locked,
        status: locked ? "won" : "lost",
      },
    ]);
    expect(await t.mutation(api.games.resolveAndNext, move)).toMatchObject({
      nextTurnPlayerId: kai._id,
    });
  },
);

test("a host lost on standings leaves the game intact until the successor requests a rematch", async () => {
  const { t, lobbyId, gameId, move, old, takeover, place, kai } = await deal(
    guest,
    [1963, 1981, 1999],
  );
  await place(move);
  await t.mutation(api.rounds.declineBet, old);
  await t.mutation(api.games.resolveRound, old);
  await t.mutation(api.games.resolveAndNext, old);
  const results = () => t.query(api.games.getResults, { lobbyId });
  const before = await results();
  await takeover();
  const after = await results();
  expect(after?.game).toStrictEqual(before?.game);
  expect(after?.rounds).toStrictEqual(before?.rounds);
  expect(after?.players.find((p) => p.isHost)?._id).toBe(kai._id);
  const reset = { lobbyId, expectedGameId: gameId };
  await expect(t.mutation(api.games.playAgain, { ...reset, sessionId: host })).rejects.toThrow(
    "Only the host",
  );
  await t.mutation(api.games.playAgain, { ...reset, sessionId: guest });
  await t.mutation(api.games.start, { lobbyId, sessionId: guest });
  expect((await t.query(api.games.getCurrent, { lobbyId }))?.turnPlayerId).toBe(kai._id);
});

test("a host observed in this room can disconnect even with more than 104 newer live rooms", async () => {
  const { t, lobbyId, drop, expire, me } = await deal(host);
  await drop();
  for (let i = 0; i < 105; i += 1) {
    const other = await t.mutation(api.lobbies.create, { displayName: "Sol", sessionId: host });
    const room = await t.query(api.lobbies.get, other);
    if (!room) throw new Error("Missing room");
    await t.mutation(api.presence.sendHeartbeat, { roomId: room._id, sessionId: host });
  }
  await expire();
  expect((await me(guest))?.isHost).toBe(true);
  expect((await t.query(api.games.getCurrent, { lobbyId }))?.status).toBe("active");
});

test("past members cannot crowd the host observation out of the room", async () => {
  const t = convexTest(schema, modules);
  presenceTest.register(t);
  const { code } = await t.mutation(api.lobbies.create, { sessionId: host, displayName: "Sol" });
  const { lobbyId: roomId } = await t.mutation(api.lobbies.join, {
    sessionId: guest,
    displayName: "Kai",
    code,
  });
  const beat = (sessionId: string) => t.mutation(api.presence.sendHeartbeat, { sessionId, roomId });
  const first = await beat(host);
  for (let i = 0; i < 105; i += 1) {
    const sessionId = asSessionId(`visitor-${i}`);
    await t.mutation(api.lobbies.join, { code, displayName: "Visitor", sessionId });
    await beat(sessionId);
    await t.mutation(api.lobbies.leave, { code, sessionId });
  }
  await beat(guest);
  expect((await t.query(api.lobbies.get, { code }))?.hostTransferDeadline).toBeUndefined();
  await t.mutation(api.presence.disconnectPresence, first);
  await beat(guest);
  expect((await t.query(api.lobbies.get, { code }))?.hostTransferDeadline).toBeGreaterThan(0);
});

test("rejoining as a guest cannot confirm the discarded bet without a new preview", async () => {
  const { t, old, move, place, takeover, beat, me, sol } = await deal(guest);
  await place(move);
  await t.mutation(api.bets.preview, { ...old, proposedIndex: 1 });
  await takeover();
  await beat(host);
  const confirm = { ...old, expectedIndex: 1 };
  await expect(t.mutation(api.bets.lockIn, confirm)).rejects.toThrow("No bet");
  expect(await me(host)).toMatchObject({ isHost: false, coins: sol.coins, _id: sol._id });
  await t.mutation(api.bets.preview, { ...old, proposedIndex: 1 });
  await t.mutation(api.bets.lockIn, confirm);
  await t.mutation(api.games.resolveRound, move);
  expect((await me(host))?.coins).toBe(sol.coins - 1);
});

test("a lock concurrent with promotion either settles once or yields to the automatic decline", async () => {
  const { t, lobbyId, old, move, place, beat, drop, me, sol } = await deal(guest);
  await place(move);
  await t.mutation(api.bets.preview, { ...old, proposedIndex: 1 });
  await drop();
  await beat(guest);
  await t.run((ctx) => ctx.db.patch(lobbyId, { hostTransferDeadline: Date.now() - 1 }));
  const [lock, promotion] = await Promise.allSettled([
    t.mutation(api.bets.lockIn, { ...old, expectedIndex: 1 }),
    beat(guest),
  ]);
  expect(promotion.status).toBe("fulfilled");
  const charged = lock.status === "fulfilled";
  const result = await t.mutation(api.games.resolveRound, move);
  expect((await me(host))?.coins).toBe(sol.coins - Number(charged));
  expect(await t.query(api.bets.listForRound, { lobbyId })).toMatchObject([
    {
      playerId: sol._id,
      lockedIn: charged,
      declinedToBet: !charged,
      status: result.awardedPlayerIds.includes(sol._id) ? "won" : "lost",
    },
  ]);
});

test("an expired grace period cannot resume a finished game or replace a reconnected host", async () => {
  const { t, gameId, lobbyId, beat, drop, me } = await deal(host);
  await drop();
  await t.run((ctx) => ctx.db.patch(lobbyId, { hostTransferDeadline: 0 }));
  await beat(host);
  await beat(guest);
  expect((await me(host))?.isHost).toBe(true);
  expect((await t.run((ctx) => ctx.db.get(lobbyId)))?.hostTransferDeadline).toBeUndefined();
  await drop();
  await t.run(async (ctx) => {
    await ctx.db.patch(lobbyId, { status: "finished", hostTransferDeadline: 0 });
    await ctx.db.patch(gameId, { status: "finished", endedAt: 123 });
  });
  await beat(guest);
  expect((await me(guest))?.isHost).toBe(true);
  expect(await t.query(api.games.getCurrent, { lobbyId })).toMatchObject({
    status: "finished",
    endedAt: 123,
  });
});

test("a transfer check alone cannot start a new pause or promote before expiry", async () => {
  const { t, gameId, lobbyId, drop, me } = await deal(host);
  await drop();
  await t.mutation(internal.host_disconnect.checkHostTransfer, {});
  expect((await t.run((ctx) => ctx.db.get(lobbyId)))?.hostTransferDeadline).toBeUndefined();
  expect((await t.run((ctx) => ctx.db.get(gameId)))?.status).toBe("active");
  await t.mutation(internal.host_disconnect.checkHostDisconnect, {});
  expect((await t.run((ctx) => ctx.db.get(gameId)))?.status).toBe("paused");
  await t.mutation(internal.host_disconnect.checkHostTransfer, {});
  expect((await me(host))?.isHost).toBe(true);
});

test.each(["reconnect", "timeout", "checkHostTransfer", "transfer", "leave"])(
  "%s after a disconnect preserves a pause that preceded the host's absence",
  async (action) => {
    const { t, gameId, lobbyId, code, drop, beat, me, kai } = await deal(host);
    await t.run((ctx) => ctx.db.patch(gameId, { status: "paused" }));
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await drop();
      await beat(guest);
      vi.setSystemTime(Date.now() + 29_000);
      await beat(guest);
      expect((await me(host))?.isHost).toBe(true);
      if (action === "timeout" || action === "checkHostTransfer") {
        vi.setSystemTime(Date.now() + 2000);
        if (action === "timeout") await beat(guest);
        else await t.mutation(internal.host_disconnect.checkHostTransfer, {});
      } else if (action === "reconnect") {
        await beat(host);
      } else if (action === "transfer") {
        await t.mutation(api.lobbies.transferHost, {
          code,
          sessionId: host,
          newHostPlayerId: kai._id,
        });
      } else {
        await t.mutation(api.lobbies.leave, { code, sessionId: host });
      }
      expect((await me(guest))?.isHost).toBe(action !== "reconnect");
      expect((await t.query(api.lobbies.get, { code }))?.hostTransferDeadline).toBeUndefined();
      expect(await t.query(api.games.getCurrent, { lobbyId })).toMatchObject({
        _id: gameId,
        status: "paused",
      });
    } finally {
      vi.useRealTimers();
    }
  },
);
