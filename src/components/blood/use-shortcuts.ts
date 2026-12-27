"use client";
import { useEffect, useEffectEvent } from "react";

export function useShortcuts(
  keys: Record<string, string>,
  dispatch: (action: string, index: number) => void,
) {
  const handle = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (
      event.target instanceof HTMLElement &&
      event.target.closest("input,textarea,select,[contenteditable=true],[role=dialog]")
    )
      return;
    const shortcut = keys[event.key];
    if (typeof shortcut !== "string") return;
    event.preventDefault();
    const [action, index] = shortcut.split(":");
    if (action && action !== "stop") dispatch(action, Number(index));
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => handle(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
}
