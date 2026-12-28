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
    ["You are already in this lobby", "alreadyJoined"],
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
  const plan = (read: string, repair = false, verify = false) =>
    decide({ session: { read, repair, verify } });
  expect(plan("refresh")).toMatchObject({ command: "write" });
  expect(plan("stored")).toMatchObject({ command: "use" });
  expect(plan("absent")).toMatchObject({ command: "write" });
  expect(plan("invalid")).toMatchObject({ command: "invalid" });
  expect(plan("invalid", true)).toMatchObject({ command: "write" });
  expect(plan("unreadable", true)).toMatchObject({ command: "blocked" });
  for (const state of ["absent", "invalid", "unreadable", "mismatch"])
    expect(plan(state, true, true)).toMatchObject({ command: "blocked" });
});
