"use client";
import { useSessionId } from "convex-helpers/react/sessions";
import type { SessionId } from "convex-helpers/server/sessions";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/toast-queue";
import { api } from "@/convex/_generated/api";
import { useRouter } from "@/i18n/routing";
import { saveDisplayName } from "./display-name-store";
import { entry, type Entry } from "./entry";
import { sessionRevision, useSessionRevision, verifySession } from "./session-storage";

function reason(error: unknown) {
  return error instanceof ConvexError && typeof error.data === "string" ? error.data : "";
}

type Send = (event: string, value: string, token?: number) => ReturnType<typeof entry>;

function useEntry(stored: string, sessionId: SessionId | undefined) {
  const session = Boolean(sessionId);
  const t = useTranslations("landing");
  const router = useRouter();
  const [draft, setDraft] = useState<Entry | null>(null);
  const state = draft ?? { name: stored, code: "", busy: false, joining: false };
  const revision = useSessionRevision();
  const current = entry(state, session, revision);
  if (draft && (current.state.busy !== draft.busy || current.state.seat !== draft.seat))
    setDraft(current.state);
  const live = useRef<Send | null>(null);

  // Activity keeps the form mounted when navigating away. Retain its draft,
  // but invalidate any pending attempt before restoring the page.
  useLayoutEffect(
    () => () =>
      setDraft((previous) => previous && entry(previous, false, sessionRevision(), "hidden").state),
    [],
  );
  useLayoutEffect(() => {
    let snapshot = current.state;
    live.current = (event, value, token) => {
      const verified = sessionId !== undefined && verifySession(sessionId, revision);
      const next = entry(snapshot, session, revision, event, value, token, verified);
      snapshot = next.state;
      setDraft(snapshot);
      if (next.error) toast.error(t(next.error, { length: next.size }));
      if (next.save) saveDisplayName(snapshot.name);
      if (next.success)
        toast.success(t(next.success), {
          description: next.description && t(next.description, { code: snapshot.code }),
        });
      if (next.command === "navigate") router.push(next.route);
      return next;
    };
    return () => {
      live.current = null;
    };
  });
  return { tree: current.tree, send: (...args: Parameters<Send>) => live.current?.(...args) };
}

export function useLobbyActions(stored: string) {
  const [sessionId] = useSessionId();
  const { tree, send } = useEntry(stored, sessionId);
  const router = useRouter();
  const create = useMutation(api.lobbies.create);
  const join = useMutation(api.lobbies.join);
  const dispatch = async (event: string, _index: number, value: string) => {
    const request = send(event, value);
    if (!sessionId || !request || !request.token) return;
    const { token, command, route, state } = request;
    const args = { displayName: state.name, sessionId };
    try {
      if (command === "join") {
        router.prefetch(route);
        const result = await join({ ...args, code: state.code });
        send(
          typeof result?.lobbyId === "string" && result.lobbyId ? "joined" : "failed",
          "",
          token,
        );
      } else if (command === "create") {
        const result = await create(args);
        send("created", typeof result?.code === "string" ? result.code : "", token);
      }
    } catch (error) {
      send("failed", reason(error), token);
    }
  };
  return { tree, dispatch };
}
