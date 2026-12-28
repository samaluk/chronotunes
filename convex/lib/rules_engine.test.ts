import { ConvexError } from "convex/values";
import { expect, test } from "vite-plus/test";

import type { Id } from "../_generated/dataModel";
import recordedGames from "../test/fixtures/recorded_games.json";
import { askEngine, decide } from "../../engine/bridge/wasm";
import { drawTrack, execute as move } from "./rules_engine";
import type { Command, Position, Track } from "./rules_engine";

// oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion
const player = (index: number) => `p${index}` as Id<"players">;
// oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion
const card = (index: number) => `t${index}` as Id<"tracks">;

const execute = (current: Position, command: Command) => move(current, command).position;

const lobby = (players: number, targetTimelineSize = 1000): Position => ({
  game: null,
  players: Array.from({ length: players }, (_, index) => ({
    coins: 0,
    playerId: player(index),
    timeline: [],
  })),
  round: null,
  targetTimelineSize,
});

/** A betting round where the turn player holds `years` and placed a track from `year` in `slot`. */
function placedRound(years: number[], year: number, slot: number): Position {
  const tracks: Track[] = [
    { trackId: card(100), year: 0 },
    { trackId: card(101), year: 1 },
    { trackId: card(102), year },
  ];
  const position = execute(lobby(2), {
    startGame: { startingCoins: 3, tracks, turnOrder: [player(0), player(1)] },
  });
  const [turnPlayer] = position.players;
  if (turnPlayer) {
    turnPlayer.timeline = years.map((earned, index) => ({
      earnedAtRoundNumber: index,
      earnedBy: "placement",
      trackId: card(index),
      year: earned,
    }));
  }
  const moves: Command[] = [
    { previewPlacement: { index: slot, playerId: player(0) } },
    { submitPlacement: { playerId: player(0) } },
    { declineBet: { playerId: player(1) } },
    { resolveRound: {} },
  ];
  return moves.reduce((current, move) => execute(current, move), position);
}

test.for([
  { max: 0, min: 0, name: "an empty timeline", year: 1990, years: [] },
  { max: 0, min: 0, name: "before a single card", year: 1985, years: [1990] },
  { max: 1, min: 1, name: "after a single card", year: 1995, years: [1990] },
  { max: 1, min: 0, name: "either side of a single equal card", year: 1990, years: [1990] },
  { max: 0, min: 0, name: "before every card", year: 1980, years: [1985, 1990, 1995] },
  { max: 3, min: 3, name: "after every card", year: 2000, years: [1985, 1990, 1995] },
  { max: 1, min: 1, name: "between two cards", year: 1988, years: [1985, 1990, 1995] },
  { max: 2, min: 1, name: "a lone equal in the middle", year: 1990, years: [1985, 1990, 1995] },
  { max: 0, min: 0, name: "a lone equal at the start", year: 1990, years: [1990, 1995, 2000] },
  { max: 2, min: 2, name: "a lone equal at the end", year: 1995, years: [1985, 1990, 1995] },
  { max: 3, min: 1, name: "several equals", year: 1990, years: [1985, 1990, 1990, 1995] },
  { max: 2, min: 0, name: "several equals at the start", year: 1990, years: [1990, 1990, 1995] },
  { max: 3, min: 0, name: "only equals", year: 1990, years: [1990, 1990, 1990] },
])("accepts slots $min to $max for $name", ({ max, min, year, years }) => {
  for (let slot = 0; slot <= years.length; slot += 1) {
    const { players, round } = placedRound(years, year, slot);
    const isCorrect = slot >= min && slot <= max;
    expect(round?.resolution).toMatchObject({
      turnPlayerWasCorrect: isCorrect,
      validIndexMax: max,
      validIndexMin: min,
    });
    expect(players[0]?.timeline.map((entry) => entry.year)).toStrictEqual(
      isCorrect ? [...years.slice(0, slot), year, ...years.slice(slot)] : years,
    );
  }
});

function attempt(position: Position, command: Command): { position: Position; rejected?: unknown } {
  try {
    return { position: execute(position, command) };
  } catch (error) {
    return { position, rejected: error instanceof ConvexError ? error.data : error };
  }
}

interface RecordedGame {
  end: Position;
  moves: { command: Command; rejected?: string }[];
  players: number;
  start: Extract<Command, { startGame: unknown }>["startGame"];
  target: number;
}

/* Games played on the TypeScript rules that the engine replaced, with legal and illegal moves. The
   expected outcomes correct bet card order and record the leader when the catalog runs out. */
