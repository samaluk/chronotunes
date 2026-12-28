"use client";
import { useEffect, useEffectEvent } from "react";

// With no focused control, the page accepts round shortcuts. A focused
// element must be in the active panel explicitly marked by Blood.
function acceptsShortcuts(target: EventTarget | null) {
  if (target === window || target === document || target === document.body) return true;
  if (!(target instanceof Element) || !target.closest("[data-round-shortcuts]")) return false;
  return !target.closest("input,textarea,select,[contenteditable=true],[role=dialog]");
}

export function useShortcuts(
  lookup: (key: string) => string | undefined,
  dispatch: (action: string, index: number) => void,
) {
  const handle = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!acceptsShortcuts(event.target)) return;
    const shortcut = lookup(event.key);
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
