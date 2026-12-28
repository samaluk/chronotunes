import { expect, test } from "vite-plus/test";
import { decide } from "../engine/bridge/wasm";
import { storedNumbers } from "../engine/bridge/slots";

const card = { trackId: "sky", year: 1980, earnedAtRoundNumber: 0, earnedBy: "initial" };
const timeline = [card];
const slots = [0, 1, -1, 0.5, 2, 2 ** 53, 1e25];
test("bet selection uses the stored balance and slot even in legacy games", () => {
  for (const coins of [
    0,
    0.99,
    1,
    1.2,
    3.14,
    Number.MAX_SAFE_INTEGER,
    2 ** 53,
    1e25,
    -2,
    NaN,
    Infinity,
  ]) {
    const me = { _id: "river", displayName: "River", isHost: false, coins };
    for (const proposedIndex of slots) {
      const saved = storedNumbers({ coins: [coins], slots: [proposedIndex] });
      const input = {
        round: "one",
        timeline,
        known: [],
        turn: "sky",
        me,
        players: [me],
        loaded: true,
        busy: "",
        notice: false,
        placement: 1,
        bets: [
          {
            playerId: me._id,
            playerDisplayName: me.displayName,
            proposedIndex,
            lockedIn: false,
            declinedToBet: false,
          },
        ],
      };
      expect(decide({ betting: { input } })).toMatchObject({
        server: saved.slots[0],
        selected: saved.coins[0] >= 1 && proposedIndex === 0 ? 0 : null,
      });
    }
  }
});

test("invalid placements are neither missing nor eligible for confirmation", () => {
  for (const preview of slots) {
    const input = {
      preview,
      timeline,
      known: [],
      name: "River",
      spectator: false,
      loaded: true,
      submitting: false,
    };
    expect(decide({ placing: { input } })).toMatchObject({
      initialize: null,
      selected: preview === 0 || preview === 1 ? preview : null,
    });
  }
});

test("a promoted host only inherits the turn if the former host was placing", () => {
  for (const count of [4, 5, 6]) {
    const ids = Array.from({ length: count }, (_, i) => String(i));
    const order = [ids[1], ids[0], ...ids.slice(2).reverse()];
    const run = (turn: string, guestOnline: boolean, seed: number) => {
      const seats = ids.map((id, i) => ({
        id,
        host: i === 0,
        online: i >= 2 || (i === 1 && guestOnline),
      }));
      const input = {
        turn,
        order,
        seats,
        seed,
        room: "a",
        host: "0",
        phase: "placing",
        now: 50000,
        deadline: 40000,
        status: "in_game",
        transfer: true,
        candidates: seats.map(({ id, online }) => ({
          id,
          entries: [{ roomId: "a", online, lastDisconnected: online ? 0 : 1000 }],
        })),
      };
      return decide({ presence: { input } });
    };
    const successors = new Set();
    for (let seed = 1; seed <= 18; seed++) {
      const guest = run("1", false, seed);
      if (!guest || typeof guest !== "object" || !("successor" in guest))
        throw new Error("Missing promotion");
      successors.add(guest.successor);
      expect(guest).toMatchObject({ turn: order[2] });
      expect(run("0", false, seed)).toMatchObject({ turn: guest.successor });
      expect(run("1", true, seed)).toMatchObject({ turn: null });
    }
    expect(successors.size).toBeGreaterThan(1);
  }
});

const scope = {
  lobby: "lab",
  round: "first",
  game: "game",
  phase: "placing",
  viewer: "sky",
  turn: "sky",
  host: true,
};
const placer = {
  name: "Sky",
  timeline,
  known: [],
  loaded: true,
  spectator: false,
  submitting: false,
  preview: 0,
};

function controls(input: object) {
  let state: unknown = null;
  return (action: object, snapshot: object = input) => {
    const result = decide({ roundAction: { input: snapshot, state, action } });
    if (!result || typeof result !== "object" || !("state" in result))
      throw new Error("Missing action state");
    state = result.state;
    return result;
  };
}

