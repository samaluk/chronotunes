"use client";
import { useLocalStorage } from "usehooks-ts";
import { element, record, useView } from "@/components/blood/view";
import { decide } from "../../../engine/bridge/wasm";

export interface VolumeSliderProps {
  className?: string;
}

function level(input: unknown) {
  const next = decide({ level: { input } });
  if (
    !record(next) ||
    !element(next["tree"]) ||
    typeof next["muted"] !== "boolean" ||
    typeof next["volume"] !== "number"
  )
    throw new Error("Invalid volume state");
  return { tree: next["tree"], muted: next["muted"], volume: next["volume"] };
}

export function VolumeSlider({ className: cls = "" }: VolumeSliderProps) {
  const [volume, setVolume] = useLocalStorage("chronotunes-volume", 80);
  const [muted, setMuted] = useLocalStorage("chronotunes-muted", false);
  const renderView = useView();
  const input = { volume, muted, cls, event: "" };
  return renderView(level(input).tree, (event, _, value) => {
    const change: unknown = value ? JSON.parse(value) : null;
    const next = level({ ...input, event, next: record(change) ? change["volume"] : null });
    if (next.volume !== volume) setVolume(next.volume);
    if (next.muted !== muted) setMuted(next.muted);
  });
}
