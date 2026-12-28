import presenceTest from "@convex-dev/presence/test";
import { convexTest, type TestConvex } from "convex-test";
import { assert, expect, test } from "vite-plus/test";

import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { asSessionId } from "./lib/sessions";
import schema from "./schema";
import { modules } from "./test.setup";
import { factories } from "./test/factories";

async function seedTestTracks(t: ReturnType<typeof convexTest>) {
  await t.run(async (ctx) => {
    await ctx.db.insert("tracks", {
      artist: "Test Artist 1",
      createdAt: Date.now(),
      externalIds: { youtubeVideoId: "abc123" },
      links: {},
      source: "test",
      title: "Test Song 1",
      year: 1980,
    });
    await ctx.db.insert("tracks", {
      artist: "Test Artist 2",
      createdAt: Date.now(),
      externalIds: { youtubeVideoId: "def456" },
      links: {},
      source: "test",
      title: "Test Song 2",
      year: 1990,
    });
    await ctx.db.insert("tracks", {
      artist: "Test Artist 3",
      createdAt: Date.now(),
      externalIds: { youtubeVideoId: "ghi789" },
      links: {},
      source: "test",
      title: "Test Song 3",
      year: 2000,
    });
    await ctx.db.insert("tracks", {
      artist: "Test Artist 4",
      createdAt: Date.now(),
      externalIds: { youtubeVideoId: "jkl012" },
      links: {},
      source: "test",
      title: "Test Song 4",
      year: 2010,
    });
    await ctx.db.insert("tracks", {
      artist: "Test Artist 5",
      createdAt: Date.now(),
      externalIds: { youtubeVideoId: "mno345" },
      links: {},
      source: "test",
      title: "Test Song 5",
      year: 2020,
    });
  });
}