test("rapid selection and confirmation wait for the intended slot and can retry a rejection", () => {
  const step = controls({ scope, placing: placer });
  expect(step({ event: "preview", index: 1 })).toMatchObject({
    command: "place",
    index: 1,
    token: 1,
  });
  expect(step({ event: "preview", index: 1 })).toMatchObject({ command: "" });
  expect(step({ event: "submit" })).toMatchObject({ command: "" });
  expect(step({ token: 1, ok: true })).toMatchObject({ command: "submit", index: 1, token: 2 });
  expect(step({ event: "submit" })).toMatchObject({ command: "" });
  expect(step({ token: 2, ok: false })).toMatchObject({ error: "placing.failedSubmit" });
  expect(step({ event: "submit" })).toMatchObject({ command: "submit", index: 1 });
});

test("an old placement failure cannot undo a newer intent or confirm a rejected slot", () => {
  const step = controls({ scope, placing: placer });
  step({ event: "preview", index: 1 });
  expect(step({ event: "preview", index: 0 })).toMatchObject({
    command: "place",
    index: 0,
    token: 2,
  });
  expect(step({ token: 1, ok: false })).toMatchObject({ error: "", index: null });
  expect(step({ event: "submit" })).toMatchObject({ command: "" });
  expect(step({ token: 2, ok: false })).toMatchObject({ command: "" });
});

for (const [phase, event] of [
  ["resolved", "advance"],
  ["finished", "rematch"],
  ["placing", "resume"],
  ["betting", "recover"],
]) {
  test(`${event} belongs to one host and game decision`, () => {
    const input = { scope: { ...scope, phase, turn: "guest", seated: event !== "recover" } };
    const step = controls(input);
    expect(step({ event })).toMatchObject({ command: event, token: 1 });
    expect(step({ event })).toMatchObject({ command: "" });
    const rejected = step({ token: 1, ok: false });
    expect("error" in rejected && rejected.error).toMatch(/failed/i);
    expect(step({ event })).toMatchObject({ command: event, token: 2 });
    expect(step({ token: 2, ok: false }, { scope: { ...input.scope, host: false } })).toMatchObject(
      { error: "", busy: false },
    );
    expect(step({ event })).toMatchObject({ command: event, token: 3 });
    expect(
      step({ token: 3, ok: false }, { scope: { ...input.scope, game: "other" } }),
    ).toMatchObject({ error: "", busy: false });
  });
}

test("a reservation beats the pending preview and owns a single expiring notice", () => {
  const me = { _id: "river", displayName: "River", isHost: false, coins: 1 };
  const rival = {
    playerId: "fern",
    playerDisplayName: "Fern",
    proposedIndex: 0,
    lockedIn: true,
    declinedToBet: false,
  };
  const panel = (locked: boolean) => ({
    scope: { ...scope, phase: "betting", viewer: me._id, host: false },
    betting: {
      round: scope.round,
      me,
      turn: scope.turn,
      players: [me],
      placement: 1,
      bets: locked ? [rival] : [],
      timeline,
      known: [],
      busy: "",
      loaded: true,
      notice: false,
    },
  });
  const step = controls(panel(true));
  expect(step({ event: "preview", index: 0 }, panel(false))).toMatchObject({ token: 1 });
  expect(step({ event: "lock" }, panel(false))).toMatchObject({ command: "" });
  expect(step({})).toMatchObject({ notice: 2, noticeMs: 2500, busy: false });
  expect(step({ token: 1, ok: false })).toMatchObject({ notice: 2, command: "", error: "" });
  expect(step({ expired: 1 })).toMatchObject({ notice: 2 });
  expect(step({ expired: 2 })).toMatchObject({ notice: 0 });
  expect(step({ event: "preview", index: 0 })).toMatchObject({ command: "", notice: 0 });
  expect(step({ event: "preview", index: 0 }, panel(false))).toMatchObject({ command: "preview" });
});

test("finishing a game retires a pending connection check even with the same round", () => {
  const active = { ...scope, turn: "guest", seated: true, status: "active" };
  const step = controls({ scope: active });
  expect(step({ event: "resume" })).toMatchObject({ command: "resume", token: 1 });
  const finished = { scope: { ...active, status: "finished" } };
  expect(step({ token: 1, ok: true, changed: false }, finished)).toMatchObject({ info: "" });
  expect(step({ event: "resume" }, finished)).toMatchObject({ command: "" });
});

