import { decide } from "../../engine/bridge/wasm";
import { storedSlot, storedNumbers } from "../../engine/bridge/slots";
import type { SessionId } from "convex-helpers/server/sessions";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { getGameContext, getLobbyPlayers, roundWagers } from "./game_context";
import { execute } from "./rules_engine";
import type { Command, Confirmation, Move, Position, Track } from "./rules_engine";
import { mutationWithSession } from "./sessions";
import { loadCatalog, selectTrackForRound, randomSeed } from "./track_selection";
import { withWholeYear } from "./track_validation";

/** The stored documents behind a position. */
interface Table {
  bets: Doc<"roundBets">[];
  game: Doc<"games"> | null;
  lobby: Doc<"lobbies">;
  players: Doc<"players">[];
  round: Doc<"rounds"> | null;
  track: Doc<"tracks"> | null;
}

export type RoundPosition = NonNullable<Position["round"]>;

const toTrack = ({ _id, year }: Pick<Doc<"tracks">, "_id" | "year">): Track =>
  withWholeYear({ trackId: _id, year });

async function loadTable(ctx: MutationCtx, lobbyId: Id<"lobbies">): Promise<Table> {
  const { game, lobby, round } = await getGameContext(ctx, lobbyId);
  const [players, track, bets] = await Promise.all([
    getLobbyPlayers(ctx, lobbyId),
    round ? ctx.db.get(round.trackId) : null,
    round ? roundWagers(ctx, round._id) : [],
  ]);
  return { bets, game, lobby, players, round: round ?? null, track };
}

function readRound(table: Table, round: Doc<"rounds">, slots: number[]): RoundPosition {
  const { placement, placementPreview, resolution } = round;
  return {
    bets: table.bets.map((bet, i) => ({
      betId: bet._id,
      declinedToBet: bet.declinedToBet ?? false,
      lockedIn: bet.lockedIn,
      playerId: bet.playerId,
      proposedIndex: slots[i + 2],
      status: bet.status,
    })),
    departedTimeline: round.departedTimeline?.map(withWholeYear),
    phase: round.phase,
    placement: placement ? slots[0] : null,
    placementPreview: placementPreview ? slots[1] : null,
    resolution: resolution
      ? {
          awardedPlayerIds: resolution.awardedPlayerIds,
          coinDeltas: resolution.coinDeltas,
          turnPlayerWasCorrect: resolution.turnPlayerWasCorrect,
          validIndexMax: resolution.validIndexMax,
          validIndexMin: resolution.validIndexMin,
        }
      : null,
    roundId: round._id,
    roundNumber: round.roundNumber,
    track: table.track ? toTrack(table.track) : { trackId: round.trackId, year: null },
    turnPlayerId: round.turnPlayerId,
  };
}

function readPosition(table: Table): Position {
  const { game, lobby, players, round } = table;
  const numbers = storedNumbers({
    target: lobby.settings.targetTimelineSize,
    coins: players.map((player) => player.coins),
    slots: [
      round?.placement?.proposedIndex ?? 0,
      round?.placementPreview?.proposedIndex ?? 0,
      ...table.bets.map((bet) => bet.proposedIndex),
    ],
  });
  return {
    game: game && {
      currentRoundNumber: game.currentRoundNumber,
      status: game.status,
      turnOrder: game.turnOrder,
      turnPlayerId: game.turnPlayerId ?? null,
      winnerPlayerId: game.winnerPlayerId ?? null,
    },
    players: players.map(({ _id, away, timeline }, i) => ({
      away,
      coins: numbers.coins[i],
      playerId: _id,
      timeline: timeline.map(withWholeYear),
    })),
    round: round && readRound(table, round, numbers.slots),
    targetTimelineSize: numbers.target,
  };
}