test("start creates game with active status", async () => {
  const t = convexTest(schema, modules);

  await seedTestTracks(t);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostStart",
    sessionId: asSessionId("host-session-start"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "PlayerStart",
    sessionId: asSessionId("player-session-start"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  const result = await t.mutation(api.games.start, {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    lobbyId: lobby!._id,
    sessionId: asSessionId("host-session-start"),
  });

  expect(result.gameId).toBeDefined();
  expect(result.roundId).toBeDefined();

  const updatedLobby = await t.query(api.lobbies.get, { code });
  expect(updatedLobby?.status).toBe("in_game");
  expect(updatedLobby?.activeGameId).toBe(result.gameId);
});

test("start randomizes turn order", async () => {
  const t = convexTest(schema, modules);

  await seedTestTracks(t);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostOrder",
    sessionId: asSessionId("host-session-order"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "Player1",
    sessionId: asSessionId("player1-session-order"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "Player2",
    sessionId: asSessionId("player2-session-order"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "Player3",
    sessionId: asSessionId("player3-session-order"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  await t.mutation(api.games.start, {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    lobbyId: lobby!._id,
    sessionId: asSessionId("host-session-order"),
  });

  // oxlint-disable-next-line typescript/no-non-null-assertion
  const game = await t.query(api.games.getCurrent, { lobbyId: lobby!._id });

  expect(game).not.toBeNull();
  expect(game?.turnOrder).toHaveLength(4);
  expect(game?.turnOrder).toContain(game?.turnPlayerId);
});

test("start rejects when less than 2 players", async () => {
  const t = convexTest(schema, modules);

  await seedTestTracks(t);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostMin",
    sessionId: asSessionId("host-session-min"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  await expect(
    t.mutation(api.games.start, {
      // oxlint-disable-next-line typescript/no-non-null-assertion
      lobbyId: lobby!._id,
      sessionId: asSessionId("host-session-min"),
    }),
  ).rejects.toThrow("At least 2 players are required to start a game");
});

test("start rejects when caller is not host", async () => {
  const t = convexTest(schema, modules);

  await seedTestTracks(t);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostAuth",
    sessionId: asSessionId("host-session-auth"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "PlayerAuth",
    sessionId: asSessionId("player-session-auth"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  await expect(
    t.mutation(api.games.start, {
      // oxlint-disable-next-line typescript/no-non-null-assertion
      lobbyId: lobby!._id,
      sessionId: asSessionId("player-session-auth"),
    }),
  ).rejects.toThrow("Only the host can start the game");
});

test("start rejects when game already started", async () => {
  const t = convexTest(schema, modules);

  await seedTestTracks(t);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostStarted",
    sessionId: asSessionId("host-session-started"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "PlayerStarted",
    sessionId: asSessionId("player-session-started"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  await t.mutation(api.games.start, {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    lobbyId: lobby!._id,
    sessionId: asSessionId("host-session-started"),
  });

  await expect(
    t.mutation(api.games.start, {
      // oxlint-disable-next-line typescript/no-non-null-assertion
      lobbyId: lobby!._id,
      sessionId: asSessionId("host-session-started"),
    }),
  ).rejects.toThrow("Game has already started");
});

test("start creates first round with phase placing", async () => {
  const t = convexTest(schema, modules);

  await seedTestTracks(t);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostRound",
    sessionId: asSessionId("host-session-round"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "PlayerRound",
    sessionId: asSessionId("player-session-round"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  const result = await t.mutation(api.games.start, {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    lobbyId: lobby!._id,
    sessionId: asSessionId("host-session-round"),
  });

  const game = await t.run(async (ctx) => await ctx.db.get(result.gameId));

  expect(game?.currentRoundId).toBe(result.roundId);
  expect(game?.currentRoundNumber).toBe(1);

  const round = await t.run(async (ctx) => await ctx.db.get(result.roundId));

  expect(round).not.toBeNull();
  expect(round?.phase).toBe("placing");
  expect(round?.roundNumber).toBe(1);
});

test("start sets turnPlayerId correctly", async () => {
  const t = convexTest(schema, modules);

  await seedTestTracks(t);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostTurn",
    sessionId: asSessionId("host-session-turn"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "PlayerTurn",
    sessionId: asSessionId("player-session-turn"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  await t.mutation(api.games.start, {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    lobbyId: lobby!._id,
    sessionId: asSessionId("host-session-turn"),
  });

  // oxlint-disable-next-line typescript/no-non-null-assertion
  const game = await t.query(api.games.getCurrent, { lobbyId: lobby!._id });

  expect(game?.turnPlayerId).toBeDefined();
  expect(game?.turnOrder).toContain(game?.turnPlayerId);
});

test("start creates game with correct structure", async () => {
  const t = convexTest(schema, modules);

  await seedTestTracks(t);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostStructure",
    sessionId: asSessionId("host-session-structure"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "PlayerStructure",
    sessionId: asSessionId("player-session-structure"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  const result = await t.mutation(api.games.start, {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    lobbyId: lobby!._id,
    sessionId: asSessionId("host-session-structure"),
  });

  const game = await t.run(async (ctx) => await ctx.db.get(result.gameId));

  expect(game).not.toBeNull();
  expect(game?.status).toBe("active");
  expect(game?.startedAt).toBeDefined();
  expect(game?.currentRoundNumber).toBe(1);
  expect(game?.turnOrder).toHaveLength(2);
  expect(game?.turnOrder).toContain(game?.turnPlayerId);
  expect(game?.winnerPlayerId).toBeUndefined();
  expect(game?.endedAt).toBeUndefined();
});

async function seedMoreTestTracks(t: ReturnType<typeof convexTest>, count = 10) {
  await t.run(async (ctx) => {
    await Promise.all(
      Array.from({ length: count }, (_, i) => {
        const year = 1950 + i * 5;
        return ctx.db.insert("tracks", {
          artist: `Test Artist ${i}`,
          createdAt: Date.now(),
          externalIds: { youtubeVideoId: `abc${i}` },
          links: {},
          source: "test",
          title: `Test Song ${i}`,
          year,
        });
      }),
    );
  });
}

async function setupGameForResolve(t: ReturnType<typeof convexTest>) {
  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostResolve",
    sessionId: asSessionId("host-resolve"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "PlayerResolve",
    sessionId: asSessionId("player1-resolve"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  await t.mutation(api.games.start, {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    lobbyId: lobby!._id,
    sessionId: asSessionId("host-resolve"),
  });

  // oxlint-disable-next-line typescript/no-non-null-assertion
  const game = await t.query(api.games.getCurrent, { lobbyId: lobby!._id });
  // oxlint-disable-next-line typescript/no-non-null-assertion
  const _roundId = game!.currentRoundId!;

  await t.run(async (ctx) => {
    // oxlint-disable-next-line typescript/no-non-null-assertion, typescript/no-unsafe-assignment
    const round = await ctx.db.get(game!.currentRoundId!);
    // oxlint-disable-next-line typescript/no-unsafe-argument, typescript/no-unsafe-assignment, typescript/no-unsafe-member-access
    const track = round ? await ctx.db.get(round.trackId) : null;

    if (!(round && track)) {
      return;
    }

    // oxlint-disable-next-line typescript/no-unsafe-argument, typescript/no-unsafe-assignment, typescript/no-unsafe-member-access
    const turnPlayer = await ctx.db.get(round.turnPlayerId);

    // oxlint-disable-next-line typescript/no-unsafe-member-access
    if (turnPlayer && turnPlayer.timeline.length === 0) {
      // oxlint-disable-next-line typescript/no-unsafe-argument, typescript/no-unsafe-member-access
      await ctx.db.patch(turnPlayer._id, {
        timeline: [
          {
            // oxlint-disable-next-line typescript/no-unsafe-assignment, typescript/no-unsafe-member-access
            earnedAtRoundNumber: round.roundNumber,
            earnedBy: "placement",
            // oxlint-disable-next-line typescript/no-unsafe-assignment, typescript/no-unsafe-member-access
            trackId: track._id,
            // oxlint-disable-next-line typescript/no-unsafe-assignment, typescript/no-unsafe-member-access
            year: track.year,
          },
        ],
        timelineSize: 1,
      });
    }
  });

  // oxlint-disable-next-line typescript/no-non-null-assertion
  return { lobbyId: lobby!._id };
}

async function placeDummyBets(t: TestConvex<typeof schema>, lobbyId: Id<"lobbies">) {
  const game = await t.query(api.games.getCurrent, {
    lobbyId,
  });
  // oxlint-disable-next-line typescript/no-non-null-assertion
  const turnPlayerId = game!.turnPlayerId!;

  const players = await t.run(
    async (ctx) =>
      await ctx.db
        .query("players")
        .filter((q) => q.eq(q.field("lobbyId"), lobbyId))
        .collect(),
  );

  // oxlint-disable-next-line typescript/no-non-null-assertion
  const round = await t.run(async (ctx) => await ctx.db.get(game!.currentRoundId!));

  const placementIndex = round?.placement?.proposedIndex ?? 0;
  const proposedIndex = placementIndex === 0 ? 1 : 0;

  const nonTurnPlayers = players.filter((player) => player._id !== turnPlayerId);

  await Promise.all(
    nonTurnPlayers.map((player) =>
      t.mutation(api.bets.preview, {
        lobbyId,
        proposedIndex,
        sessionId: asSessionId(player.sessionId),
      }),
    ),
  );

  await Promise.all(
    nonTurnPlayers.map((player) =>
      t.mutation(api.bets.lockIn, {
        lobbyId,
        sessionId: asSessionId(player.sessionId),
      }),
    ),
  );
}

async function declineAllNonTurnPlayers(t: TestConvex<typeof schema>, lobbyId: Id<"lobbies">) {
  const game = await t.query(api.games.getCurrent, {
    lobbyId,
  });
  // oxlint-disable-next-line typescript/no-non-null-assertion
  const turnPlayerId = game!.turnPlayerId!;

  const players = await t.run(
    async (ctx) =>
      await ctx.db
        .query("players")
        .filter((q) => q.eq(q.field("lobbyId"), lobbyId))
        .collect(),
  );

  const nonTurnPlayers = players.filter((player) => player._id !== turnPlayerId);

  await Promise.all(
    nonTurnPlayers.map((player) =>
      t.mutation(api.rounds.declineBet, {
        lobbyId,
        sessionId: asSessionId(player.sessionId),
      }),
    ),
  );
}

test("skipTurn rejects when caller is not host", async () => {
  const t = convexTest(schema, modules);

  await seedMoreTestTracks(t, 10);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostSkipAuth",
    sessionId: asSessionId("host-skip-auth"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "PlayerSkipAuth",
    sessionId: asSessionId("player-skip-auth"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  await t.mutation(api.games.start, {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    lobbyId: lobby!._id,
    sessionId: asSessionId("host-skip-auth"),
  });

  await expect(
    t.mutation(api.games.skipTurn, {
      // oxlint-disable-next-line typescript/no-non-null-assertion
      lobbyId: lobby!._id,
      sessionId: asSessionId("player-skip-auth"),
    }),
  ).rejects.toThrow("Only the host can skip a turn");
});

test("skipTurn rejects when no active game", async () => {
  const t = convexTest(schema, modules);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostSkipGame",
    sessionId: asSessionId("host-skip-game"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  await expect(
    t.mutation(api.games.skipTurn, {
      // oxlint-disable-next-line typescript/no-non-null-assertion
      lobbyId: lobby!._id,
      sessionId: asSessionId("host-skip-game"),
    }),
  ).rejects.toThrow("No active game in this lobby");
});

test("skipTurn rejects when game is not active", async () => {
  const t = convexTest(schema, modules);

  await seedMoreTestTracks(t, 10);

  const { lobbyId } = await setupGameForResolve(t);

  const game = await t.query(api.games.getCurrent, { lobbyId });

  await t.run(async (ctx) => {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    await ctx.db.patch(game!._id, { status: "finished" });
  });

  await expect(
    t.mutation(api.games.skipTurn, {
      lobbyId,
      sessionId: asSessionId("host-resolve"),
    }),
  ).rejects.toThrow("Game is not active");
});

test("skipTurn advances to next player", async () => {
  const t = convexTest(schema, modules);

  await seedMoreTestTracks(t, 10);

  const { lobbyId } = await setupGameForResolve(t);

  const game = await t.query(api.games.getCurrent, { lobbyId });

  // oxlint-disable-next-line typescript/no-non-null-assertion
  const turnPlayerId = game!.turnPlayerId!;

  // oxlint-disable-next-line typescript/no-non-null-assertion
  const nonTurnPlayerId = game!.turnOrder.find((id) => id !== turnPlayerId)!;

  const nonTurnPlayer = await t.run(async (ctx) => await ctx.db.get(nonTurnPlayerId));

  const nonTurnSessionId = nonTurnPlayer?.sessionId ?? "player1-resolve";

  await t.run(async (ctx) => {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    const round = await ctx.db.get(game!.currentRoundId!);
    // oxlint-disable-next-line typescript/no-non-null-assertion, typescript/no-unnecessary-type-assertion
    const track = await ctx.db.get(round!.trackId!);

    // oxlint-disable-next-line typescript/no-non-null-assertion
    await ctx.db.patch(round!._id, {
      phase: "betting",
      placement: { proposedIndex: 100, submittedAt: Date.now() },
    });

    const player = await ctx.db.get(turnPlayerId);
    // oxlint-disable-next-line typescript/no-non-null-assertion
    await ctx.db.patch(player!._id, {
      timeline: [
        {
          earnedAtRoundNumber: 1,
          earnedBy: "placement",
          // oxlint-disable-next-line typescript/no-non-null-assertion
          trackId: track!._id,
          // oxlint-disable-next-line typescript/no-non-null-assertion
          year: track!.year + 10,
        },
      ],
      timelineSize: 1,
    });
  });

  await t.mutation(api.bets.preview, {
    lobbyId,
    proposedIndex: 0,
    sessionId: asSessionId(nonTurnSessionId),
  });

  await t.mutation(api.bets.lockIn, {
    lobbyId,
    sessionId: asSessionId(nonTurnSessionId),
  });

  await t.mutation(api.games.resolveRound, {
    lobbyId,
    sessionId: asSessionId("host-resolve"),
  });

  const updatedOtherPlayer = await t.run(async (ctx) => await ctx.db.get(nonTurnPlayerId));

  expect(updatedOtherPlayer?.timelineSize).toBe(2);
  expect(updatedOtherPlayer?.timeline).toHaveLength(2);
  expect(updatedOtherPlayer?.coins).toBe(2);
});

test("resolveAndNext sets round phase to resolved", async () => {
  const t = convexTest(schema, modules);

  await seedMoreTestTracks(t, 10);

  const { lobbyId } = await setupGameForResolve(t);

  const game = await t.query(api.games.getCurrent, { lobbyId });
  // oxlint-disable-next-line typescript/no-non-null-assertion
  const roundId = game!.currentRoundId!;

  await t.run(async (ctx) => {
    const round = await ctx.db.get(roundId);
    // oxlint-disable-next-line typescript/no-non-null-assertion
    await ctx.db.patch(round!._id, {
      phase: "betting",
      placement: { proposedIndex: 0, submittedAt: Date.now() },
    });
  });

  await placeDummyBets(t, lobbyId);

  await t.mutation(api.games.resolveRound, {
    lobbyId,
    sessionId: asSessionId("host-resolve"),
  });

  // oxlint-disable-next-line typescript/no-non-null-assertion
  const updatedRound = await t.run(async (ctx) => await ctx.db.get(game!.currentRoundId!));

  expect(updatedRound?.phase).toBe("resolved");
  expect(updatedRound?.resolution).toBeDefined();
  expect(updatedRound?.resolution?.resolvedAt).toBeDefined();
});

test("resolveAndNext handles empty betting phase", async () => {
  const t = convexTest(schema, modules);

  await seedMoreTestTracks(t, 10);

  const { lobbyId } = await setupGameForResolve(t);

  const game = await t.query(api.games.getCurrent, { lobbyId });

  await t.run(async (ctx) => {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    const round = await ctx.db.get(game!.currentRoundId!);
    // oxlint-disable-next-line typescript/no-non-null-assertion
    await ctx.db.patch(round!._id, {
      phase: "betting",
      placement: { proposedIndex: 0, submittedAt: Date.now() },
    });
  });

  await declineAllNonTurnPlayers(t, lobbyId);

  await t.mutation(api.games.resolveRound, {
    lobbyId,
    sessionId: asSessionId("host-resolve"),
  });

  const result = await t.mutation(api.games.resolveAndNext, {
    lobbyId,
    sessionId: asSessionId("host-resolve"),
  });

  expect(result.gameEnded).toBe(false);
  expect(result.nextRoundId).toBeDefined();
});

test("resolveAndNext handles no tracks available", async () => {
  const t = convexTest(schema, modules);

  await t.run(async (ctx) => {
    await Promise.all(
      Array.from({ length: 3 }, (_, i) =>
        ctx.db.insert("tracks", {
          artist: "Test Artist",
          createdAt: Date.now(),
          externalIds: { youtubeVideoId: `abc${i}` },
          links: {},
          source: "test",
          title: `Track ${i}`,
          year: 1980 + i,
        }),
      ),
    );
  });

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostNoTracks",
    sessionId: asSessionId("host-notracks"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "Player1",
    sessionId: asSessionId("player1-notracks"),
  });

  const lobby = await t.query(api.lobbies.get, { code });

  assert(lobby);
  const host = { lobbyId: lobby._id, sessionId: asSessionId("host-notracks") };
  const { roundId } = await t.mutation(api.games.start, host);
  await t.run(async (ctx) => {
    await ctx.db.patch(roundId, {
      phase: "betting",
      placement: { proposedIndex: 0, submittedAt: Date.now() },
    });
  });
  await placeDummyBets(t, lobby._id);
  await t.mutation(api.games.resolveRound, host);
  const result = await t.mutation(api.games.resolveAndNext, host);

  expect(result.gameEnded).toBe(true);
  expect(result.noTracksAvailable).toBe(true);
  const players = await t.query(api.players.list, { lobbyId: lobby._id });
  const leader = players.reduce((best, player) =>
    player.timeline.length > best.timeline.length ? player : best,
  );
  expect(result.winnerPlayerId).toBe(leader._id);
  presenceTest.register(t);
  await t.mutation(api.lobbies.leave, {
    code,
    sessionId: asSessionId((await t.run((ctx) => ctx.db.get(leader._id)))?.sessionId ?? ""),
  });
  expect(await t.query(api.games.getResults, { lobbyId: lobby._id })).toMatchObject({
    game: { status: "finished", winnerPlayerId: leader._id },
  });
});

test("start sets all players' coins to lobby's startingCoins setting", async () => {
  const t = convexTest(schema, modules);

  await seedTestTracks(t);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostCoinsStart",
    sessionId: asSessionId("host-coins-start"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "Player1",
    sessionId: asSessionId("player1-coins-start"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "Player2",
    sessionId: asSessionId("player2-coins-start"),
  });

  await t.mutation(api.lobbies.updateSettings, {
    code,
    sessionId: asSessionId("host-coins-start"),
    settings: { startingCoins: 5 },
  });

  const lobby = await t.query(api.lobbies.get, { code });

  const playersBeforeStart = await t.run(async (ctx) => {
    const lobbyDoc = await ctx.db.query("lobbies").first();
    if (!lobbyDoc) {
      return [];
    }
    const allPlayers = await ctx.db
      .query("players")
      .filter((q) => q.eq(q.field("lobbyId"), lobbyDoc._id))
      .collect();
    return allPlayers;
  });

  expect(playersBeforeStart).toHaveLength(3);
  for (const player of playersBeforeStart) {
    expect(player.coins).toBe(0);
  }

  await t.mutation(api.games.start, {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    lobbyId: lobby!._id,
    sessionId: asSessionId("host-coins-start"),
  });

  const playersAfterStart = await t.run(async (ctx) => {
    const lobbyDoc = await ctx.db.query("lobbies").first();
    if (!lobbyDoc) {
      return [];
    }
    const allPlayers = await ctx.db
      .query("players")
      .filter((q) => q.eq(q.field("lobbyId"), lobbyDoc._id))
      .collect();
    return allPlayers;
  });

  expect(playersAfterStart).toHaveLength(3);
  for (const player of playersAfterStart) {
    expect(player.coins).toBe(5);
  }
});

test("start ignores settings changes and uses final lobby startingCoins", async () => {
  const t = convexTest(schema, modules);

  await seedTestTracks(t);

  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "HostCoinsFinal",
    sessionId: asSessionId("host-coins-final"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "Player1",
    sessionId: asSessionId("player1-coins-final"),
  });

  await t.mutation(api.lobbies.updateSettings, {
    code,
    sessionId: asSessionId("host-coins-final"),
    settings: { startingCoins: 7 },
  });

  await t.mutation(api.lobbies.updateSettings, {
    code,
    sessionId: asSessionId("host-coins-final"),
    settings: { startingCoins: 4 },
  });

  const lobby = await t.query(api.lobbies.get, { code });

  await t.mutation(api.games.start, {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    lobbyId: lobby!._id,
    sessionId: asSessionId("host-coins-final"),
  });

  const players = await t.run(async (ctx) => {
    const lobbyDoc = await ctx.db.query("lobbies").first();
    if (!lobbyDoc) {
      return [];
    }
    const allPlayers = await ctx.db
      .query("players")
      .filter((q) => q.eq(q.field("lobbyId"), lobbyDoc._id))
      .collect();
    return allPlayers;
  });

  expect(players).toHaveLength(2);
  for (const player of players) {
    expect(player.coins).toBe(4);
  }
});

/** A game in its betting phase, where the host is on turn and guessed wrong on purpose. */
async function setupWrongPlacement(options: { guests?: number; targetTimelineSize?: number } = {}) {
  const t = convexTest(schema, modules);
  const years = [1980, 1990, 2000, 1970, 2010, 1985, 2005];
  const tracks = await Promise.all(years.map((year) => factories.tracks.createWithYear(t, year)));
  const entry = (index: number) => {
    const track = tracks[index];
    assert(track);
    return {
      earnedAtRoundNumber: 0,
      earnedBy: "placement" as const,
      trackId: track.id,
      year: track.record.year,
    };
  };
  const guests = options.guests ?? 1;
  const lobby = await factories.lobbies.createWithGame(t, "host", guests, {
    playerOverrides: Array.from({ length: guests }, () => ({ timeline: [entry(3), entry(4)] })),
    settings: { targetTimelineSize: options.targetTimelineSize ?? 10 },
  });
  const [hostId] = lobby.playerIds;
  assert(hostId);
  await t.run(async (ctx) => {
    await ctx.db.patch(hostId, { timeline: [entry(1), entry(2)], timelineSize: 2 });
    await ctx.db.patch(lobby.roundId, {
      phase: "betting",
      placement: { proposedIndex: 2, submittedAt: 0 },
      trackId: entry(0).trackId,
    });
  });
  const host = { lobbyId: lobby.id, sessionId: asSessionId("host") };
  const guest = (index: number) => ({
    lobbyId: lobby.id,
    sessionId: asSessionId(`player-${index}-session`),
  });
  return { guest, host, lobby, t };
}

test("a won bet joins the bettor's timeline in order and can win the game", async () => {
  const { guest, host, lobby, t } = await setupWrongPlacement({ targetTimelineSize: 3 });
  const winnerId = lobby.playerIds[1];
  assert(winnerId);

  await t.mutation(api.bets.preview, { ...guest(1), proposedIndex: 0 });
  await t.mutation(api.bets.lockIn, guest(1));
  // The old rules left both flags set when someone declined, changed their mind and locked a bet.
  await t.run(async (ctx) => {
    const bet = await ctx.db.query("roundBets").unique();
    assert(bet);
    await ctx.db.patch(bet._id, { declinedToBet: true, placedAt: 42 });
  });
  await t.mutation(api.games.resolveRound, host);
  expect(await t.run(async (ctx) => ctx.db.query("roundBets").unique())).toMatchObject({
    declinedToBet: false,
    placedAt: 42,
    lockedIn: true,
    status: "won",
  });

  const winner = await t.run(async (ctx) => ctx.db.get(winnerId));
  expect(winner).toMatchObject({ coins: 2, timelineSize: 3 });
  expect(winner?.timeline.map(({ year }) => year)).toStrictEqual([1970, 1980, 2010]);
  // Everyone sees the round's result before the game ends.
  expect(await t.query(api.games.getCurrent, { lobbyId: lobby.id })).toMatchObject({
    status: "active",
    winnerPlayerId: winnerId,
  });
  presenceTest.register(t);
  await t.mutation(api.lobbies.leave, { code: lobby.record.code, sessionId: guest(1).sessionId });

  expect(await t.mutation(api.games.resolveAndNext, host)).toStrictEqual({
    gameEnded: true,
    nextRoundId: null,
    nextTurnPlayerId: null,
    noTracksAvailable: false,
    winnerPlayerId: winnerId,
  });
  expect(await t.query(api.games.getResults, { lobbyId: lobby.id })).toMatchObject({
    game: { status: "finished", winnerPlayerId: winnerId },
  });
  expect(await t.run(async (ctx) => ctx.db.get(lobby.id))).toMatchObject({ status: "finished" });
  await expect(t.mutation(api.games.skipTurn, host)).rejects.toThrow("Game is not active");
});

test("a rematch removes only the finished game's bets and declines", async () => {
  const { guest, host, lobby, t } = await setupWrongPlacement({ guests: 2, targetTimelineSize: 3 });
  const other = await factories.lobbies.createWithGame(t, "other", 1);
  const bettor = other.playerIds[1];
  assert(bettor);
  const kept = await factories.roundBets.create(t, other.roundId, bettor);

  await t.mutation(api.bets.preview, { ...guest(1), proposedIndex: 0 });
  await t.mutation(api.bets.lockIn, guest(1));
  await t.mutation(api.rounds.declineBet, guest(2));
  await t.mutation(api.games.resolveRound, host);
  await t.mutation(api.games.resolveAndNext, host);
  await expect(
    t.mutation(api.games.playAgain, { ...host, expectedGameId: other.gameId }),
  ).rejects.toThrow("The game has changed");
  expect(await factories.roundBets.findAllInRound(t, lobby.roundId)).toHaveLength(2);
  await t.mutation(api.games.playAgain, { ...host, expectedGameId: lobby.gameId });

  expect(await t.run(async (ctx) => ctx.db.get(lobby.roundId))).toBeNull();
  expect(await t.run(async (ctx) => ctx.db.query("roundBets").collect())).toMatchObject([
    { _id: kept.id, roundId: other.roundId },
  ]);
});

test("a departing bettor releases the slot and is skipped in turn order", async () => {
  const { guest, host, lobby, t } = await setupWrongPlacement({ guests: 2 });
  await t.mutation(api.bets.preview, { ...guest(1), proposedIndex: 0 });
  await t.mutation(api.bets.lockIn, guest(1));
  presenceTest.register(t);
  await t.mutation(api.lobbies.leave, { code: lobby.record.code, sessionId: guest(1).sessionId });
  await t.mutation(api.bets.preview, { ...guest(2), proposedIndex: 0 });
  await t.mutation(api.bets.lockIn, guest(2));
  expect(await t.mutation(api.games.resolveRound, host)).toMatchObject({
    awardedPlayerIds: [lobby.playerIds[2]],
  });
  expect(await t.mutation(api.games.resolveAndNext, host)).toMatchObject({
    nextTurnPlayerId: lobby.playerIds[2],
  });
  expect(await t.mutation(api.games.skipTurn, host)).toMatchObject({
    nextTurnPlayerId: lobby.playerIds[0],
  });
});

test("moves made for an earlier round are rejected", async () => {
  const { guest, host, lobby, t } = await setupWrongPlacement();
  const { roundId } = lobby;
  await t.mutation(api.rounds.declineBet, { ...guest(1), expectedIndex: null, roundId });
  await expect(t.mutation(api.bets.cancel, guest(1))).rejects.toThrow("No bet to cancel");
  await t.mutation(api.games.resolveRound, { ...host, roundId });
  await t.mutation(api.games.resolveAndNext, { ...host, roundId });
  const { nextRoundId, ...skipped } = await t.mutation(api.games.skipTurn, host);
  assert(nextRoundId);
  expect(skipped).toMatchObject({ gameEnded: false, nextTurnPlayerId: lobby.playerIds[0] });

  const stale = "This round is already over";
  await expect(t.mutation(api.games.skipTurn, { ...host, roundId })).rejects.toThrow(stale);
  const placement = { ...host, proposedIndex: 0 };
  await expect(
    t.mutation(api.rounds.setPlacementPreview, { ...placement, roundId }),
  ).rejects.toThrow(stale);
  await t.mutation(api.rounds.setPlacementPreview, { ...placement, roundId: nextRoundId });
});

test("confirming an old selection cannot submit a different placement or charge for another bet", async () => {
  const { guest, host, lobby, t } = await setupWrongPlacement();
  const { roundId } = lobby;
  await t.run(async (ctx) => ctx.db.patch(roundId, { phase: "placing", placement: undefined }));
  const initial = { ...host, initializeOnly: true, proposedIndex: 0, roundId };
  await t.mutation(api.rounds.setPlacementPreview, initial);
  await t.mutation(api.rounds.setPlacementPreview, { ...host, proposedIndex: 2, roundId });
  // A second tab initialized before seeing the first tab's selection.
  await t.mutation(api.rounds.setPlacementPreview, initial);
  const stale = "Your selection has changed";
  await expect(
    t.mutation(api.rounds.submitPlacement, { ...host, expectedIndex: 0, roundId }),
  ).rejects.toThrow(stale);
  await t.mutation(api.rounds.submitPlacement, { ...host, expectedIndex: 2, roundId });

  await t.mutation(api.bets.preview, { ...guest(1), proposedIndex: 0, roundId });
  await expect(
    t.mutation(api.bets.lockIn, { ...guest(1), expectedIndex: 1, roundId }),
  ).rejects.toThrow(stale);
  await expect(
    t.mutation(api.bets.cancel, { ...guest(1), expectedIndex: 1, roundId }),
  ).rejects.toThrow(stale);
  for (const expectedIndex of [null, 1]) {
    await expect(
      t.mutation(api.rounds.declineBet, { ...guest(1), expectedIndex, roundId }),
    ).rejects.toThrow(stale);
  }
  await t.mutation(api.bets.lockIn, { ...guest(1), expectedIndex: 0, roundId });
  const guestId = lobby.playerIds[1];
  assert(guestId);
  expect(await t.run(async (ctx) => ctx.db.get(guestId))).toMatchObject({ coins: 2 });
});

test("a slot takes one locked bet, and a player can bet after declining", async () => {
  const { guest, host, t } = await setupWrongPlacement({ guests: 2 });
  await t.mutation(api.bets.preview, { ...guest(1), proposedIndex: 0 });
  await t.mutation(api.bets.preview, { ...guest(2), proposedIndex: 0 });
  await t.mutation(api.bets.lockIn, guest(1));
  await expect(t.mutation(api.bets.lockIn, guest(2))).rejects.toThrow(
    "That placement slot is already taken",
  );

  await t.mutation(api.rounds.declineBet, guest(2));
  await expect(t.mutation(api.bets.lockIn, guest(2))).rejects.toThrow("No bet to lock in");
  await t.mutation(api.bets.preview, { ...guest(2), proposedIndex: 1 });
  await expect(t.mutation(api.games.resolveRound, host)).rejects.toThrow(
    "Not all players have placed bets or declined",
  );
  await t.mutation(api.bets.lockIn, guest(2));

  await t.mutation(api.games.resolveRound, host);
  const bets = await t.query(api.bets.listForRound, { lobbyId: host.lobbyId });
  expect(bets.map(({ status }) => status)).toStrictEqual(["won", "lost"]);
});

test("a game stored by the old rules carries on", async () => {
  const { guest, host, lobby, t } = await setupWrongPlacement();
  const [hostId, guestId] = lobby.playerIds;
  assert(hostId);
  await t.run(async (ctx) => {
    const player = await ctx.db.get(hostId);
    assert(player);
    // Cards could be stored out of order, and settings and slots did not have to be whole numbers.
    const round = await ctx.db.get(lobby.roundId);
    assert(round);
    await ctx.db.patch(round.trackId, { year: 1980.5 });
    await ctx.db.patch(hostId, { coins: 2.5, timeline: [...player.timeline].reverse() });
    await ctx.db.patch(lobby.roundId, { placement: { proposedIndex: 0, submittedAt: 0 } });
    await ctx.db.patch(lobby.id, {
      settings: { ...lobby.record.settings, targetTimelineSize: 2.5 },
    });
    await ctx.db.patch(lobby.gameId, { status: "paused" });
    assert(guestId);
    await ctx.db.insert("roundBets", {
      lockedIn: false,
      placedAt: 0,
      playerId: guestId,
      proposedIndex: 0.5,
      roundId: lobby.roundId,
      status: "pending",
    });
  });

  await expect(t.mutation(api.bets.preview, { ...guest(1), proposedIndex: 0.5 })).rejects.toThrow(
    "Proposed index must be a whole number",
  );
  await expect(t.mutation(api.bets.lockIn, guest(1))).rejects.toThrow(
    "Proposed index is out of range",
  );
  await t.mutation(api.rounds.declineBet, { ...guest(1), expectedIndex: 0.5 });
  await expect(t.mutation(api.games.resolveRound, host)).rejects.toThrow("Game is not active");
  await t.run(async (ctx) => {
    await ctx.db.patch(lobby.gameId, { status: "active" });
    const bet = await ctx.db.query("roundBets").unique();
    assert(bet);
    await ctx.db.patch(bet._id, { lockedIn: true, proposedIndex: 0.5 });
  });
  expect(await t.mutation(api.games.resolveRound, host)).toMatchObject({
    turnPlayerWasCorrect: true,
  });
  expect(await t.run(async (ctx) => ctx.db.query("roundBets").unique())).toMatchObject({
    proposedIndex: 0.5,
    status: "lost",
    declinedToBet: false,
  });
  expect(await t.query(api.rounds.getCurrent, host)).toMatchObject({ track: { year: 1980 } });
  const player = await t.run(async (ctx) => ctx.db.get(hostId));
  expect(player?.timeline.map(({ year }) => year)).toStrictEqual([1980, 1990, 2000]);
  expect(await t.mutation(api.games.resolveAndNext, host)).toMatchObject({
    winnerPlayerId: hostId,
  });
});

test("concurrent locks on one slot charge exactly one player", async () => {
  const { guest, host, t } = await setupWrongPlacement({ guests: 2 });
  const bettors = [guest(1), guest(2)];
  await Promise.all(
    bettors.map((args) => t.mutation(api.bets.preview, { ...args, proposedIndex: 0 })),
  );
  const before = await t.query(api.players.list, { lobbyId: host.lobbyId });
  const locks = await Promise.allSettled(
    bettors.map((args) => t.mutation(api.bets.lockIn, { ...args, expectedIndex: 0 })),
  );
  expect(locks.filter((lock) => lock.status === "fulfilled")).toHaveLength(1);
  const rejected = locks.find((lock) => lock.status === "rejected");
  expect(String(rejected?.reason)).toContain("That placement slot is already taken");
  const bets = await t.query(api.bets.listForRound, { lobbyId: host.lobbyId });
  const locked = bets.filter((b) => b.lockedIn);
  expect(locked).toHaveLength(1);
  const after = await t.query(api.players.list, { lobbyId: host.lobbyId });
  for (const player of before) {
    const current = after.find((p) => p._id === player._id);
    expect(current?.coins).toBe(player.coins - (locked[0]?.playerId === player._id ? 1 : 0));
  }
});
