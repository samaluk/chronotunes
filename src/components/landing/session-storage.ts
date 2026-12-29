"use client";

import { vSessionId, type SessionId } from "convex-helpers/server/sessions";
import { validate } from "convex-helpers/validators";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { element, record, useView, type Element } from "../blood/view";
import { decide } from "../../../engine/bridge/wasm";

export const sessionKey = "chronotunes-session-id";

type Observation =
  | { read: "stored"; id: SessionId }
  | { read: "invalid" | "unreadable" | "absent" };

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

type Snapshot = { id?: SessionId; revision: number; notice?: Element };
const initial: Snapshot = { revision: 0 };
let snapshot = initial;
const listeners = new Set<() => void>();
function publish(id?: SessionId, notice?: Element) {
  snapshot = { id, notice, revision: snapshot.revision + 1 };
  for (const listener of listeners) listener();
}

function apply(observation: Observation, action: string, expected?: string | null): boolean {
  const { read } = observation;
  const id = read === "stored" ? observation.id : undefined;
  const input = {
    read,
    action,
    current: id === snapshot.id,
    matches: JSON.stringify(id) === expected,
  };
  const result = decide({ session: { input } });
  if (!record(result) || !element(result["tree"])) throw new Error("Invalid session response");
  switch (result["command"]) {
    case "keep":
      return true;
    case "lock":
      publish();
      void reconcile(snapshot, "retry");
      break;
    case "write": {
      const raw = expected ?? JSON.stringify(crypto.randomUUID());
      try {
        localStorage.setItem(sessionKey, raw);
      } catch {
        return apply({ read: "unreadable" }, "readback");
      }
      return apply(readStorage(), "readback", raw);
    }
    case "use":
      publish(id);
      break;
    default:
      publish(undefined, result["tree"]);
  }
  return false;
}

async function reconcile(expected: Snapshot, action: string, candidate?: SessionId) {
  const sync = () => {
    if (snapshot === expected) apply(readStorage(), action, JSON.stringify(candidate));
  };
  try {
    if (navigator.locks) await navigator.locks.request(sessionKey, sync);
    else sync();
  } catch {
    if (snapshot === expected) apply({ read: "unreadable" }, "readback");
  }
}

function observe(event: StorageEvent) {
  if (event.key === sessionKey || event.key === null)
    apply(readStorage(), "observe", event.newValue);
}

export function verifySession(id: SessionId, revision: number) {
  return snapshot.revision === revision && snapshot.id === id && apply(readStorage(), "check");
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
        void reconcile(state, "propose", candidate);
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
  return state.notice ? render(state.notice, (action) => void reconcile(state, action)) : null;
}