test("replays games recorded before the engine", () => {
  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion
  const games = recordedGames as unknown as RecordedGame[];
  for (const { end, moves, players, start, target } of games) {
    let position = execute(lobby(players, target), { startGame: start });
    for (const { command, rejected } of moves) {
      const played = attempt(position, command);
      expect(played.rejected).toBe(rejected);
      ({ position } = played);
    }
    expect(position).toStrictEqual(end);
  }
});

test("reports malformed requests and returns replies of any size", () => {
  expect(askEngine({ position: {} })).toHaveProperty("malformed");

  const years = Array.from({ length: 2000 }, (_, index) => index);
  const { players } = placedRound(years, 2000, 2000);
  expect(players[0]?.timeline).toHaveLength(2001);
});

test("deals a reproducible first round from a roster, catalog and seed", () => {
  const catalog = [1949, 1950, 1976, 1988, 2001, 2025, 2026].map((year, index) => ({
    trackId: card(index),
    year,
  }));
  const deal = (seed: number) =>
    execute(lobby(3), {
      deal: { draw: { catalog, minYear: 1950, maxYear: 2025, seed, used: [] }, startingCoins: 4 },
    });
  const first = deal(853);
  expect(deal(853)).toStrictEqual(first);
  expect(deal(854)).not.toStrictEqual(first);
  expect(first.players.map((p) => p.timeline[0]?.year)).toStrictEqual([1950, 2001, 2025]);
  expect(first.players.map((p) => p.coins)).toStrictEqual([4, 4, 4]);
  expect(first.game).toMatchObject({ turnOrder: ["p1", "p2", "p0"], turnPlayerId: "p0" });
  expect(first.round).toMatchObject({ phase: "placing", roundNumber: 1, track: { year: 1988 } });
});

test("a seeded deal and recorded commands replay through catalog exhaustion", () => {
  const catalog = [1950, 1976, 1988, 2001].map((year, index) => ({ trackId: card(index), year }));
  const draw = { catalog, minYear: 1950, maxYear: 2025, seed: 853, used: [] };
  const replay = () => {
    const first = execute(lobby(3), { deal: { draw, startingCoins: 3 } });
    const round = first.round;
    if (!round) throw new Error("Expected one round");
    const playerId = round.turnPlayerId;
    const [firstBet, secondBet] = first.players.filter((p) => p.playerId !== playerId);
    const moves: Command[] = [
      { previewPlacement: { playerId, index: 1 } },
      { submitPlacement: { playerId } },
      { previewBet: { playerId: firstBet.playerId, index: 0 } },
      { lockBet: { playerId: firstBet.playerId } },
      { declineBet: { playerId: secondBet.playerId } },
      { resolveRound: {} },
    ];
    const resolved = moves.reduce((position, command) => execute(position, command), first);
    const used = [
      round.track.trackId,
      ...resolved.players.flatMap((p) => p.timeline.map((c) => c.trackId)),
    ];
    const track = drawTrack({ ...draw, used });
    return { first, resolved, finished: execute(resolved, { nextRound: { track } }) };
  };
  const game = replay();
  expect(replay()).toStrictEqual(game);
  expect(game.resolved.round?.phase).toBe("resolved");
  expect(game.finished.game).toMatchObject({ status: "finished", currentRoundNumber: 1 });
  expect(game.finished.game?.winnerPlayerId).toBe(game.first.round?.turnPlayerId);
});