async function saveRound(
  ctx: MutationCtx,
  gameId: Id<"games">,
  next: RoundPosition,
  writes: Move["writes"],
): Promise<Id<"rounds">> {
  const { openedAt, previewAt, submittedAt, resolvedAt } = writes;
  if (openedAt !== null) {
    return await ctx.db.insert("rounds", {
      gameId,
      phase: next.phase,
      roundNumber: next.roundNumber,
      startedAt: openedAt,
      trackId: next.track.trackId,
      turnPlayerId: next.turnPlayerId,
    });
  }
  if (!next.roundId) throw new Error("Missing existing round ID");
  if (next.placementPreview !== null && previewAt !== null) {
    await ctx.db.patch(next.roundId, {
      placementPreview: { proposedIndex: next.placementPreview, updatedAt: previewAt },
    });
  }
  if (next.placement !== null && submittedAt !== null) {
    await ctx.db.patch(next.roundId, {
      phase: next.phase,
      placement: { proposedIndex: next.placement, submittedAt },
    });
  }
  if (next.resolution && resolvedAt !== null) {
    await ctx.db.patch(next.roundId, {
      phase: next.phase,
      resolution: { ...next.resolution, resolvedAt },
    });
  }
  return next.roundId;
}

async function updateGame(
  ctx: MutationCtx,
  gameId: Id<"games">,
  roundId: Id<"rounds"> | null,
  game: NonNullable<Position["game"]>,
  writes: Move["writes"],
) {
  const { endedAt, winnerChanged } = writes;
  const { currentRoundNumber, status, winnerPlayerId } = game;
  if (roundId && writes.openedAt !== null) {
    await ctx.db.patch(gameId, {
      currentRoundId: roundId,
      currentRoundNumber,
      turnPlayerId: game.turnPlayerId ?? undefined,
    });
  }
  if (endedAt !== null || winnerChanged) {
    await ctx.db.patch(gameId, {
      ...(winnerChanged ? { winnerPlayerId: winnerPlayerId ?? undefined } : {}),
      ...(endedAt === null ? {} : { status, endedAt }),
    });
  }
}

/** Writes what a command changed. Documents it did not touch are left alone. */
async function savePosition(
  ctx: MutationCtx,
  table: Table,
  { position: next, writes }: Move,
): Promise<{ gameId: Id<"games">; roundId: Id<"rounds"> | null }> {
  if (!next.game) {
    throw new Error("The rules engine returned no game");
  }
  const { currentRoundNumber, status, turnOrder } = next.game;
  const turnPlayerId = next.game.turnPlayerId ?? undefined;
  const { startedAt, lobbyStatus } = writes;
  const gameId =
    startedAt === null
      ? table.game?._id
      : await ctx.db.insert("games", {
          currentRoundNumber,
          lobbyId: table.lobby._id,
          startedAt,
          status,
          turnOrder,
          turnPlayerId,
        });
  if (!gameId) throw new Error("Missing existing game ID");
  const roundId = next.round && (await saveRound(ctx, gameId, next.round, writes));
  await Promise.all([
    ...writes.players.map(({ playerId, ...fields }) => ctx.db.patch(playerId, fields)),
    ...writes.insertBets.map((bet) => {
      if (!roundId) throw new Error("Missing round for new wager");
      return ctx.db.insert("roundBets", { ...bet, roundId });
    }),
    ...writes.updateBets.map(({ row, ...fields }) => ctx.db.patch(table.bets[row]._id, fields)),
    ...writes.deleteBets.map((row) => ctx.db.delete(table.bets[row]._id)),
  ]);
  await updateGame(ctx, gameId, roundId, next.game, writes);
  if (lobbyStatus !== null)
    await ctx.db.patch(table.lobby._id, { activeGameId: gameId, status: lobbyStatus });
  return { gameId, roundId };
}

async function playMove(
  ctx: MutationCtx & { sessionId: SessionId },
  args: { lobbyId: Id<"lobbies">; roundId?: Id<"rounds"> },
  toCommand: (playerId: Id<"players"> | null) => Command,
): Promise<null> {
  const table = await loadTable(ctx, args.lobbyId);
  const player = table.players.find(({ sessionId }) => sessionId === ctx.sessionId);
  const next = execute(readPosition(table), toCommand(player?._id ?? null), args.roundId);
  await savePosition(ctx, table, next);
  return null;
}

/** `roundId` is the round on the caller's screen. Clients loaded before it existed leave it out. */
export const moveArgs = { lobbyId: v.id("lobbies"), roundId: v.optional(v.id("rounds")) };

/** An explicit null means no preview was visible. Older clients omit the expectation. */
export const confirmationMutation = (toCommand: (selection: Confirmation) => Command) =>
  mutationWithSession({
    args: { ...moveArgs, expectedIndex: v.optional(v.union(v.number(), v.null())) },
    handler: async (ctx, args) => {
      const { expectedIndex } = args;
      const expected =
        expectedIndex === undefined
          ? undefined
          : {
              index: expectedIndex === null ? null : storedSlot(expectedIndex),
            };
      return await playMove(ctx, args, (playerId) => toCommand({ expected, playerId }));
    },
  });

