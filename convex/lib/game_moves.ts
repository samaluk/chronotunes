import type { SessionId } from "convex-helpers/server/sessions";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { getGameContext, getLobbyPlayers } from "./game_context";
import { DEFAULT_SETTINGS } from "./lobby_settings";
import { drawItems, shuffleArray } from "./random";
import { execute } from "./rules_engine";
import type { Command, Confirmation, Position, Track } from "./rules_engine";
import { mutationWithSession } from "./sessions";
import { selectTrackForRound } from "./track_selection";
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

/**
 * The engine works in whole numbers, but older versions stored any number a client sent. A slot that
 * is not one lies outside every timeline, so it never wins a card.
 */
const storedSlot = (index: number): number =>
  Number.isSafeInteger(index) ? index : Number.MAX_SAFE_INTEGER;

/** Older lobbies can hold a target of 0 or NaN, because nothing used it. */
const storedTarget = (target: number): number =>
  target >= 1 && Number.isSafeInteger(Math.ceil(target))
    ? Math.ceil(target)
    : DEFAULT_SETTINGS.targetTimelineSize;

const storedCoins = (coins: number): number =>
  Number.isSafeInteger(Math.floor(coins)) ? Math.floor(coins) : 0;

const toTrack = ({ _id, year }: Pick<Doc<"tracks">, "_id" | "year">): Track =>
  withWholeYear({ trackId: _id, year });

async function loadTable(ctx: MutationCtx, lobbyId: Id<"lobbies">): Promise<Table> {
  const { game, lobby, round } = await getGameContext(ctx, lobbyId);
  const [players, track, bets] = await Promise.all([
    getLobbyPlayers(ctx, lobbyId),
    round ? ctx.db.get(round.trackId) : null,
    round
      ? ctx.db
          .query("roundBets")
          .withIndex("by_round", (q) => q.eq("roundId", round._id))
          .collect()
      : [],
  ]);
  return { bets, game, lobby, players, round: round ?? null, track };
}

