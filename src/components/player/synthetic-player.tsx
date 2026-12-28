"use client";

import { useEffect, useEffectEvent } from "react";

// This module only replaces the SDK in Playwright builds. A journey may
// retain a mount's callbacks to simulate delayed delivery after teardown.
export default function SyntheticPlayer(props: {
  src: string;
  playing: boolean;
  volume: number;
  muted: boolean;
  onError: () => void;
  onPlay: () => void;
  onReady: () => void;
}) {
  const start = useEffectEvent(() => {
    const event = new CustomEvent("synthetic-player-start", { cancelable: true, detail: props });
    if (!window.dispatchEvent(event)) return;
    if (props.src.endsWith("unavailable")) props.onError();
    else props.onPlay();
  });
  useEffect(() => {
    const timer = window.setTimeout(start, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const { volume, muted, playing } = props;
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("synthetic-player-state", { detail: { volume, muted, playing } }),
    );
  }, [volume, muted, playing]);
  return null;
}
