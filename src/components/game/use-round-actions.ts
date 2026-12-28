"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ConvexError } from "convex/values";
import { useTranslations } from "next-intl";
import { decide } from "../../../engine/bridge/wasm";
import { interaction, record, type Interaction } from "../blood/view";
import { toast } from "../ui/toast-queue";

export type Snapshot = Record<string, unknown>;
export interface RoundInput {
  scope: {
    lobby: string;
    game?: string;
    round?: string;
    viewer?: string;
    turn?: string | null;
    host: boolean;
    phase?: string;
    status?: string;
    seated?: boolean;
    archived?: boolean;
  };
  placing?: object;
  betting?: object;
}
interface Signal {
  event?: string;
  index?: number;
  expired?: number;
  token?: number;
  ok?: boolean;
  changed?: boolean;
  reason?: string;
}
export interface Reply {
  state: Snapshot;
  reset: boolean;
  ui: Interaction;
  busy: boolean;
  committing: boolean;
  initialize: boolean;
  command: string;
  token: number;
  index: number | null;
  row: number | null;
  notice: number;
  noticeMs: number;
  shake: number;
  shakeMs: number;
  error: string;
  info: string;
}

export type Bindings = Record<string, (reply: Reply) => Promise<unknown>>;

function isReply(value: unknown): value is Reply {
  return (
    record(value) &&
    record(value["state"]) &&
    interaction(value["ui"]) &&
    ["error", "info", "command"].every((key) => typeof value[key] === "string") &&
    ["reset", "busy", "initialize", "committing"].every((key) => typeof value[key] === "boolean") &&
    ["index", "row"].every((key) => value[key] === null || Number.isSafeInteger(value[key])) &&
    ["notice", "noticeMs", "shake", "shakeMs", "token"].every((key) =>
      Number.isSafeInteger(value[key]),
    )
  );
}

function step(input: RoundInput, state: Snapshot | null, action?: Signal) {
  const reply = decide({ roundAction: { input, state, action } });
  if (!isReply(reply)) throw new Error("Invalid round interaction");
  return reply;
}

async function request(reply: Reply, bindings: Bindings): Promise<Signal> {
  const { token, command } = reply;
  try {
    const result = await bindings[command](reply);
    return { token, ok: true, changed: typeof result === "boolean" ? result : undefined };
  } catch (error) {
    const reason =
      error instanceof ConvexError && typeof error.data === "string" ? error.data : undefined;
    return { token, ok: false, reason };
  }
}

type Receiver = { current: ((signal: Signal) => void) | null };

function useExpiry(receiver: Receiver, expired: number, delay: number) {
  useEffect(() => {
    if (!expired) return;
    const timer = window.setTimeout(() => receiver.current?.({ expired }), delay);
    return () => window.clearTimeout(timer);
  }, [receiver, expired, delay]);
}

export function useRoundActions(
  input: RoundInput,
  bindings: Bindings,
  report?: ((committing: boolean) => void) | null,
) {
  const t = useTranslations();
  const [state, setState] = useState<Snapshot | null>(null);
  const current = step(input, state);
  if (current.reset) setState(current.state);
  const receive = useRef<((signal: Signal) => void) | null>(null);
  const keys = useRef(current.ui.keys);
  const cursor = useRef<Snapshot | null>(null);

  // DOM events can arrive in one task. Advance the Blood snapshot before
  // starting I/O and deliver callbacks only to the mounted receiver.
  useLayoutEffect(() => {
    if (state) cursor.current = state;
    keys.current = current.ui.keys;
    receive.current = (signal) => {
      const next = step(input, cursor.current, signal);
      cursor.current = next.state;
      keys.current = next.ui.keys;
      report?.(next.committing);
      setState(next.state);
      if (next.error) toast.error(t(next.error));
      if (next.info) toast.info(t(next.info));
      if (next.command) {
        const deliver = async () => {
          const response = await request(next, bindings);
          receive.current?.(response);
        };
        void deliver();
      }
    };
    return () => {
      receive.current = null;
    };
  });
  useLayoutEffect(() => {
    report?.(current.committing);
    return () => report?.(false);
  }, [report, current.committing]);
  useEffect(() => {
    if (current.initialize) receive.current?.({ event: "initialize" });
  }, [current.initialize]);
  useExpiry(receive, current.notice, current.noticeMs);
  useExpiry(receive, current.shake, current.shakeMs);
  const dispatch = (event: string, index: number) => receive.current?.({ event, index });
  const lookup = (key: string) => keys.current[key];
  return { dispatch, lookup, busy: current.busy, ui: current.ui };
}