function readRound(table: Table, round: Doc<"rounds">): RoundPosition {
  const { placement, placementPreview, resolution } = round;
  return {
    bets: table.bets.map((bet) => ({
      betId: bet._id,
      declinedToBet: bet.declinedToBet ?? false,
      lockedIn: bet.lockedIn,
      playerId: bet.playerId,
      proposedIndex: storedSlot(bet.proposedIndex),
      status: bet.status,
    })),
    phase: round.phase,
    placement: placement ? storedSlot(placement.proposedIndex) : null,
    placementPreview: placementPreview ? storedSlot(placementPreview.proposedIndex) : null,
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
  return {
    game: game && {
      currentRoundNumber: game.currentRoundNumber,
      status: game.status,
      turnOrder: game.turnOrder,
      turnPlayerId: game.turnPlayerId ?? null,
      winnerPlayerId: game.winnerPlayerId ?? null,
    },
    players: players.map(({ _id, coins, timeline }) => ({
      coins: storedCoins(coins),
      playerId: _id,
      timeline: timeline.map(withWholeYear),
    })),
    round: round && readRound(table, round),
    targetTimelineSize: storedTarget(lobby.settings.targetTimelineSize),
  };
}

async function savePlayers(ctx: MutationCtx, table: Table, next: Position): Promise<void> {
  const trackIds = (timeline: Doc<"players">["timeline"]): string =>
    timeline.map((entry) => entry.trackId).join();
  const stored = new Map(table.players.map((player) => [player._id, player]));

  await Promise.all(
    next.players.map(async ({ coins, playerId, timeline }) => {
      const player = stored.get(playerId);
      if (player?.coins !== coins) {
        await ctx.db.patch(playerId, { coins });
      }
      if (!player || trackIds(player.timeline) !== trackIds(timeline)) {
        await ctx.db.patch(playerId, { timeline, timelineSize: timeline.length });
      }
    }),
  );
}

async function saveBets(
  ctx: MutationCtx,
  table: Table,
  roundId: Id<"rounds">,
  bets: RoundPosition["bets"],
): Promise<void> {
  const placedAt = Date.now();
  const kept = new Set(bets.map((bet) => bet.betId));
  const stored = new Map(table.bets.map((bet) => [bet._id, bet]));

  await Promise.all([
    ...table.bets.filter((bet) => !kept.has(bet._id)).map((bet) => ctx.db.delete(bet._id)),
    ...bets.map(async ({ betId, ...bet }) => {
      const before = betId && stored.get(betId);
      if (!before) {
        await ctx.db.insert("roundBets", { ...bet, placedAt, roundId });
        return;
      }
      const { declinedToBet, lockedIn, proposedIndex, status } = bet;
      const indexChanged = storedSlot(before.proposedIndex) !== proposedIndex;
      if (indexChanged || (before.declinedToBet ?? false) !== declinedToBet) {
        await ctx.db.patch(before._id, {
          declinedToBet,
          placedAt: before.lockedIn ? before.placedAt : placedAt,
          ...(indexChanged ? { proposedIndex } : {}),
        });
      }
      if (before.lockedIn !== lockedIn || before.status !== status) {
        await ctx.db.patch(before._id, { lockedIn, status });
      }
    }),
  ]);
}

async function saveRound(
  ctx: MutationCtx,
  table: Table,
  gameId: Id<"games">,
  next: RoundPosition,
): Promise<Id<"rounds">> {
  const now = Date.now();
  if (next.roundId === null) {
    return await ctx.db.insert("rounds", {
      gameId,
      phase: next.phase,
      roundNumber: next.roundNumber,
      startedAt: now,
      trackId: next.track.trackId,
      turnPlayerId: next.turnPlayerId,
    });
  }
  const before = table.round && readRound(table, table.round);
  if (next.placementPreview !== null && next.placementPreview !== before?.placementPreview) {
    await ctx.db.patch(next.roundId, {
      placementPreview: { proposedIndex: next.placementPreview, updatedAt: now },
    });
  }
  if (next.placement !== null && next.placement !== before?.placement) {
    await ctx.db.patch(next.roundId, {
      phase: next.phase,
      placement: { proposedIndex: next.placement, submittedAt: now },
    });
  }
  if (next.resolution && !before?.resolution) {
    await ctx.db.patch(next.roundId, {
      phase: next.phase,
      resolution: { ...next.resolution, resolvedAt: now },
    });
  }
  await saveBets(ctx, table, next.roundId, next.bets);
  return next.roundId;
}

/** Writes what a command changed. Documents it did not touch are left alone. */
async function savePosition(
  ctx: MutationCtx,
  table: Table,
  next: Position,
): Promise<{ gameId: Id<"games">; roundId: Id<"rounds"> | null }> {
  if (!next.game) {
    throw new Error("The rules engine returned no game");
  }
  const { currentRoundNumber, status, turnOrder } = next.game;
  const turnPlayerId = next.game.turnPlayerId ?? undefined;
  const gameId =
    table.game?._id ??
    (await ctx.db.insert("games", {
      currentRoundNumber,
      lobbyId: table.lobby._id,
      startedAt: Date.now(),
      status,
      turnOrder,
      turnPlayerId,
    }));

  await savePlayers(ctx, table, next);
  const roundId = next.round && (await saveRound(ctx, table, gameId, next.round));

  if (roundId && roundId !== table.game?.currentRoundId) {
    await ctx.db.patch(gameId, { currentRoundId: roundId, currentRoundNumber, turnPlayerId });
  }
  if (!table.game) {
    await ctx.db.patch(table.lobby._id, { activeGameId: gameId, status: "in_game" });
  } else if (status === "finished") {
    const winnerPlayerId = next.game.winnerPlayerId ?? undefined;
    await ctx.db.patch(gameId, { endedAt: Date.now(), status, winnerPlayerId });
    await ctx.db.patch(table.lobby._id, { status: "finished" });
  } else if (next.game.winnerPlayerId && !table.game.winnerPlayerId) {
    await ctx.db.patch(gameId, { winnerPlayerId: next.game.winnerPlayerId });
  }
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
  if (!Number.isSafeInteger(args.proposedIndex)) {
    throw new ConvexError("Proposed index must be a whole number");
  }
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
  if (!next.round?.resolution) {
    throw new Error("The rules engine resolved a round without a result");
  }
  return next.round.resolution;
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
  const drawn =
    table.game &&
    (await selectTrackForRound(ctx, {
      gameId: table.game._id,
      maxYear: table.lobby.settings.maxYear,
      minYear: table.lobby.settings.minYear,
    }));
  const track = drawn && toTrack({ _id: drawn.trackId, year: drawn.year });
  const next = execute(
    readPosition(table),
    move === "nextRound" ? { nextRound: { track } } : { skipTurn: { track } },
    args.roundId,
  );
  const { roundId } = await savePosition(ctx, table, next);

  if (next.game?.status === "finished" || !next.round || !roundId) {
    const winnerPlayerId = next.game?.winnerPlayerId ?? null;
    return {
      gameEnded: true,
      nextRoundId: null,
      nextTurnPlayerId: null,
      noTracksAvailable: track === null,
      winnerPlayerId,
    };
  }
  return {
    gameEnded: false,
    nextRoundId: roundId,
    nextTurnPlayerId: next.round.turnPlayerId,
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
  const catalog = await ctx.db
    .query("tracks")
    .filter((q) => q.and(q.gte(q.field("year"), minYear), q.lte(q.field("year"), maxYear)))
    .collect();

  const table: Table = { bets: [], game: null, lobby, players, round: null, track: null };
  const turnOrder = shuffleArray(players.map((player) => player._id));
  const tracks = drawItems(catalog, players.length + 1).map(toTrack);
  const next = execute(readPosition(table), {
    startGame: { startingCoins: storedCoins(startingCoins), tracks, turnOrder },
  });
  const { gameId, roundId } = await savePosition(ctx, table, next);
  if (!roundId) {
    throw new Error("The rules engine started a game without a round");
  }
  return { gameId, roundId };
}
