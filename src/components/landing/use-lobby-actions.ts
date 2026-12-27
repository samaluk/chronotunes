"use client";
import { useSessionId } from "convex-helpers/react/sessions";
import { useMutation } from "convex/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "@/components/ui/toast-queue";
import { api } from "@/convex/_generated/api";
import { saveDisplayName } from "@/components/landing/display-name-store";
import { useRouter } from "@/i18n/routing";
import { record, element } from "@/components/blood/view";
import { decide } from "../../../engine/bridge/wasm";

interface Entry {
  name: string;
  code: string;
  busy: boolean;
  joining: boolean;
}
function entry(state: Entry, session: boolean, event = "", value = "") {
  const next = decide({
    entry: { input: { state, session, event, value, length: state.name.trim().length } },
  });
  if (
    !record(next) ||
    !element(next["tree"]) ||
    typeof next["command"] !== "string" ||
    typeof next["error"] !== "string"
  )
    throw new Error("Invalid entry response");
  const s = next["state"];
  if (
    !record(s) ||
    typeof s["name"] !== "string" ||
    typeof s["code"] !== "string" ||
    typeof s["busy"] !== "boolean" ||
    typeof s["joining"] !== "boolean"
  )
    throw new Error("Invalid entry state");
  return {
    tree: next["tree"],
    command: next["command"],
    error: next["error"],
    state: { name: s["name"], code: s["code"], busy: s["busy"], joining: s["joining"] },
  };
}

export function useLobbyActions(stored: string) {
  const t = useTranslations("landing");
  const router = useRouter();
  const [sessionId] = useSessionId();
  const create = useMutation(api.lobbies.create);
  const join = useMutation(api.lobbies.join);
  const [draft, setDraft] = useState<Entry | null>(null);
  const state = draft ?? { name: stored, code: "", busy: false, joining: false };
  const session = Boolean(sessionId);
  const apply = (next: ReturnType<typeof entry>) => {
    setDraft(next.state);
    if (next.error) toast.error(t(next.error, { length: 6 }));
    if (next.command === "navigate") {
      const { code, joining } = next.state;
      if (joining) toast.success(t("joinedGame"));
      else toast.success(t("gameCreated"), { description: t("shareCode", { code }) });
      router.push(`/lobby/${code}`);
    }
  };
  const dispatch = async (event: string, _index: number, value: string) => {
    const next = entry(
      event === "join" ? { ...state, code: state.code.toUpperCase() } : state,
      session,
      event,
      value,
    );
    apply(next);
    if (!next.command || !sessionId) return;
    const { name, code } = next.state;
    const args = { displayName: name.trim(), sessionId };
    try {
      saveDisplayName(name);
      if (next.command === "join") {
        router.prefetch(`/lobby/${code}`);
        await join({ ...args, code });
        apply(entry(next.state, session, "joined"));
      } else {
        const result = await create(args);
        apply(entry(next.state, session, "created", result.code));
      }
    } catch (error) {
      apply(entry(next.state, session, "failed"));
      toast.error(
        error instanceof Error
          ? error.message
          : t(next.state.joining ? "failedToJoin" : "failedToCreate"),
      );
    }
  };
  return { tree: entry(state, session).tree, dispatch };
}
