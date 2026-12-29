import { expect, test } from "vite-plus/test";
import { roomStep } from "./room-actions";

const lobby = {
  id: "first",
  held: "chronotunes:first:host",
  code: "ABC234",
  viewer: "host",
  status: "lobby",
  pending: false,
  missing: false,
  players: [
    { _id: "host", displayName: "Kim", isHost: true },
    { _id: "guest", displayName: "Lee", isHost: false },
  ],
};

test("ties feedback to the pending action, room and viewer", () => {
  const copy = roomStep(lobby, null, { event: "copy" });
  const newer = roomStep(lobby, copy.state, { event: "copy" });
  const late = { token: copy.token, ok: true };
  expect(roomStep(lobby, newer.state, late)).toMatchObject({
    success: "",
    error: "",
    state: newer.state,
  });
  expect(roomStep(lobby, newer.state, { token: newer.token, ok: true })).toMatchObject({
    success: "common.copied",
  });
  for (const change of [
    { id: "other" },
    { viewer: "guest" },
    { viewer: undefined },
    { code: "ABC235" },
  ]) {
    const stale = roomStep({ ...lobby, ...change }, copy.state, late);
    expect(stale).toMatchObject({ success: "", error: "", command: "" });
    expect(roomStep(lobby, stale.state, late)).toMatchObject({ success: "", error: "" });
  }
  const leaving = roomStep(lobby, copy.state, { event: "leave" });
  expect(roomStep(lobby, leaving.state, late)).toMatchObject({ success: "", error: "" });
  expect(roomStep(lobby, leaving.state, { event: "leave" }).command).toBe("");
  const left = roomStep(lobby, leaving.state, { token: leaving.token, ok: true });
  expect(left).toMatchObject({ command: "home", success: "lobby.leftLobby" });
  expect(roomStep(lobby, left.state, { event: "leave" }).command).toBe("");
});

test("guards host commands across a live transfer and discards superseded edits", () => {
  const guest = { ...lobby, players: lobby.players.map((p) => ({ ...p, isHost: !p.isHost })) };
  const save = { event: "commit", patch: { startingCoins: 4 } };
  const start = roomStep(lobby, null, { event: "start" });
  expect(start.command).toBe("start");
  expect(roomStep(lobby, start.state, { event: "start" }).command).toBe("");
  expect(roomStep(guest, start.state, { token: start.token, ok: true }).success).toBe("");
  expect(roomStep(guest, null, save).command).toBe("");
  expect(roomStep(guest, null, { event: "start" }).command).toBe("");
  const first = roomStep(lobby, null, save);
  expect(first.command).toBe("save");
  const revoked = roomStep(guest, first.state);
  const failure = { token: first.token, ok: false };
  expect(roomStep(lobby, revoked.state, failure).error).toBe("");
  const change = roomStep(lobby, first.state, { event: "change", patch: { startingCoins: 5 } });
  expect(roomStep(lobby, change.state, failure)).toMatchObject({ state: change.state, error: "" });
  const next = roomStep(lobby, change.state, { event: "commit", patch: { startingCoins: 5 } });
  expect(roomStep(lobby, next.state, failure)).toMatchObject({ state: next.state, error: "" });
  expect(roomStep(lobby, next.state, { token: next.token, ok: false }).error).toBe(
    "settings.failedToSave",
  );
});

test("a queued placement holds Leave until the placement completes or fails", () => {
  const active = { ...lobby, status: "in_game" };
  const action = { event: "leave" };
  const busy = roomStep(active, null, { committing: true });
  const held = roomStep(active, busy.state, action);
  expect(held.command).toBe("");
  const done = roomStep(active, held.state, { committing: false });
  expect(roomStep(active, done.state, action).command).toBe("leave");
});

test("only this seat's controller can start or mount the live game", () => {
  const waiting = { ...lobby, held: "" };
  const start = { event: "start" };
  const standby = roomStep(waiting, null, start);
  expect(standby.command).toBe("");
  expect(standby.lock).toBe(lobby.held);
  const active = { ...waiting, held: standby.lock };
  const pending = roomStep(active, standby.state, start);
  expect(pending.command).toBe("start");
  const moved = { ...active, id: "other" };
  expect(roomStep(moved, pending.state, { token: pending.token, ok: true }).command).toBe("");
  expect(roomStep(moved, null, start).command).toBe("");
  for (const input of [active, waiting]) {
    const { tree } = roomStep({ ...input, status: "in_game" }, null);
    expect(JSON.stringify(tree)).toContain(input.held ? '"game"' : "lobby.otherTab");
  }
});
