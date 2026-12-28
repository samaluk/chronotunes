"use client";

import { useEffect, useRef } from "react";

export interface SyntheticProps {
  src: string;
  playing?: boolean;
  volume?: number;
  muted?: boolean;
  onError: () => void;
  onPlay: () => void;
  onReady?: () => void;
}

// Each keyed SDK mount owns its original callbacks. A Playwright journey
// can retain them to simulate delayed delivery after teardown.
function connect({ src, onPlay, onReady, onError }: SyntheticProps) {
  const event = new CustomEvent("synthetic-player-start", {
    cancelable: true,
    detail: { onPlay, onReady, onError },
  });
  if (!window.dispatchEvent(event)) return;
  if (src.endsWith("unavailable")) onError();
  else onPlay();
}

export default function SyntheticPlayer(props: SyntheticProps) {
  const mount = useRef(props);
  useEffect(() => {
    connect(mount.current);
  }, []);
  const { volume, muted, playing } = props;
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("synthetic-player-state", { detail: { volume, muted, playing } }),
    );
  }, [volume, muted, playing]);
  return null;
}