test("longer timelines retain the newest preview through intermediate publications", () => {
  const placing = { ...placer, timeline: [card, { ...card, year: 1999, trackId: "lake" }] };
  const step = controls({ scope, placing });
  expect(step({ event: "preview", index: 1 })).toMatchObject({
    ui: { keys: { ArrowDown: "preview:2" } },
  });
  expect(step({ event: "preview", index: 2 })).toMatchObject({
    ui: { keys: { ArrowUp: "preview:1" } },
  });
  expect(step({ event: "submit" })).toMatchObject({ command: "" });
  const middle = { scope, placing: { ...placing, preview: 1 } };
  expect(step({ token: 1, ok: true }, middle)).toMatchObject({ ui: { selected: 2 }, command: "" });
  expect(step({ token: 2, ok: true }, middle)).toMatchObject({ command: "submit", index: 2 });
  expect(
    step({ token: 3, ok: false }, { scope: { ...scope, round: "next" }, placing }),
  ).toMatchObject({ error: "", busy: false });
});

test("a lost pending bet leaves the saved selection usable without confirming it", () => {
  const me = { _id: "river", displayName: "River", isHost: false, coins: 1 };
  const panel = (locked: boolean) => ({
    scope: { ...scope, phase: "betting", viewer: me._id, host: false },
    betting: {
      round: scope.round,
      me,
      turn: scope.turn,
      players: [me],
      placement: 0,
      bets: ["River", "Fern"].map((name, i) => ({
        playerId: name.toLowerCase(),
        playerDisplayName: name,
        proposedIndex: i + 1,
        lockedIn: locked && i === 1,
        declinedToBet: false,
      })),
      timeline: [card, { ...card, year: 1999, trackId: "lake" }],
      known: [],
      busy: "",
      loaded: true,
      notice: false,
      live: false,
    },
  });
  const step = controls(panel(true));
  expect(step({ event: "preview", index: 2 }, panel(false))).toMatchObject({ token: 1 });
  expect(step({ event: "lock" }, panel(false))).toMatchObject({ command: "" });
  for (const signal of [{}, {}, { token: 1, ok: false }, {}]) {
    expect(step(signal)).toMatchObject({
      notice: 2,
      ui: { selected: 1 },
      busy: false,
      command: "",
      error: "",
    });
  }
  expect(step({ event: "lock" })).toMatchObject({ notice: 0, command: "lock", index: 1 });
});

test("changing hosts cannot restore a stale slot for a player still placing", () => {
  const step = controls({ scope, placing: placer });
  expect(step({ event: "preview", index: 1 })).toMatchObject({ command: "place", token: 1 });
  const promoted = { scope: { ...scope, host: false }, placing: placer };
  expect(step({}, promoted)).toMatchObject({ ui: { selected: 1 }, busy: true });
  expect(step({ event: "submit" }, promoted)).toMatchObject({ command: "" });
  expect(step({ token: 1, ok: true }, promoted)).toMatchObject({ command: "submit", index: 1 });
});

function previewPanel(event: string, index = 0, longer = false) {
  const cards = [card, { ...card, year: 1999, trackId: "lake" }];
  if (longer) cards.push({ ...card, year: 2010, trackId: "harbor" });
  if (event === "submit") return { scope, placing: { ...placer, preview: index, timeline: cards } };
  const me = { _id: "river", displayName: "River", isHost: false, coins: 1 };
  const bet = {
    playerId: me._id,
    playerDisplayName: me.displayName,
    proposedIndex: index,
    lockedIn: false,
    declinedToBet: false,
  };
  return {
    scope: { ...scope, phase: "betting", viewer: me._id, host: false },
    betting: {
      round: scope.round,
      me,
      turn: scope.turn,
      players: [me],
      placement: 0,
      bets: index ? [bet] : [],
      timeline: cards,
      known: [],
      busy: "",
      loaded: true,
      notice: false,
    },
  };
}

