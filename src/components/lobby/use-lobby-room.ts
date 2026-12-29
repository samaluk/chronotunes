"use client";

import { useSessionId, useSessionMutation } from "convex-helpers/react/sessions";
import { useLayoutEffect, useState } from "react";
import { useQuery } from "convex/react";
import { record } from "@/components/blood/view";
import { lobbyCode } from "../../../engine/bridge/entry";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useRouter } from "@/i18n/routing";
import type { RoomAction } from "./room-actions";
import { useRoomActions } from "./use-room-actions";
import { useRoomPresence } from "./use-room-presence";

function useBindings(code: string, lobbyId?: Id<"lobbies">) {
  const leave = useSessionMutation(api.lobbies.leave);
  const start = useSessionMutation(api.games.start);
  const save = useSessionMutation(api.lobbies.updateSettings);
  const router = useRouter();
  return new Map<string, (patch: RoomAction["patch"]) => Promise<unknown>>([
    ["copy", () => navigator.clipboard.writeText(code)],
    [
      "start",
      async () => {
        if (!lobbyId) throw new Error("Missing lobby");
        return start({ lobbyId });
      },
    ],
    [
      "leave",
      () => {
        router.prefetch("/");
        return leave({ code });
      },
    ],
    [
      "save",
      async (settings) => {
        if (!settings) throw new Error("Missing patch");
        return save({ code, settings });
      },
    ],
  ]);
}

function decodePatch(value: string) {
  const patch: unknown = value ? JSON.parse(value) : undefined;
  return record(patch) ? patch : undefined;
}

function useSeatLock(name: string, setHeld: (name: string) => void) {
  useLayoutEffect(() => {
    if (!name) return;
    const controller = new AbortController();
    const { signal } = controller;
    let release: (() => void) | undefined;
    const lifetime = new Promise<void>((resolve) => {
      release = resolve;
    });
    const acquire = async () => {
      try {
        await navigator.locks.request(name, { signal }, (lock) => {
          if (lock && !signal.aborted) setHeld(lock.name);
          return lifetime;
        });
      } catch {
        if (!signal.aborted) setHeld("unavailable");
      }
    };
    void acquire();
    return () => {
      controller.abort();
      setHeld("");
      release?.();
    };
  }, [name, setHeld]);
}

export function useLobbyRoom(raw: string) {
  const code = lobbyCode(raw);
  const [sessionId] = useSessionId();
  const lobby = useQuery(api.lobbies.get, code ? { code } : "skip");
  const players = useQuery(api.players.list, lobby?._id ? { lobbyId: lobby._id } : "skip");
  const me = useQuery(
    api.players.getMe,
    lobby?._id && sessionId ? { lobbyId: lobby._id, sessionId } : "skip",
  );
  const [held, setHeld] = useState("");
  const { tree, send, report, lock } = useRoomActions({
    held,
    id: lobby?._id,
    code,
    status: lobby?.status,
    settings: lobby?.settings,
    viewer: me?._id,
    pending: lobby === undefined || players === undefined,
    identifying: me === undefined,
    missing: lobby === null || players === null,
    players: players?.map(({ _id, displayName, isHost }) => ({ _id, displayName, isHost })) ?? [],
  });
  useSeatLock(lock, setHeld);
  useRoomPresence(lock && held === lock ? me?.lobbyId : undefined);
  const bindings = useBindings(code, lobby?._id);
  const dispatch = async (event: string, _index: number, value: string) => {
    const patch = decodePatch(value);
    const result = send({ event, patch });
    if (!result) return;
    const run = bindings.get(result.command);
    if (!run) return;
    const { token } = result;
    try {
      await run(patch);
    } catch {
      send({ token, ok: false });
      return;
    }
    send({ token, ok: true });
  };
  return { code, lobby, tree, dispatch, report };
}
