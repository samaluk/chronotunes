"use client";

import { vSessionId, type SessionId } from "convex-helpers/server/sessions";
import { validate } from "convex-helpers/validators";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { element, record, useView, type Element } from "../blood/view";
import { decide } from "../../../engine/bridge/wasm";

export const sessionKey = "chronotunes-session-id";

type Observation =
  | { read: "stored"; id: SessionId }
  | { read: "invalid" | "unreadable" | "absent" | "mismatch" };

function readStorage(): Observation {
  let raw;
  try {
    raw = localStorage.getItem(sessionKey);
  } catch {
    return { read: "unreadable" };
  }
  if (raw === null) return { read: "absent" };
  try {
    const id: unknown = JSON.parse(raw);
    if (validate(vSessionId, id) && id.trim()) return { read: "stored", id };
  } catch {
    return { read: "invalid" };
  }
  return { read: "invalid" };
}

function plan(read: Observation["read"] | "refresh", repair = false, verify = false) {
  const result = decide({ session: { read, repair, verify } });
  if (!record(result) || !element(result["tree"]) || typeof result["command"] !== "string")
    throw new Error("Invalid session response");
  return { command: result["command"], tree: result["tree"] };
}

type Snapshot = { id?: SessionId; revision: number; notice?: Element };
const initial: Snapshot = { revision: 0 };
let snapshot = initial;
const listeners = new Set<() => void>();
function publish(id?: SessionId, notice?: Element) {
  snapshot = { id, notice, revision: snapshot.revision + 1 };
  for (const listener of listeners) listener();
}

function persist(candidate: string): Observation {
  try {
    localStorage.setItem(sessionKey, JSON.stringify(candidate));
  } catch {
    return { read: "unreadable" };
  }
  const saved = readStorage();
  if (saved.read === "stored" && saved.id !== candidate) return { read: "mismatch" };
  return saved;
}

function synchronize(repair: boolean, candidate?: SessionId) {
  let observation = readStorage();
  const refresh = candidate && observation.read === "stored" && observation.id === snapshot.id;
  let next = plan(refresh ? "refresh" : observation.read, repair);
  if (next.command === "write") {
    observation = persist(candidate ?? crypto.randomUUID());
    next = plan(observation.read, false, true);
  }
  if (next.command === "use" && observation.read === "stored") publish(observation.id);
  else publish(undefined, next.tree);
}

// Re-read under an origin-wide lock. A proposal queued before another tab
// replaces the session must never become a request to rotate its replacement.
async function reconcile(expected: Snapshot, repair = false, candidate?: SessionId) {
  const sync = () => {
    if (snapshot === expected) synchronize(repair, candidate);
  };
  try {
    if (navigator.locks) await navigator.locks.request(sessionKey, sync);
    else sync();
  } catch {
    if (snapshot === expected) publish(undefined, plan("unreadable").tree);
  }
}

function applyObservation(observation: Observation) {
  const next = plan(observation.read);
  if (next.command === "use" && observation.read === "stored") {
    publish(observation.id);
  } else if (next.command === "write") {
    publish();
    void reconcile(snapshot);
  } else publish(undefined, next.tree);
}

function observe(event: StorageEvent) {
  if (event.key !== sessionKey && event.key !== null) return;
  const observation = readStorage();
  if (
    observation.read === "stored" &&
    snapshot.id === observation.id &&
    event.newValue === JSON.stringify(snapshot.id)
  )
    return;
  applyObservation(observation);
}

// A write in this document does not generate a storage event here.
export function verifySession(id: SessionId, revision: number) {
  if (snapshot.revision !== revision || snapshot.id !== id) return false;
  const observation = readStorage();
  if (observation.read === "stored" && id === observation.id) return true;
  applyObservation(observation);
  return false;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const current = () => snapshot;
const server = () => initial;
export const sessionRevision = () => snapshot.revision;

export function useSessionStorage() {
  const state = useSyncExternalStore(subscribe, current, server);
  // SessionProvider proposes a UUID on first mount and echoes existing IDs.
  // Only return credentials that have been read back from storage.
  const propose = useCallback(
    (candidate: SessionId | undefined) => {
      if (candidate && !state.notice && candidate !== state.id)
        void reconcile(state, false, candidate);
    },
    [state],
  );
  useEffect(() => {
    window.addEventListener("storage", observe);
    return () => window.removeEventListener("storage", observe);
  }, []);
  return [state.id, propose] as const;
}

export function useSessionRevision() {
  return useSyncExternalStore(subscribe, current, server).revision;
}

export function SessionNotice() {
  const state = useSyncExternalStore(subscribe, current, server);
  const render = useView();
  return state.notice
    ? render(state.notice, (action) => void reconcile(state, action === "repair"))
    : null;
}