for (const event of ["submit", "lock", "cancel", "decline"]) {
  for (const mode of ["ordered", "grouped", "coalesced"]) {
    for (const sequence of [
      [1, 2, 1],
      [2, 1, 2],
      [1, 2, 1, 2],
      [2, 1, 2, 1],
      [1, 2, 1, 2, 1],
      [2, 1, 2, 1, 2],
    ]) {
      test(`${event} confirms ${sequence.join(" → ")} once with ${mode} previews`, () => {
        const { length } = sequence;
        const index = sequence[length - 1];
        const step = controls(previewPanel(event));
        for (const [i, pick] of sequence.entries()) {
          expect(step({ event: "preview", index: pick })).toMatchObject({
            token: i + 1,
            index: pick,
          });
        }
        expect(step({ event })).toMatchObject({ command: "" });
        for (const [i, pick] of sequence.entries()) {
          if (mode === "coalesced" && i < length - 1) continue;
          const snapshot = previewPanel(event, pick);
          const signals: object[] = [{}];
          if (mode === "ordered" && i < length - 1) signals.push({ token: i + 1, ok: true });
          for (const signal of signals)
            expect(step(signal, snapshot)).toMatchObject({
              command: "",
              busy: true,
              ui: { selected: index },
            });
        }
        const last = previewPanel(event, index);
        for (let token = 1; token < length; token++)
          expect(step({ token, ok: true }, last)).toMatchObject({ command: "", busy: true });
        expect(step({ token: length, ok: true }, last)).toMatchObject({ command: event, index });
        expect(step({ token: length, ok: true }, last)).toMatchObject({ command: "" });
      });
    }
  }
}

test("a prior publication cannot authorize a rejected return to that slot", () => {
  const step = controls(previewPanel("submit"));
  for (const index of [1, 2, 1]) step({ event: "preview", index });
  step({ event: "submit" });
  const first = previewPanel("submit", 1);
  step({}, first);
  expect(step({ token: 3, ok: false }, first)).toMatchObject({
    command: "",
    error: "placing.failedPreview",
    busy: false,
  });
});

test("a rejected intermediate preview cannot hide a later change from another tab", () => {
  const step = controls(previewPanel("lock"));
  for (const index of [1, 2, 1]) step({ event: "preview", index });
  step({ event: "lock" });
  expect(step({ token: 2, ok: false })).toMatchObject({ error: "", busy: true });
  const other = previewPanel("lock", 2);
  expect(step({}, other)).toMatchObject({ busy: false, ui: { selected: 2 } });
  expect(step({ token: 3, ok: true }, other)).toMatchObject({ command: "" });
});

for (const event of ["submit", "lock", "cancel", "decline"]) {
  const start = event === "submit" ? 0 : 1;
  test(`${event} retries the saved slot when a stale rejection is the only sign of a second edit`, () => {
    const step = controls(previewPanel(event, start));
    step({ event: "preview", index: start + 1 });
    step({ event });
    expect(step({ token: 1, ok: true })).toMatchObject({
      command: event,
      index: start + 1,
      token: 2,
    });
    const stale = { ok: false, reason: "Your selection has changed" };
    expect(step({ ...stale, token: 1 })).toMatchObject({ busy: true, ui: { selected: start + 1 } });
    expect(step({ ...stale, token: 2 })).toMatchObject({ busy: false, ui: { selected: start } });
    for (const token of [3, 4, 5]) {
      expect(step({ event })).toMatchObject({ command: event, index: start, token });
      step({ token, ok: false });
    }
  });
  test(`${event} stays in flight when another tab supersedes an unpublished pick`, () => {
    const step = controls(previewPanel(event, start, true));
    const newer = previewPanel(event, start + 2, true);
    expect(step({ event: "preview", index: start + 1 })).toMatchObject({ token: 1 });
    expect(step({ event })).toMatchObject({ command: "" });
    expect(step({ token: 1, ok: true })).toMatchObject({
      command: event,
      index: start + 1,
      token: 2,
    });
    expect(step({}, newer)).toMatchObject({ busy: true });
    expect(step({ event }, newer)).toMatchObject({ command: "" });
    const failure = step({ token: 2, ok: false }, newer);
    expect("error" in failure && failure.error).toMatch(/failed/i);
    expect(failure).toMatchObject({ busy: false, ui: { selected: start + 2 } });
    expect(step({ event }, newer)).toMatchObject({ command: event, index: start + 2 });
  });
  for (const final of [start, start + 1]) {
    const other = final === start ? start + 1 : start;
    test(`${event} stays in flight through delayed publications of a repeated pick at ${final}`, () => {
      const initial = previewPanel(event, other);
      const last = previewPanel(event, final);
      const step = controls(initial);
      for (const index of [final, other, final]) step({ event: "preview", index });
      expect(step({ event })).toMatchObject({ command: "" });
      for (const token of [1, 2]) step({ token, ok: true });
      expect(step({ token: 3, ok: true })).toMatchObject({
        command: event,
        index: final,
        token: 4,
      });
      for (const snapshot of [last, initial, last, initial]) {
        expect(step({}, snapshot)).toMatchObject({ busy: true });
        expect(step({ event }, snapshot)).toMatchObject({ command: "" });
      }
      expect(step({ token: 4, ok: false }, initial)).toMatchObject({
        busy: false,
        ui: { selected: other },
      });
      expect(step({ event }, initial)).toMatchObject({ command: event, index: other });
    });
    for (const timing of ["callbacks first", "published first", "ordered"]) {
      test(`${event} follows a second tab to ${other} after repeated visits to ${final} (${timing})`, () => {
        const initial = previewPanel(event, other);
        const last = previewPanel(event, final);
        const step = controls(initial);
        for (const index of [final, other, final]) step({ event: "preview", index });
        if (timing === "ordered") {
          step({}, last);
          step({}, initial);
        }
        const snapshot = timing === "callbacks first" ? initial : last;
        for (const token of [1, 2, 3, 3]) step({ token, ok: true }, snapshot);
        expect(step({}, last)).toMatchObject({ busy: false, ui: { selected: final } });
        expect(step({}, initial)).toMatchObject({ busy: false, ui: { selected: other } });
        expect(step({ event }, initial)).toMatchObject({ command: event, index: other, token: 4 });
        expect(step({ token: 4, ok: false }, initial)).toMatchObject({ busy: false });
        expect(step({ event }, initial)).toMatchObject({ command: event, index: other });
      });
    }
  }
}

