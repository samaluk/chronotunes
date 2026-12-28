"use client";
import { useSessionId } from "convex-helpers/react/sessions";
import { useMutation } from "convex/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "@/components/ui/toast-queue";
import { api } from "@/convex/_generated/api";
import { saveDisplayName } from "@/components/landing/display-name-store";
import { useRouter } from "@/i18n/routing";
import { record, element, type Element } from "@/components/blood/view";
import { decide } from "../../../engine/bridge/wasm";

interface Entry {
  name: string;
  code: string;
  busy: boolean;
  joining: boolean;
}

function isEntry(value: unknown): value is Entry {
  return (
    record(value) &&
    typeof value["name"] === "string" &&
    typeof value["code"] === "string" &&
    typeof value["busy"] === "boolean" &&
    typeof value["joining"] === "boolean"
  );
}

interface EntryResult {
  tree: Element;
  state: Entry;
  command: string;
  size: number;
  route: string;
  error: string;
}

function isResult(value: unknown): value is EntryResult {
  return (
    record(value) &&
    element(value["tree"]) &&
    isEntry(value["state"]) &&
    typeof value["command"] === "string" &&
    typeof value["size"] === "number" &&
    typeof value["route"] === "string" &&
    typeof value["error"] === "string"
  );
}

function entry(state: Entry, session: boolean, event = "", value = "") {
  const next = decide({ entry: { input: { state, session, event, value } } });
  if (!isResult(next)) throw new Error("Invalid entry response");
  return next;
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
  const apply = (next: EntryResult) => {
    setDraft(next.state);
    if (next.error) toast.error(t(next.error, { length: next.size }));
    if (next.command === "navigate") {
      const { code, joining, name } = next.state;
      saveDisplayName(name);
      if (joining) toast.success(t("joinedGame"));
      else toast.success(t("gameCreated"), { description: t("shareCode", { code }) });
      router.push(next.route);
    }
  };
  const dispatch = async (event: string, _index: number, value: string) => {
    const next = entry(state, session, event, value);
    apply(next);
    if (!sessionId || (next.command !== "join" && next.command !== "create")) return;
    const { name, code } = next.state;
    const args = { displayName: name, sessionId };
    try {
      if (next.command === "join") {
        router.prefetch(next.route);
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
