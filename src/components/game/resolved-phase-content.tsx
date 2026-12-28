"use client";
import { useView, view } from "@/components/blood/view";
import { useGame } from "./game-context";
import { RoundResults } from "./round-results";
export function ResolvedPhaseContent() {
  const {
    state: { lobby, currentRound, track },
  } = useGame();
  const renderView = useView();
  const present = (results: React.ReactNode, open: boolean, close?: () => void) =>
    renderView(
      view({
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
      }),
      close,
      { results },
    );
  if (!currentRound?.resolution) return present(null, false);
  return <RoundResults present={present} />;
}