for (const [event, reason] of [
  ["lock", "No bet to lock in"],
  ["cancel", "No bet to cancel"],
]) {
  test(`${event} drops an unpublished bet another tab cancelled`, () => {
    const step = controls(previewPanel(event));
    step({ event: "preview", index: 1 });
    step({ token: 1, ok: true });
    expect(step({ event })).toMatchObject({ command: event, token: 2, index: 1 });
    expect(step({ token: 2, ok: false, reason })).toMatchObject({
      busy: false,
      ui: { selected: null },
    });
    expect(step({ event })).toMatchObject({ command: "" });
    expect(step({ event: "preview", index: 1 })).toMatchObject({ command: "preview", index: 1 });
  });
}

test("a pending decline survives removal of the preview until the request settles", () => {
  const step = controls(previewPanel("decline", 1));
  const empty = previewPanel("decline");
  expect(step({ event: "decline" })).toMatchObject({ token: 1, index: 1 });
  expect(step({}, empty)).toMatchObject({ busy: true, ui: { selected: null } });
  expect(step({ event: "decline" }, empty)).toMatchObject({ command: "" });
  expect(step({ token: 1, ok: false, reason: "Your selection has changed" }, empty)).toMatchObject({
    busy: false,
    error: "betting.failedToDecline",
  });
  expect(step({ event: "decline" }, empty)).toMatchObject({ command: "decline", index: null });
});

test("a pending decline ends on a consumed decision or lost seat", () => {
  const active = previewPanel("decline", 1);
  if (!active.betting) throw new Error("Missing bet");
  const betting = active.betting;
  for (const next of [
    { ...active, betting: { ...betting, me: null } },
    { ...active, betting: { ...betting, bets: [{ ...betting.bets[0], declinedToBet: true }] } },
    { ...active, betting: { ...betting, bets: [{ ...betting.bets[0], lockedIn: true }] } },
    { scope: { ...active.scope, phase: "resolved" } },
    { scope: { ...active.scope, viewer: "new" } },
  ]) {
    const step = controls(active);
    step({ event: "decline" });
    expect(step({}, next)).toMatchObject({ busy: false });
    expect(step({ token: 1, ok: false }, next)).toMatchObject({ busy: false, error: "" });
  }
});

