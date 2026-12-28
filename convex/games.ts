import { project } from "../engine/bridge/projection";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, query } from "./_generated/server";
import { attendance } from "./lib/attendance";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { discardGame, getLobbyPlayers } from "./lib/game_context";
import { advanceGame, moveArgs, resolveCurrentRound, startGame } from "./lib/game_moves";
import { roomPlan } from "./lib/lobby_settings";
import { mutationWithSession } from "./lib/sessions";
import { withWholeYear } from "./lib/track_validation";

const getLobbyOrThrow = async (ctx: MutationCtx, lobbyId: Id<"lobbies">) => {
  const lobby = await ctx.db.get(lobbyId);

  if (!lobby) {
    throw new ConvexError("Lobby not found");
  }

  return lobby;
};

async function hostAction(
  ctx: MutationCtx & { sessionId: string },
  lobbyId: Id<"lobbies">,
  action: "start" | "skip" | "next" | "resolve",
) {
  const lobby = await getLobbyOrThrow(ctx, lobbyId);
  roomPlan({ action, host: lobby.hostSessionId === ctx.sessionId, status: lobby.status });
  return lobby;
}

export const start = mutationWithSession({
  args: { lobbyId: v.id("lobbies") },
  handler: async (ctx, args) => {
    const lobby = await hostAction(ctx, args.lobbyId, "start");
    return await startGame(ctx, lobby);
  },
});

export const getCurrent = query({
  args: { lobbyId: v.id("lobbies") },
  handler: async (ctx, args) => {
    const lobby = await ctx.db.get(args.lobbyId);

    if (!lobby?.activeGameId) {
      return null;
    }

    return await ctx.db.get(lobby.activeGameId);
  },
});

export const skipTurn = mutationWithSession({
  args: moveArgs,
  handler: async (ctx, args) => {
    await hostAction(ctx, args.lobbyId, "skip");
    return await advanceGame(ctx, args, "skipTurn");
  },
});

export const resolveAndNext = mutationWithSession({
  args: moveArgs,
  handler: async (ctx, args) => {
    await hostAction(ctx, args.lobbyId, "next");
    return await advanceGame(ctx, args, "nextRound");
  },
});

export const resolveRound = mutationWithSession({
  args: moveArgs,
  handler: async (ctx, args) => {
    await hostAction(ctx, args.lobbyId, "resolve");
    const { awardedPlayerIds, turnPlayerWasCorrect } = await resolveCurrentRound(ctx, args);
    return { awardedPlayerIds, success: true, turnPlayerWasCorrect };
  },
});

/** Loads the finished game for a lobby, or null when none exists. */
const getFinishedGame = async (ctx: QueryCtx, lobbyId: Id<"lobbies">) => {
  const lobby = await ctx.db.get(lobbyId);

  if (!lobby?.activeGameId) {
    return null;
  }

  return ctx.db.get(lobby.activeGameId);
};

const toRoundWithTrack = async (ctx: QueryCtx, round: Doc<"rounds">) => {
  const track = await ctx.db.get(round.trackId);

  return {
    ...round,
    track: track
      ? {
          _id: track._id,
          artist: track.artist,
          title: track.title,
          year: withWholeYear(track).year,
        }
      : null,
  };
};

const toPlayerSummary = (player: Doc<"players">) => ({
  _id: player._id,
  coins: player.coins,
  displayName: player.displayName,
  isHost: player.isHost,
  timeline: player.timeline.map(withWholeYear),
  timelineSize: player.timelineSize,
});

const toGameSummary = (game: Doc<"games">) => ({
  _id: game._id,
  currentRoundNumber: game.currentRoundNumber,
  endedAt: game.endedAt,
  startedAt: game.startedAt,
  status: game.status,
  winnerPlayerId: game.winnerPlayerId,
});

export const getResults = query({
  args: { lobbyId: v.id("lobbies") },
  handler: async (ctx, args) => {
    const game = await getFinishedGame(ctx, args.lobbyId);

    if (!game || !project({ status: game.status }).finished) {
      return null;
    }

    // Player list and round history are independent reads.
    const [players, rounds] = await Promise.all([
      getLobbyPlayers(ctx, args.lobbyId),
      ctx.db
        .query("rounds")
        .withIndex("by_game", (q) => q.eq("gameId", game._id))
        .collect(),
    ]);

    const roundsWithTracks = await Promise.all(rounds.map((round) => toRoundWithTrack(ctx, round)));

    return {
      game: toGameSummary(game),
      players: players.map(toPlayerSummary),
      rounds: roundsWithTracks,
    };
  },
});

export const playAgain = mutationWithSession({
  args: { lobbyId: v.id("lobbies"), expectedGameId: v.optional(v.id("games")) },
  handler: async (ctx, args) => {
    const { lobbyId } = args;
    const { sessionId } = ctx;

    const lobby = await getLobbyOrThrow(ctx, lobbyId);
    const { reset } = roomPlan({
      action: "reset",
      status: lobby.status,
      host: lobby.hostSessionId === sessionId,
      current: lobby.settings,
      expected: args.expectedGameId,
      game: lobby.activeGameId,
    });
    await resetGame(ctx, lobbyId, reset, await getLobbyPlayers(ctx, lobbyId));
    return { success: true };
  },
});

// Read the room, standings and each seat's last connection in the same
// transaction as the reset. Never accept timestamps from the operator.
export const retireAbandoned = internalMutation({
  args: { lobbyId: v.id("lobbies"), expectedGameId: v.id("games") },
  returns: v.null(),
  handler: async (ctx, { lobbyId, expectedGameId }) => {
    const [lobby, game, players] = await Promise.all([
      getLobbyOrThrow(ctx, lobbyId),
      ctx.db.get(expectedGameId),
      getLobbyPlayers(ctx, lobbyId),
    ]);
    const { candidates } = await attendance(ctx, players);
    const { reset } = roomPlan({
      action: "retire",
      status: lobby.status,
      expected: expectedGameId,
      game: lobby.activeGameId,
      current: lobby.settings,
      retirement: {
        lobby: lobbyId,
        gameLobby: game?.lobbyId,
        status: game?.status,
        endedAt: game?.endedAt,
        now: Date.now(),
        seats: players.map(({ createdAt }, index) => ({
          createdAt,
          heartbeat: candidates[index].entries[0],
        })),
      },
    });
    await resetGame(ctx, lobbyId, reset, players);
    return null;
  },
});

async function resetGame(
  ctx: MutationCtx,
  lobbyId: Id<"lobbies">,
  reset: ReturnType<typeof roomPlan>["reset"],
  players: Doc<"players">[],
) {
  if (!reset) throw new Error("Missing rematch state");
  await ctx.db.patch(lobbyId, {
    activeGameId: undefined,
    status: reset.status,
    hostTransferDeadline: undefined,
  });
  await Promise.all(players.map((player) => ctx.db.patch(player._id, reset.seat)));
  if (reset.discard) await discardGame(ctx, lobbyId, reset.discard);
}
