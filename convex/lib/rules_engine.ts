import { validate } from "convex-helpers/validators";
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";

import type { Id } from "../_generated/dataModel";
import schema, { roundOutcome } from "../schema";
import { askEngine, decide } from "../../engine/bridge/wasm";

/**
 * The only way into the game rules, which are written in Blood (engine/rules) and compiled to
 * WebAssembly. A position and a command go in. The next position or a rejection comes out.
 */

const { games, players, roundBets, rounds } = schema.tables;

const orNull = {
  index: v.union(v.number(), v.null()),
  player: v.union(v.id("players"), v.null()),
};

const track = v.object({ trackId: v.id("tracks"), year: orNull.index });

const position = v.object({
  game: v.union(
    v.null(),
    v.object({
      currentRoundNumber: v.number(),
      status: games.validator.fields.status,
      turnOrder: v.array(v.id("players")),
      turnPlayerId: orNull.player,
      winnerPlayerId: orNull.player,
    }),
  ),
  players: v.array(
    v.object({
      away: players.validator.fields.away,
      coins: v.number(),
      playerId: v.id("players"),
      timeline: players.validator.fields.timeline,
    }),
  ),
  round: v.union(
    v.null(),
    v.object({
      bets: v.array(
        v.object({
          betId: v.union(v.id("roundBets"), v.null()),
          declinedToBet: v.boolean(),
          lockedIn: v.boolean(),
          playerId: v.id("players"),
          proposedIndex: v.number(),
          status: roundBets.validator.fields.status,
        }),
      ),
      departedTimeline: rounds.validator.fields.departedTimeline,
      phase: rounds.validator.fields.phase,
      placement: orNull.index,
      placementPreview: orNull.index,
      resolution: v.union(v.null(), v.object(roundOutcome)),
      roundId: v.union(v.id("rounds"), v.null()),
      roundNumber: v.number(),
      track,
      turnPlayerId: v.id("players"),
    }),
  ),
  targetTimelineSize: v.number(),
});

const writes = v.object({
  lobbyStatus: v.union(schema.tables.lobbies.validator.fields.status, v.null()),
  startedAt: orNull.index,
  endedAt: orNull.index,
  openedAt: orNull.index,
  previewAt: orNull.index,
  submittedAt: orNull.index,
  resolvedAt: orNull.index,
  players: v.array(
    v.object({
      playerId: v.id("players"),
      coins: v.optional(v.number()),
      timeline: v.optional(players.validator.fields.timeline),
      timelineSize: v.optional(v.number()),
    }),
  ),
  insertBets: v.array(
    v.object({
      playerId: v.id("players"),
      placedAt: v.number(),
      proposedIndex: v.number(),
      declinedToBet: v.boolean(),
      lockedIn: v.boolean(),
      status: roundBets.validator.fields.status,
    }),
  ),
  updateBets: v.array(
    v.object({
      row: v.number(),
      placedAt: v.optional(v.number()),
      proposedIndex: v.optional(v.number()),
      declinedToBet: v.optional(v.boolean()),
      lockedIn: v.optional(v.boolean()),
      status: v.optional(roundBets.validator.fields.status),
    }),
  ),
  deleteBets: v.array(v.number()),
  winnerChanged: v.boolean(),
  exhausted: v.boolean(),
});

const accepted = v.object({ position, writes });
export type Move = Infer<typeof accepted>;

const response = v.union(
  v.object({ accepted }),
  v.object({ rejected: v.object({ reason: v.string(), message: v.string() }) }),
);

export type Position = Infer<typeof position>;
export type Track = Infer<typeof track>;

export interface PlayerCommand {
  playerId: Id<"players"> | null;
}

export type Confirmation = PlayerCommand & { expected?: { index: number | null } };

export interface Draw {
  catalog: Track[];
  maxYear: number;
  minYear: number;
  seed: number;
  used?: Id<"tracks">[];
  history?: {
    rounds: { trackId: Id<"tracks">; departedDeal?: Id<"tracks">[] }[];
    timelines: { trackId: Id<"tracks"> }[][];
  };
}

export function drawTrack(draw: Draw): { trackId: Id<"tracks">; year: number } | null {
  const result = decide({ draw: { draw } });
  if (
    !validate(v.union(v.object({ trackId: v.id("tracks"), year: v.number() }), v.null()), result)
  ) {
    throw new Error("Invalid catalog draw");
  }
  return result;
}

export type Command =
  | { deal: { draw: Draw; startingCoins: number } }
  | {
      startGame: {
        startingCoins: number;
        tracks: Track[];
        turnOrder: Id<"players">[];
      };
    }
  | { previewPlacement: PlayerCommand & { index: number; initializeOnly?: boolean } }
  | { submitPlacement: Confirmation }
  | { declineBet: Confirmation }
  | { previewBet: PlayerCommand & { index: number } }
  | { lockBet: Confirmation }
  | { cancelBet: Confirmation }
  | { resolveRound: Record<string, never> }
  | { nextRound: { track: Track | null } }
  | { skipTurn: { track: Track | null } };

/**
 * Applies a command, or throws the rejection as a `ConvexError`. `expectedRoundId` is the round the
 * caller was looking at. The engine rejects the command when the game has moved on.
 */
export function execute(current: Position, command: Command, expectedRoundId?: Id<"rounds">): Move {
  const reply = askEngine({
    now: Date.now(),
    command,
    expectedRoundId: expectedRoundId ?? null,
    position: current,
  });
  if (!validate(response, reply)) {
    throw new Error(`Unexpected reply from the rules engine: ${JSON.stringify(reply)}`);
  }
  if ("accepted" in reply) {
    return reply.accepted;
  }
  throw new ConvexError(reply.rejected.message);
}