export const slotArgs = { ...moveArgs, proposedIndex: v.number() };

export async function previewSlot(
  ctx: MutationCtx & { sessionId: SessionId },
  args: { lobbyId: Id<"lobbies">; roundId?: Id<"rounds">; proposedIndex: number },
  toCommand: (playerId: Id<"players"> | null, index: number) => Command,
): Promise<null> {
  const error = decide({ slotError: { index: args.proposedIndex } });
  if (typeof error !== "string") throw new Error("Invalid slot validation result");
  if (error) throw new ConvexError(error);
  return await playMove(ctx, args, (playerId) => toCommand(playerId, args.proposedIndex));
}

/** Scores the round. The caller has checked that the session is the host's. */
export async function resolveCurrentRound(
  ctx: MutationCtx,
  args: { lobbyId: Id<"lobbies">; roundId?: Id<"rounds"> },
): Promise<NonNullable<RoundPosition["resolution"]>> {
  const table = await loadTable(ctx, args.lobbyId);
  const next = execute(readPosition(table), { resolveRound: {} }, args.roundId);
  await savePosition(ctx, table, next);
  if (!next.position.round?.resolution) {
    throw new Error("The rules engine resolved a round without a result");
  }
  return next.position.round.resolution;
}

export type AdvanceResult =
  | {
      gameEnded: true;
      nextRoundId: null;
      nextTurnPlayerId: null;
      noTracksAvailable: boolean;
      winnerPlayerId: Id<"players"> | null;
    }
  | {
      gameEnded: false;
      nextRoundId: Id<"rounds">;
      nextTurnPlayerId: Id<"players">;
      noTracksAvailable: false;
      winnerPlayerId: null;
    };

/** Moves on to the next round, or ends the game. The caller has checked for the host's session. */
export async function advanceGame(
  ctx: MutationCtx,
  args: { lobbyId: Id<"lobbies">; roundId?: Id<"rounds"> },
  move: "nextRound" | "skipTurn",
): Promise<AdvanceResult> {
  const table = await loadTable(ctx, args.lobbyId);
  const track =
    table.game &&
    (await selectTrackForRound(
      ctx,
      {
        gameId: table.game._id,
        maxYear: table.lobby.settings.maxYear,
        minYear: table.lobby.settings.minYear,
      },
      table.players,
    ));
  const next = execute(
    readPosition(table),
    move === "nextRound" ? { nextRound: { track } } : { skipTurn: { track } },
    args.roundId,
  );
  const { roundId } = await savePosition(ctx, table, next);

  if (next.writes.endedAt !== null) {
    const winnerPlayerId = next.position.game?.winnerPlayerId ?? null;
    return {
      gameEnded: true,
      nextRoundId: null,
      nextTurnPlayerId: null,
      noTracksAvailable: next.writes.exhausted,
      winnerPlayerId,
    };
  }
  if (!next.position.round || !roundId) throw new Error("Missing next round");
  return {
    gameEnded: false,
    nextRoundId: roundId,
    nextTurnPlayerId: next.position.round.turnPlayerId,
    noTracksAvailable: false,
    winnerPlayerId: null,
  };
}

/** Deals everyone a track and opens the first round. The caller has checked for the host's session. */
export async function startGame(
  ctx: MutationCtx,
  lobby: Doc<"lobbies">,
): Promise<{ gameId: Id<"games">; roundId: Id<"rounds"> }> {
  const players = await getLobbyPlayers(ctx, lobby._id);
  const { maxYear, minYear, startingCoins } = lobby.settings;
  const catalog = await loadCatalog(ctx, minYear, maxYear);
  const table: Table = { bets: [], game: null, lobby, players, round: null, track: null };
  const next = execute(readPosition(table), {
    deal: {
      draw: {
        ...catalog,
        seed: randomSeed(),
      },
      startingCoins: storedNumbers({ starting: startingCoins, slots: [], coins: [] }).starting,
    },
  });
  const { gameId, roundId } = await savePosition(ctx, table, next);
  if (!roundId) {
    throw new Error("The rules engine started a game without a round");
  }
  return { gameId, roundId };
}
