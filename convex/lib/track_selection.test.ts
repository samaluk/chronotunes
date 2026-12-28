import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";

import { decide } from "../../engine/bridge/wasm";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";
import { asSessionId } from "./sessions";
import { selectTrackForRound } from "./track_selection";

async function seedTracks(t: ReturnType<typeof convexTest>) {
  await t.run(async (ctx) => {
    await Promise.all(
      Array.from({ length: (2050 - 1950) / 5 + 1 }, (_, index) => {
        const year = 1950 + index * 5;
        return ctx.db.insert("tracks", {
          artist: `Artist ${year}`,
          createdAt: Date.now(),
          externalIds: { youtubeVideoId: `video${year}` },
          links: {},
          source: "test",
          title: `Song ${year}`,
          year,
        });
      }),
    );
  });
}

async function createGameWithPlayers(
  t: ReturnType<typeof convexTest>,
  minYear: number,
  maxYear: number,
) {
  const { code } = await t.mutation(api.lobbies.create, {
    displayName: "Host",
    sessionId: asSessionId("host-session"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "Player1",
    sessionId: asSessionId("player1-session"),
  });

  await t.mutation(api.lobbies.join, {
    code,
    displayName: "Player2",
    sessionId: asSessionId("player2-session"),
  });

  await t.mutation(api.lobbies.updateSettings, {
    code,
    sessionId: asSessionId("host-session"),
    settings: {
      allowBetRetraction: true,
      allowGuessTitleArtist: false,
      bettingWindowSeconds: 15,
      maxYear,
      minYear,
      showLiveBets: true,
      startingCoins: 3,
      targetTimelineSize: 10,
      turnSeconds: 60,
    },
  });

  const lobby = await t.query(api.lobbies.get, { code });
  if (!lobby) {
    throw new Error("Lobby not found");
  }
  const lobbyId = lobby._id;

  const result = await t.mutation(api.games.start, {
    lobbyId,
    sessionId: asSessionId("host-session"),
  });

  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unnecessary-type-assertion
  return { code, gameId: result.gameId as Id<"games"> };
}

test("selectTrackForRound returns track within year range", async () => {
  const t = convexTest(schema, modules);

  await seedTracks(t);

  const { gameId } = await createGameWithPlayers(t, 1980, 2000);

  const track = await t.run(async (ctx) => {
    return await selectTrackForRound(ctx, {
      gameId,
      maxYear: 2000,
      minYear: 1980,
    });
  });

  expect(track).not.toBeNull();
  // oxlint-disable-next-line typescript/no-non-null-assertion
  expect(track!.year).toBeGreaterThanOrEqual(1980);
  // oxlint-disable-next-line typescript/no-non-null-assertion
  expect(track!.year).toBeLessThanOrEqual(2000);
});

test("selectTrackForRound never returns track already used in game", async () => {
  const t = convexTest(schema, modules);

  await seedTracks(t);

  const { gameId } = await createGameWithPlayers(t, 1980, 2000);

  const firstTrack = await t.run(async (ctx) => {
    return await selectTrackForRound(ctx, {
      gameId,
      maxYear: 2000,
      minYear: 1980,
    });
  });

  expect(firstTrack).not.toBeNull();

  await t.run(async (ctx) => {
    const game = await ctx.db.get(gameId);
    if (!game) {
      return;
    }

    const players = await ctx.db
      .query("players")
      .filter((q) => q.eq(q.field("lobbyId"), game.lobbyId))
      .collect();

    // oxlint-disable-next-line typescript/no-non-null-assertion, typescript/no-unnecessary-type-assertion
    const player = players[0]!;
    await ctx.db.patch(player._id, {
      timeline: [
        {
          earnedAtRoundNumber: 1,
          earnedBy: "placement",
          // oxlint-disable-next-line typescript/no-non-null-assertion
          trackId: firstTrack!.trackId,
          // oxlint-disable-next-line typescript/no-non-null-assertion
          year: firstTrack!.year,
        },
      ],
      timelineSize: 1,
    });

    const rounds = await ctx.db
      .query("rounds")
      .filter((q) => q.eq(q.field("gameId"), gameId))
      .collect();

    await Promise.all(
      rounds
        // oxlint-disable-next-line typescript/no-non-null-assertion
        .filter((round) => round.trackId !== firstTrack!.trackId)
        .map((round) => ctx.db.delete(round._id)),
    );
  });

  const secondTrack = await t.run(async (ctx) => {
    return await selectTrackForRound(ctx, {
      gameId,
      maxYear: 2000,
      minYear: 1980,
    });
  });

  expect(secondTrack).not.toBeNull();
  // oxlint-disable-next-line typescript/no-non-null-assertion
  expect(secondTrack!.trackId).not.toBe(firstTrack!.trackId);
});

test("selectTrackForRound returns null if no tracks available", async () => {
  const t = convexTest(schema, modules);

  await t.run(async (ctx) => {
    await Promise.all(
      Array.from({ length: (1995 - 1980) / 5 + 1 }, (_, index) => {
        const year = 1980 + index * 5;
        return ctx.db.insert("tracks", {
          artist: "Artist",
          createdAt: Date.now(),
          externalIds: { youtubeVideoId: `video${year}` },
          links: {},
          source: "test",
          title: `Song ${year}`,
          year,
        });
      }),
    );
  });

  const { gameId } = await createGameWithPlayers(t, 1980, 2000);

  const allRounds = await t.run(
    async (ctx) =>
      await ctx.db
        .query("rounds")
        .filter((q) => q.eq(q.field("gameId"), gameId))
        .collect(),
  );

  await Promise.all(
    allRounds.map((round) =>
      t.run(async (ctx) => {
        const game = await ctx.db.get(gameId);
        if (!game) {
          return;
        }

        const players = await ctx.db
          .query("players")
          .filter((q) => q.eq(q.field("lobbyId"), game.lobbyId))
          .collect();

        await Promise.all(
          players.map((player) =>
            ctx.db.patch(player._id, {
              timeline: player.timeline.concat({
                earnedAtRoundNumber: 1,
                earnedBy: "placement" as const,
                trackId: round.trackId,
                year: 1990,
              }),
              timelineSize: player.timeline.length + 1,
            }),
          ),
        );
      }),
    ),
  );

  const game = await t.run(async (ctx) => await ctx.db.get(gameId));

  if (game) {
    const players = await t.run(
      async (ctx) =>
        await ctx.db
          .query("players")
          .filter((q) => q.eq(q.field("lobbyId"), game.lobbyId))
          .collect(),
    );

    const usedTrackIds = new Set<string>();
    for (const player of players) {
      for (const entry of player.timeline) {
        usedTrackIds.add(entry.trackId);
      }
    }

    const allTracks = await t.run(async (ctx) => await ctx.db.query("tracks").collect());

    const unusedTracks = allTracks.filter((track) => !usedTrackIds.has(track._id));

    await Promise.all(
      unusedTracks.flatMap((track) =>
        players.map((player) =>
          t.run(async (ctx) => {
            await ctx.db.patch(player._id, {
              timeline: player.timeline.concat({
                earnedAtRoundNumber: 1,
                earnedBy: "placement" as const,
                trackId: track._id,
                year: track.year,
              }),
              timelineSize: player.timeline.length + 1,
            });
          }),
        ),
      ),
    );

    for (const track of unusedTracks) {
      usedTrackIds.add(track._id);
    }
  }

  const track = await t.run(async (ctx) => {
    return await selectTrackForRound(ctx, {
      gameId,
      maxYear: 2000,
      minYear: 1980,
    });
  });

  expect(track).toBeNull();
});

test("selectTrackForRound respects year range boundaries", async () => {
  const t = convexTest(schema, modules);

  await t.run(async (ctx) => {
    await Promise.all(
      Array.from({ length: 1995 - 1985 + 1 }, (_, index) => {
        const year = 1985 + index;
        return ctx.db.insert("tracks", {
          artist: `Artist ${year}`,
          createdAt: Date.now(),
          externalIds: { youtubeVideoId: `video${year}` },
          links: {},
          source: "test",
          title: `Song ${year}`,
          year,
        });
      }),
    );
  });

  const { gameId } = await createGameWithPlayers(t, 1985, 1995);

  const track = await t.run(async (ctx) => {
    return await selectTrackForRound(ctx, {
      gameId,
      maxYear: 1995,
      minYear: 1985,
    });
  });

  expect(track).not.toBeNull();
  // oxlint-disable-next-line typescript/no-non-null-assertion
  expect(track!.year).toBeGreaterThanOrEqual(1985);
  // oxlint-disable-next-line typescript/no-non-null-assertion
  expect(track!.year).toBeLessThanOrEqual(1995);
});

test("a fractional legacy year projects, deals and draws at the same inclusive upper bound", async () => {
  const t = convexTest(schema, modules);
  const track = { title: "Boundary", artist: "Cloud Count", year: 1990.5 };
  await expect(t.mutation(api.tracks.importTracks, { tracks: [track] })).rejects.toThrow(
    "Track year must be between 1900 and 2030",
  );
  const trackIds = await t.run((ctx) =>
    Promise.all(
      [1989.99, 1990, 1990.1, 1990.25, 1990.5, 1990.99, 1991].map((year) =>
        ctx.db.insert("tracks", {
          ...track,
          year,
          createdAt: 1,
          source: "fixture",
          externalIds: {},
          links: {},
        }),
      ),
    ),
  );
  const projected = await t.query(api.tracks.getPublicByIds, { trackIds });
  expect(projected.map((row) => row.year)).toStrictEqual([
    1989, 1990, 1990, 1990, 1990, 1990, 1991,
  ]);
  const { gameId } = await createGameWithPlayers(t, 1990, 1990);
  const remaining = await t.run((ctx) =>
    selectTrackForRound(ctx, { gameId, minYear: 1990.8, maxYear: 1990.9 }),
  );
  expect(remaining?.year).toBe(1990);
  expect(trackIds.slice(1, -1)).toContain(remaining?.trackId);
  expect(decide({ yearRange: { min: 1990.8, max: 1990.9 } })).toStrictEqual({
    minYear: 1990,
    maxYear: 1990,
    until: 1991,
  });
});