function wagerRole(host: boolean, slot = 1) {
  const saved = previewPanel("lock", slot);
  if (!saved.betting) throw new Error("Missing bet");
  const me = { ...saved.betting.me, isHost: host };
  return { scope: { ...saved.scope, host }, betting: { ...saved.betting, me, players: [me] } };
}
for (const host of [false, true]) {
  for (const event of ["lock", "cancel", "decline"]) {
    test(`host=${host} keeps a personal ${event} before and after preview acknowledgement`, () => {
      const old = wagerRole(!host);
      const next = wagerRole(host);
      const active = controls(old);
      expect(active({ event })).toMatchObject({ command: event, token: 1, index: 1 });
      expect(active({ event }, next)).toMatchObject({ command: "", busy: true });
      expect(active({ token: 1, ok: false }, next)).toMatchObject({ busy: false });
      expect(active({ event }, next)).toMatchObject({ command: event, token: 2 });
      const queued = controls(wagerRole(!host, 0));
      queued({ event: "preview", index: 1 });
      queued({ event });
      expect(queued({ token: 1, ok: true }, wagerRole(host, 0))).toMatchObject({
        command: event,
        index: 1,
        token: 2,
      });
      expect(queued({ event }, old)).toMatchObject({ command: "", busy: true });
      expect(
        queued({ token: 2, ok: false }, { ...old, scope: { ...old.scope, viewer: "different" } }),
      ).toMatchObject({ busy: false, error: "" });
    });
  }
}
for (const event of ["resolve", "resume"]) {
  test(`losing host authority retires a betting ${event}`, () => {
    const initial = wagerRole(true);
    const { betting } = initial;
    const players =
      event === "resolve"
        ? betting.players
        : [...betting.players, { ...betting.me, _id: "guest", isHost: false }];
    const step = controls({
      ...initial,
      betting: { ...betting, players, bets: [{ ...betting.bets[0], lockedIn: true }] },
    });
    expect(step({ event })).toMatchObject({ command: event, token: 1 });
    expect(step({ token: 1, ok: false }, wagerRole(false))).toMatchObject({
      busy: false,
      error: "",
    });
  });
}

function contested(index: number, previous = 0) {
  const active = wagerRole(false, previous);
  const rival = { ...active.betting.me, _id: "fern", displayName: "Fern" };
  const bet = {
    playerId: rival._id,
    playerDisplayName: rival.displayName,
    proposedIndex: index,
    lockedIn: true,
    declinedToBet: false,
  };
  return {
    ...active,
    betting: {
      ...active.betting,
      players: [active.betting.me, rival],
      bets: [...active.betting.bets, bet],
    },
  };
}

for (const [reserved, previous] of [
  [1, 0],
  [1, 2],
  [2, 0],
]) {
  test(`a rival locking slot ${reserved} cannot release Decline with previous pick ${previous || "absent"}`, () => {
    const step = controls(wagerRole(false, previous));
    step({ event: "preview", index: 1 });
    step({ token: 1, ok: true });
    expect(step({ event: "decline" })).toMatchObject({ command: "decline", index: 1, token: 2 });
    const locked = contested(reserved, previous);
    const target = reserved === 1 ? null : 1;
    const server = previous || null;
    expect(step({}, locked)).toMatchObject({
      busy: true,
      ui: { selected: target ?? server },
      state: { target, server, token: 2 },
    });
    expect(step({ event: "decline" }, locked)).toMatchObject({ busy: true, command: "" });
    expect(step({ token: 1, ok: false }, locked)).toMatchObject({ busy: true, error: "" });
    expect(
      step({ token: 2, ok: false, reason: "Your selection has changed" }, locked),
    ).toMatchObject({ busy: false, error: "betting.failedToDecline" });
    expect(step({ event: "decline" }, locked)).toMatchObject({
      command: "decline",
      index: server,
      row: previous ? 0 : null,
    });
    expect(step({ token: 2, ok: true }, locked)).toMatchObject({ busy: true });
  });
}
test("a superseded slot does not extend a decline past a lost seat or spent decision", () => {
  const locked = contested(1);
  const { betting } = locked;
  const own = wagerRole(false).betting.bets[0];
  for (const next of [
    { ...locked, betting: { ...betting, me: null } },
    { ...locked, betting: { ...betting, loaded: false } },
    { ...locked, betting: { ...betting, bets: [{ ...own, lockedIn: true }] } },
    { ...locked, betting: { ...betting, bets: [{ ...own, declinedToBet: true }] } },
    { scope: { ...locked.scope, phase: "resolved" } },
  ]) {
    const step = controls(wagerRole(false, 0));
    step({ event: "preview", index: 1 });
    step({ token: 1, ok: true });
    step({ event: "decline" });
    expect(step({}, locked)).toMatchObject({ busy: true });
    expect(step({}, next)).toMatchObject({ busy: false });
    expect(step({ token: 2, ok: false }, next)).toMatchObject({ busy: false, error: "" });
  }
});
