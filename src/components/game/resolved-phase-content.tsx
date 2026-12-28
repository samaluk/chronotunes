"use client";
import { useState } from "react";
import { useView, view } from "@/components/blood/view";
import { useGame } from "./game-context";
import { RoundResults } from "./round-results";
export function ResolvedPhaseContent() {
  const {
    state: { lobby, currentRound, track },
  } = useGame();
  const [open, setOpen] = useState(true);
  const renderView = useView();
  const tree = view({
    stage: {
      input: {
        phase: "resolved",
        ready: Boolean(lobby && currentRound?.resolution && track),
        member: false,
        mine: false,
        track,
        open,
      },
    },
  });
  const present = (results: React.ReactNode) => renderView(tree, () => setOpen(false), { results });
  if (!currentRound?.resolution) return present(null);
  return <RoundResults key={currentRound._id} present={present} />;
}
