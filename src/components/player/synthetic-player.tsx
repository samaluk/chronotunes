"use client";

import { useEffect, useEffectEvent } from "react";

export default function SyntheticPlayer({
  src,
  onError,
  onPlay,
}: {
  src: string;
  onError: () => void;
  onPlay: () => void;
}) {
  const ready = useEffectEvent(() => {
    if (src.endsWith("unavailable")) onError();
    else onPlay();
  });
  useEffect(() => {
    ready();
  }, []);
  return null;
}
