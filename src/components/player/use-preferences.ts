"use client";

import { useLocalStorage } from "usehooks-ts";

// Storage also contains data written by older clients. Pass only JSON-safe
// primitives to Wasm and leave the original bytes alone until a user edit.
function decode(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function readVolume(raw: string) {
  const value = decode(raw);
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function readMuted(raw: string) {
  const value = decode(raw);
  return typeof value === "boolean" ? value : null;
}

export function usePreferences() {
  const [volume, setVolume] = useLocalStorage<number | null>("chronotunes-volume", null, {
    deserializer: readVolume,
  });
  const [muted, setMuted] = useLocalStorage<boolean | null>("chronotunes-muted", null, {
    deserializer: readMuted,
  });
  return { volume, muted, setVolume, setMuted };
}
