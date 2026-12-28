"use client";
import { useView, view } from "@/components/blood/view";
import { BettingPanel } from "./betting-panel";
import { useGame } from "./game-context";
export function BettingPhaseContent() {
  const {
    state: { lobby, me, players, currentRound, track, turnPlayer, revealedTracks },
  } = useGame();
  const renderView = useView();
  const tree = view({
    stage: {
      input: {
        phase: "betting",
        ready: Boolean(lobby && currentRound && track),
        member: Boolean(me),
        mine: false,
        open: false,
      },
    },
  });
  return renderView(tree, undefined, {
    bets: lobby && currentRound && (
      <BettingPanel
        lobbyId={lobby._id}
        me={me}
        showLiveBets={lobby.settings?.showLiveBets}
        players={players}
        revealedTracks={revealedTracks}
        roundId={currentRound._id}
        track={track}
        turnPlayerId={currentRound.turnPlayerId}
        turnPlayerPlacementIndex={currentRound.placement?.proposedIndex ?? null}
        turnPlayerTimeline={turnPlayer?.timeline ?? currentRound.departedTimeline ?? []}
      />
    ),
  });
}
