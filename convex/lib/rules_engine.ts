import { validate } from "convex-helpers/validators";
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";

import type { Id } from "../_generated/dataModel";
import schema, { roundOutcome } from "../schema";
import { ENGINE_WASM_BASE64 } from "./engine_wasm";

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

const REJECTIONS = {
  alreadyPlaced: "Placement has already been submitted",
  betLocked: "Bet has already been locked in",
  betMissing: "No bet found",
  betsMissing: "Not all players have placed bets or declined",
  gameAlreadyStarted: "Game has already started",
  gameNotActive: "Game is not active",
  indexNegative: "Proposed index cannot be negative",
  indexOutOfRange: "Proposed index is out of range",
  invalidDeal: "Tracks or turn order do not match the players",
  isTurnPlayer: "Turn player cannot place bets",
  notEnoughCoins: "Not enough coins to place a bet",
  notEnoughPlayers: "At least 2 players are required to start a game",
  notEnoughTracks: "Not enough tracks for every player and the first round",
  notTurnPlayer: "Only the turn player can submit placement",
  playerMissing: "Player not found in this lobby",
  previewMissing: "Please preview your placement first",
  roundMissing: "No current round in this game",
  slotIsPlacement: "Cannot bet on the turn player's placement",
  slotTaken: "That placement slot is already taken",
  stalePreview: "Your selection has changed",
  staleRound: "This round is already over",
  trackMissing: "Track not found",
  turnPlayerMissing: "Turn player not found",
  wrongPhase: "This move is not allowed in the current phase",
} as const;

type Rejection = keyof typeof REJECTIONS;

const response = v.union(
  v.object({ accepted: v.object({ position }) }),
  v.object({ rejected: v.object({ reason: v.string() }) }),
);

export type Position = Infer<typeof position>;
export type Track = Infer<typeof track>;

export interface PlayerCommand {
  playerId: Id<"players"> | null;
}

export type Confirmation = PlayerCommand & { expected?: { index: number | null } };

export type Command =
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

type CommandName = Command extends infer C ? (C extends C ? keyof C : never) : never;

/** Wording for one command where the general message would be unclear. */
const COMMAND_REJECTIONS: Partial<Record<CommandName, Partial<Record<Rejection, string>>>> = {
  cancelBet: {
    betLocked: "Cannot cancel a locked bet",
    betMissing: "No bet to cancel",
    wrongPhase: "Can only cancel bets during betting phase",
  },
  declineBet: {
    isTurnPlayer: "Turn player cannot decline to bet",
    wrongPhase: "Can only decline bet during betting phase",
  },
  lockBet: {
    betLocked: "Bet is already locked in",
    betMissing: "No bet to lock in",
    notEnoughCoins: "Not enough coins to lock in bet",
    wrongPhase: "Can only lock in bets during betting phase",
  },
  nextRound: { wrongPhase: "Can only start next round when round is resolved" },
  previewBet: {
    betLocked: "Cannot change a locked bet",
    wrongPhase: "Can only place bets after placement is locked in",
  },
  previewPlacement: {
    notTurnPlayer: "Only the turn player can preview placement",
    wrongPhase: "Can only preview placement during placing phase",
  },
  resolveRound: { roundMissing: "Cannot resolve round", wrongPhase: "Cannot resolve round" },
  submitPlacement: { wrongPhase: "Can only submit placement during placing phase" },
};

const isRejection = (reason: string): reason is Rejection => reason in REJECTIONS;

function rejectionMessage(command: Command, reason: Rejection): string {
  for (const [name, messages] of Object.entries(COMMAND_REJECTIONS)) {
    if (name in command) {
      return messages[reason] ?? REJECTIONS[reason];
    }
  }
  return REJECTIONS[reason];
}

interface EngineInstance {
  allocate: (bytes: number) => number;
  memory: WebAssembly.Memory;
  release: (pointer: number, bytes: number) => void;
  respond: (request: number, requestBytes: number, reply: number, capacity: number) => number;
}

const FIRST_REPLY_BYTES = 32 * 1024;
const ALIGNMENT = 16;

let compiled: WebAssembly.Module | undefined;
let idle: EngineInstance | undefined;

function instantiate(): EngineInstance {
  compiled ??= new WebAssembly.Module(
    Uint8Array.from(atob(ENGINE_WASM_BASE64), (character) => character.charCodeAt(0)),
  );
  const { exports } = new WebAssembly.Instance(compiled);
  const { memory } = exports;
  if (!(memory instanceof WebAssembly.Memory)) {
    throw new TypeError("The rules engine does not export its memory");
  }
  const call = (name: string, ...args: number[]): number => {
    const exported = exports[name];
    if (typeof exported !== "function") {
      throw new TypeError(`The rules engine does not export ${name}`);
    }
    return Number(Reflect.apply(exported, undefined, args));
  };
  call("__wasm_call_ctors");
  return {
    allocate: (bytes) => {
      const pointer = call("blood_alloc", bytes, ALIGNMENT) >>> 0;
      if (pointer === 0) {
        throw new Error(`The rules engine could not allocate ${bytes} bytes`);
      }
      return pointer;
    },
    memory,
    release: (pointer, bytes) => {
      call("blood_free", pointer, bytes);
    },
    respond: (...args) => call("chronotunes_engine", ...args),
  };
}

function exchange(engine: EngineInstance, request: Uint8Array): Uint8Array {
  const input = engine.allocate(request.length);
  new Uint8Array(engine.memory.buffer).set(request, input);
  let capacity = FIRST_REPLY_BYTES;
  for (;;) {
    const output = engine.allocate(capacity);
    const length = engine.respond(input, request.length, output, capacity);
    if (length <= capacity) {
      const reply = new Uint8Array(engine.memory.buffer).slice(output, output + length);
      engine.release(output, capacity);
      engine.release(input, request.length);
      return reply;
    }
    engine.release(output, capacity);
    capacity = length;
  }
}

/** Sends one JSON request. An instance that traps is dropped, so the next call starts clean. */
export function askEngine(request: unknown): unknown {
  const engine = idle ?? instantiate();
  idle = undefined;
  const bytes = exchange(engine, new TextEncoder().encode(JSON.stringify(request)));
  const reply: unknown = JSON.parse(new TextDecoder().decode(bytes));
  idle = engine;
  return reply;
}

/**
 * Applies a command, or throws the rejection as a `ConvexError`. `expectedRoundId` is the round the
 * caller was looking at. The engine rejects the command when the game has moved on.
 */
export function execute(
  current: Position,
  command: Command,
  expectedRoundId?: Id<"rounds">,
): Position {
  const reply = askEngine({ command, expectedRoundId: expectedRoundId ?? null, position: current });
  if (!validate(response, reply)) {
    throw new Error(`Unexpected reply from the rules engine: ${JSON.stringify(reply)}`);
  }
  if ("accepted" in reply) {
    return reply.accepted.position;
  }
  const { reason } = reply.rejected;
  throw new ConvexError(isRejection(reason) ? rejectionMessage(command, reason) : reason);
}
