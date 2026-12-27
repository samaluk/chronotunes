"use client";
import { useView, view } from "@/components/blood/view";
import { useGame } from "./game-context";
import { TimelinePlacer } from "./timeline-placer";
import { TurnPlayerTimeline } from "./turn-player-timeline";

export function PlacingPhaseContent() {
  const {
    state: { lobby, currentRound, me, track, revealedTracks, turnPlayer, isMyTurn },
  } = useGame();
  const renderView = useView();
  const preview = currentRound?.placementPreview?.proposedIndex ?? null;
  const tree = view({
    stage: {
      input: {
        phase: "placing",
        ready: Boolean(lobby && currentRound && track),
        mine: Boolean(isMyTurn),
        member: Boolean(me),
        open: false,
      },
    },
  });
  return renderView(tree, undefined, {
    place: lobby && me && currentRound && (
      <TimelinePlacer
        currentTrack={track}
        existingPreviewIndex={preview}
        lobbyId={lobby._id}
        player={me}
        revealedTracks={revealedTracks}
        roundId={currentRound._id}
      />
    ),
    spectate: (
      <TurnPlayerTimeline
        existingPreviewIndex={preview}
        revealedTracks={revealedTracks}
        timeline={turnPlayer?.timeline ?? []}
        timelineSize={turnPlayer?.timelineSize ?? 0}
        turnPlayerName={turnPlayer?.displayName ?? "Player"}
      />
    ),
  });
}