test("the engine timestamps only the transitions made by the accepted move", () => {
  const tracks = [1960, 1980, 2000].map((year, i) => ({ year, trackId: card(i) }));
  const command = { startGame: { tracks, turnOrder: [player(0), player(1)], startingCoins: 3 } };
  const initial = lobby(2);
  expect(askEngine({ position: initial, command, now: 101 })).toMatchObject({
    accepted: { writes: { lobbyStatus: "in_game", startedAt: 101, openedAt: 101, endedAt: null } },
  });
  const first = execute(initial, command);
  expect(move(initial, command).writes.players).toStrictEqual(
    first.players.map((p) => ({ ...p, timelineSize: 1 })),
  );
  const preview = execute(first, { previewPlacement: { playerId: player(0), index: 1 } });
  const submit = { submitPlacement: { playerId: player(0) } };
  expect(askEngine({ position: preview, command: submit, now: 102 })).toMatchObject({
    accepted: { writes: { submittedAt: 102, openedAt: null, previewAt: null } },
  });
  const betting = execute(preview, submit);
  const wager = { previewBet: { playerId: player(1), index: 0 } };
  expect(askEngine({ position: betting, command: wager, now: 103 })).toMatchObject({
    accepted: {
      writes: {
        insertBets: [{ playerId: player(1), proposedIndex: 0, placedAt: 103 }],
        submittedAt: null,
        players: [],
      },
    },
  });
  const proposed = execute(betting, wager);
  const lock = { lockBet: { playerId: player(1) } };
  expect(askEngine({ position: proposed, command: lock, now: 104 })).toMatchObject({
    accepted: {
      writes: {
        updateBets: [{ row: 0, lockedIn: true }],
        players: [{ playerId: player(1), coins: 2 }],
      },
    },
  });
  expect(move(proposed, lock).writes.updateBets).toStrictEqual([{ row: 0, lockedIn: true }]);
  expect(move(proposed, { cancelBet: { playerId: player(1) } }).writes.deleteBets).toStrictEqual([
    0,
  ]);
  const locked = execute(proposed, lock);
  expect(move(locked, { resolveRound: {} }).writes).toMatchObject({
    winnerChanged: false,
    updateBets: [{ row: 0, status: "lost" }],
    players: [{ playerId: player(0), timelineSize: 2 }],
  });
  expect(
    move({ ...locked, targetTimelineSize: 2 }, { resolveRound: {} }).writes.winnerChanged,
  ).toBe(true);
  const result = execute(locked, { resolveRound: {} });
  expect(
    askEngine({ position: result, command: { nextRound: { track: null } }, now: 105 }),
  ).toMatchObject({
    accepted: {
      writes: { lobbyStatus: "finished", endedAt: 105, exhausted: true, resolvedAt: null },
    },
  });
});

test("legacy numeric storage uses the room default, whole coins and unplayable invalid slots", () => {
  const input = { target: 0, starting: 2.8, coins: [-0.2, 1.8, NaN], slots: [0, 1.5, Infinity] };
  expect(decide({ stored: { input } })).toStrictEqual({
    target: 10,
    starting: 2,
    coins: [-1, 1, 0],
    slots: [0, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  });
  expect(decide({ stored: { input: { ...input, target: 6.2 } } })).toMatchObject({ target: 7 });
});

test("a rejection includes both the reason and the command-specific wording", () => {
  const position = lobby(2);
  expect(askEngine({ position, command: { resolveRound: {} } })).toStrictEqual({
    rejected: { reason: "gameNotActive", message: "Game is not active" },
  });
  expect(
    askEngine({ position, command: { lockBet: { playerId: player(0) } }, expectedRoundId: "old" }),
  ).toStrictEqual({
    rejected: { reason: "staleRound", message: "This round is already over" },
  });
  const tracks = [1960, 1980, 2000].map((year, i) => ({ year, trackId: card(i) }));
  const first = execute(position, {
    startGame: { tracks, turnOrder: [player(0), player(1)], startingCoins: 3 },
  });
  expect(
    askEngine({ position: first, command: { lockBet: { playerId: player(1) } } }),
  ).toStrictEqual({
    rejected: { reason: "wrongPhase", message: "Can only lock in bets during betting phase" },
  });
  expect(
    askEngine({ position: first, command: { cancelBet: { playerId: player(1) } } }),
  ).toStrictEqual({
    rejected: { reason: "wrongPhase", message: "Can only cancel bets during betting phase" },
  });
});

test("the draw excludes previous rounds, all timelines and a departed player's deal", () => {
  const catalog = [1960, 1970, 1980, 1990, 2000, 2010].map((year, i) => ({
    year,
    trackId: card(i),
  }));
  const history = {
    rounds: [{ trackId: card(1), departedDeal: [card(0)] }, { trackId: card(3) }],
    timelines: [[{ trackId: card(2) }, { trackId: card(1) }], [{ trackId: card(4) }]],
  };
  const draw = { catalog, minYear: 1950, maxYear: 2020, seed: 878 };
  expect(decide({ draw: { draw: { ...draw, history } } })).toStrictEqual(catalog[5]);
  expect(decide({ draw: { draw: { ...draw, history, maxYear: 2000 } } })).toBeNull();
  for (const seed of [1, 2, 853, 878]) {
    const extended = [
      ...catalog,
      { year: 2012, trackId: card(6) },
      { year: 2018, trackId: card(7) },
    ];
    const options = { ...draw, seed, catalog: extended };
    expect(decide({ draw: { draw: { ...options, history } } })).toStrictEqual(
      drawTrack({ ...options, used: [0, 1, 2, 3, 4].map(card) }),
    );
  }
});
