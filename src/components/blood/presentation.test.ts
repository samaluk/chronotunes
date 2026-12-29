import { expect, test } from "vite-plus/test";
import { decide } from "../../../engine/bridge/wasm";

const scope = {
  lobby: "tide",
  game: "a",
  round: "one",
  viewer: "ivy",
  turn: "reed",
  phase: "resolved",
};
function journey(task: string) {
  let state: unknown = null;
  return (input: object, action?: object) => {
    const result = decide({ [task]: { input, state, action } });
    if (!result || typeof result !== "object" || !("state" in result))
      throw new Error("No presentation state");
    state = result.state;
    return result;
  };
}
test("dismiss, advance and deliver an expired reveal before and during the next result", () => {
  const step = journey("resultDialog");
  expect(step(scope)).toMatchObject({ open: true, shown: false, token: 1, delay: 300 });
  expect(step(scope, { event: "close", token: 1 })).toMatchObject({
    open: false,
    shown: false,
    token: 1,
    delay: 300,
  });
  expect(step(scope, { event: "elapsed", token: 1 })).toMatchObject({
    open: false,
    shown: true,
    delay: null,
  });
  const next = { ...scope, round: "two" };
  expect(step({ ...next, phase: "placing" }, { event: "elapsed", token: 1 })).toMatchObject({
    open: false,
    shown: false,
    delay: null,
  });
  expect(step(next, { event: "elapsed", token: 1 })).toMatchObject({
    open: true,
    shown: false,
    delay: 300,
    token: 3,
  });
  expect(step(next, { event: "close", token: 1 })).toMatchObject({ open: true, shown: false });
  expect(step(next, { event: "elapsed", token: 3 })).toMatchObject({
    open: true,
    shown: true,
    delay: null,
  });
  expect(step({ ...scope, game: "b" }, { event: "elapsed", token: 1 })).toMatchObject({
    open: true,
    shown: false,
    delay: 300,
  });
});

test("a removed seat or context change consumes a timeline selection permanently", () => {
  const input = { scope, seats: ["ivy", "reed"] };
  for (const other of [
    { ...input, seats: ["ivy"] },
    ...[
      { game: "b" },
      { round: "two" },
      { viewer: "new" },
      { phase: "placing" },
      { turn: "ivy" },
      { status: "finished" },
    ].map((change) => ({ ...input, scope: { ...scope, ...change } })),
  ]) {
    const step = journey("selection");
    expect(step(input, { token: 1, player: "reed" })).toMatchObject({ selected: "reed", token: 2 });
    expect(step(other)).toMatchObject({ selected: null });
    expect(step(input, { token: 1, player: "reed" })).toMatchObject({ selected: null });
  }
  const step = journey("selection");
  step(input, { token: 1, player: "ivy" });
  step(input, { token: 2, player: "reed" });
  expect(step(input, { token: 2 })).toMatchObject({ selected: "reed" });
  expect(step(input, { token: 3 })).toMatchObject({ selected: null });
});
test("the turn seat wins over an archive even if its timeline is empty", () => {
  const plan = (seats: string[], archive: boolean) =>
    decide({ turnTimeline: { turn: "reed", seats, archive } });
  expect(plan(["ivy", "reed"], true)).toBe(1);
  expect(plan(["ivy"], true)).toBe(1);
  expect(plan(["ivy"], false)).toBeNull();
});

test("only the turn clock is highlighted and its warning lasts through the final fraction", () => {
  const clock = (now: number, mine: boolean) =>
    JSON.stringify(
      decide({
        clock: { input: { now, submittedAt: 1000, startedAt: 0, total: 15, mine, cls: "" } },
      }),
    );
  expect(clock(5999, false)).not.toContain("bg-warning/10");
  expect(clock(5999, true)).toContain("bg-warning/10");
  expect(clock(5999, true)).not.toContain("AlertTriangle");
  expect(clock(6000, true)).toContain("AlertTriangle");
  expect(clock(15999, true)).toContain("AlertTriangle");
  expect(clock(16000, true)).not.toContain("AlertTriangle");
  expect(clock(16000, true)).toContain("timer.timeUp");
});
test("a missing name uses the locale for both the timeline and preview", () => {
  const tree = JSON.stringify(
    decide({
      placing: {
        input: {
          spectator: true,
          loaded: true,
          submitting: false,
          preview: 0,
          timeline: [],
          known: [],
        },
      },
    }),
  );
  expect(tree.split('"@name":"common.player"')).toHaveLength(3);
});
test("loading players are built from keyed generic skeletons", () => {
  const bar = JSON.stringify(decide({ roster: { input: { clickable: true } } }));
  expect(bar.split('"tag":"Skeleton"')).toHaveLength(13);
  expect(bar).toContain('"key":"player-bar-3"');
});

test("a rematch cannot present a previous game's round while subscriptions catch up", () => {
  const old = { ...scope, roundGame: scope.game };
  const pending = { ...old, game: "b" };
  const input = {
    game: "b",
    roundGame: "a",
    pending: false,
    lobby: true,
    status: "active",
    phase: "resolved",
    selected: true,
  };
  expect(decide({ screen: { input } })).toStrictEqual(
    decide({ screen: { input: { ...input, pending: true } } }),
  );
  const step = journey("resultDialog");
  step(old, { event: "close", token: 1 });
  expect(step(pending, { event: "elapsed", token: 1 })).toMatchObject({
    open: false,
    shown: false,
    delay: null,
  });
  expect(step({ ...pending, roundGame: "b", round: "new" })).toMatchObject({
    open: true,
    shown: false,
    delay: 300,
  });
  expect(
    journey("selection")({ scope: pending, seats: ["reed"] }, { player: "reed", token: 1 }),
  ).toMatchObject({ selected: null });
});

test("the first round waits for playback data and only mounts the seat's controls", () => {
  const input = {
    pending: false,
    lobby: true,
    status: "started",
    selected: false,
    seated: true,
    member: true,
  };
  const ports = (phase: string, ready: boolean, mine: boolean) =>
    JSON.stringify(decide({ screen: { input: { ...input, phase, ready, mine } } }));
  expect(ports("placing", false, false)).toContain("placing.playerPlacing");
  expect(ports("betting", false, false)).toContain("betting.placeYourBet");
  expect(ports("placing", true, false)).not.toContain('"place"');
  expect(ports("placing", true, true)).toContain('"place"');
  expect(ports("betting", true, false)).toContain('"bets"');
});
