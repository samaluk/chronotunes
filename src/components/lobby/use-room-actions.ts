"use client";

import { useTranslations } from "next-intl";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { toast } from "../ui/toast-queue";
import { useRouter } from "@/i18n/routing";
import { roomStep, type RoomAction, type RoomSnapshot, type RoomState } from "./room-actions";

export function useRoomActions(input: RoomSnapshot) {
  const feedback = useFeedback();
  const [state, setState] = useState<RoomState>(null);
  const [committing, setCommitting] = useState(false);
  const placement = useRef(false);
  const report = useCallback((pending: boolean) => {
    // Leave may arrive in the same task as confirmation, before the button repaints.
    placement.current = pending;
    setCommitting(pending);
  }, []);
  const current = roomStep({ ...input, committing }, state);
  if (current.reset) setState(current.state);
  const live = useRef<((action: RoomAction) => ReturnType<typeof roomStep>) | null>(null);

  // Two DOM events can arrive before React paints. Advance the same Blood state
  // synchronously and deliver completions only to the latest mounted snapshot.
  useLayoutEffect(() => {
    let snapshot = current.state;
    live.current = (action) => {
      const next = roomStep({ ...input, committing: placement.current }, snapshot, action);
      snapshot = next.state;
      setState(snapshot);
      feedback(next);
      return next;
    };
    return () => {
      live.current = null;
    };
  });
  return { tree: current.tree, report, send: (action: RoomAction) => live.current?.(action) };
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
