import { expect, test } from "vite-plus/test";
import { decide } from "../../../engine/bridge/wasm";
import { entry } from "./entry";

const draft = { name: "Sol", code: "", busy: false, joining: false };
test("entry permits one pending request and only its own session can save and navigate", () => {
  const first = entry(draft, true, 4, "create");
  expect(first.command).toBe("create");
  expect(entry(first.state, true, 4, "create").command).toBe("");
  const success = entry(first.state, true, 4, "created", "ABC234", first.token);
  expect(success).toMatchObject({
    save: true,
    success: "gameCreated",
    description: "shareCode",
    route: "/lobby/ABC234",
  });
  for (const interrupted of [
    entry(first.state, true, 5),
    entry(first.state, true, 4, "hidden"),
    entry(first.state, false, 4),
  ]) {
    expect(interrupted.state.busy).toBe(false);
    const next = entry(interrupted.state, true, 5, "create");
    const stale = entry(next.state, true, 5, "created", "ABC234", first.token);
    expect(stale).toMatchObject({
      save: false,
      route: "",
      success: "",
      error: "",
      state: next.state,
    });
    expect(entry(next.state, true, 5, "failed", "diagnostic", first.token).error).toBe("");
    expect(entry(next.state, true, 5, "created", "ABC235", next.token).route).toBe("/lobby/ABC235");
  }
  expect(entry(first.state, true, 4, "created", "", first.token)).toMatchObject({
    command: "",
    save: false,
    success: "",
    error: "failedToCreate",
  });
});

test("only recognized failures produce specific localization keys", () => {
  const join = entry({ ...draft, code: "ABC234", joining: true }, true, 1, "join");
  for (const [message, key] of [
    ["Lobby not found", "missingRoom"],
    ["Cannot join lobby that is not in lobby status", "closedRoom"],
    ["secret\nstack", "failedToJoin"],
    ["", "failedToJoin"],
  ]) {
    const result = entry(join.state, true, 1, "failed", message, join.token);
    expect(result).toMatchObject({
      error: key,
      success: "",
      command: "",
      save: false,
      route: "",
      state: { busy: false },
    });
    expect(JSON.stringify(result)).not.toContain("secret");
  }
});

test("storage only provisions absent or deliberately repaired identities and requires readback", () => {
  const plan = (read: string, action = "retry", current = false, matches = false) =>
    decide({ session: { input: { read, action, current, matches } } });
  expect(plan("stored", "propose", true)).toMatchObject({ command: "write" });
  expect(plan("stored", "propose")).toMatchObject({ command: "use" });
  expect(plan("stored", "readback", false, true)).toMatchObject({ command: "use" });
  expect(plan("stored", "observe", true, true)).toMatchObject({ command: "keep" });
  expect(plan("stored", "observe", true)).toMatchObject({ command: "use" });
  expect(plan("absent", "check")).toMatchObject({ command: "lock" });
  expect(plan("absent")).toMatchObject({ command: "write" });
  expect(plan("invalid")).toMatchObject({ command: "invalid" });
  expect(plan("invalid", "repair")).toMatchObject({ command: "write" });
  expect(plan("unreadable", "repair")).toMatchObject({ command: "blocked" });
  for (const state of ["absent", "invalid", "unreadable", "stored"])
    expect(plan(state, "readback")).toMatchObject({ command: "blocked" });
});

test("only a current membership confirmation offers a separate navigation without saving the retry", () => {
  const state = { ...draft, code: "abc234", joining: true };
  const first = entry(state, true, 1, "join");
  const canceled = entry(first.state, true, 1, "hidden");
  const retry = entry(canceled.state, true, 1, "join");
  const member = "You are already in this lobby";
  const late = entry(retry.state, true, 1, "failed", member, first.token);
  expect(late).toMatchObject({ state: retry.state, error: "", route: "", save: false });
  const confirmed = entry(late.state, true, 1, "failed", member, retry.token);
  expect(confirmed).toMatchObject({
    command: "",
    route: "",
    save: false,
    success: "",
    state: { busy: false },
  });
  expect(JSON.stringify(confirmed.tree)).toContain("landing.alreadyJoined");
  expect(entry(confirmed.state, true, 1, "open")).toMatchObject({
    command: "navigate",
    route: "/lobby/ABC234",
    save: false,
    success: "",
    error: "",
  });
  for (const invalid of [
    entry(confirmed.state, true, 1, "hidden"),
    entry(confirmed.state, true, 2),
    entry(confirmed.state, false, 1),
    entry(confirmed.state, true, 1, "cancel"),
    entry(confirmed.state, true, 1, "code", "XYZ345"),
    entry(confirmed.state, true, 1, "invalidCode"),
    entry(
      retry.state,
      true,
      1,
      "failed",
      "Cannot join lobby that is not in lobby status",
      retry.token,
    ),
    entry(retry.state, true, 1, "failed", "Lobby not found", retry.token),
  ])
    expect(entry(invalid.state, true, 1, "open")).toMatchObject({
      command: "",
      route: "",
      save: false,
    });
});

test("navigation consumes the admission and blocks new submissions until hidden", () => {
  const create = entry(draft, true, 1, "create");
  const join = entry({ ...draft, code: "ABC234", joining: true }, true, 1, "join");
  const offer = entry(join.state, true, 1, "failed", "You are already in this lobby", join.token);
  for (const next of [
    entry(create.state, true, 1, "created", "ABC234", create.token),
    entry(join.state, true, 1, "joined", "", join.token),
    entry(offer.state, true, 1, "open"),
  ]) {
    expect(next.command).toBe("navigate");
    expect(next.state.busy).toBe(true);
    for (const event of ["open", "join", "create", "joined", "created", "failed"]) {
      expect(entry(next.state, true, 1, event, "ABC234", 1)).toMatchObject({
        state: next.state,
        command: "",
        save: false,
        error: "",
      });
    }
    expect(entry(next.state, true, 1, "hidden").state.busy).toBe(false);
  }
});
