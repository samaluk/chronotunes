"use client";

import { useTranslations } from "next-intl";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { toast } from "../ui/toast-queue";
import { useRouter } from "@/i18n/routing";
import { roomStep, type RoomAction, type RoomSnapshot, type RoomState } from "./room-actions";

export function useRoomActions(input: RoomSnapshot) {
  const feedback = useFeedback();
  const [state, setState] = useState<RoomState>(null);
  const current = roomStep(input, state);
  if (current.reset) setState(current.state);
  const live = useRef<((action: RoomAction) => ReturnType<typeof roomStep>) | null>(null);

  // Two DOM events can arrive before React paints. Advance the same Blood state
  // synchronously and deliver completions only to the latest mounted snapshot.
  useLayoutEffect(() => {
    let snapshot = current.state;
    live.current = (action) => {
      const next = roomStep(input, snapshot, action);
      snapshot = next.state;
      setState(snapshot);
      feedback(next);
      return next;
    };
    return () => {
      live.current = null;
    };
  });
  const report = useCallback((committing: boolean) => {
    live.current?.({ committing });
  }, []);
  return {
    tree: current.tree,
    lock: current.lock,
    report,
    send: (action: RoomAction) => live.current?.(action),
  };
}

function useFeedback() {
  const t = useTranslations();
  const router = useRouter();
  return ({ success, description, error, command }: ReturnType<typeof roomStep>) => {
    if (error) toast.error(t(error));
    if (success) toast.success(t(success), { description: description && t(description) });
    if (command === "home") router.push("/");
    if (command === "refresh") router.refresh();
  };
}
