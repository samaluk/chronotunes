"use client";
import { useGame } from "./game-context";
import { useCollection } from "./player-timeline-modal";

export function MyTimeline() {
  const {
    state: { me },
  } = useGame();
  return useCollection(me, false, true, () => {});
}
