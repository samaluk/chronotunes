"use client";
import { usePreferences } from "./use-preferences";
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
    typeof next["writeMuted"] !== "boolean" ||
    typeof next["writeVolume"] !== "boolean" ||
    typeof next["muted"] !== "boolean" ||
    typeof next["volume"] !== "number"
  )
    throw new Error("Invalid volume state");
  return {
    writeVolume: next["writeVolume"],
    writeMuted: next["writeMuted"],
    tree: next["tree"],
    muted: next["muted"],
    volume: next["volume"],
  };
}

export function VolumeSlider({ className: cls = "" }: VolumeSliderProps) {
  const { volume, muted, setVolume, setMuted } = usePreferences();
  const renderView = useView();
  const input = { volume, muted, cls, event: "" };
  return renderView(level(input).tree, (event, _, value) => {
    const change: unknown = value ? JSON.parse(value) : null;
    const next = level({ ...input, event, next: record(change) ? change["volume"] : null });
    if (next.writeVolume) setVolume(next.volume);
    if (next.writeMuted) setMuted(next.muted);
  });
}
