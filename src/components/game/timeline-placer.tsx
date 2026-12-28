"use client";
import { useRoundActions } from "./use-round-actions";
import { useContext, useLayoutEffect } from "react";
import { PlacementStatus } from "./game-context";

import { useSessionMutation } from "convex-helpers/react/sessions";
import { useView } from "@/components/blood/view";
import { useShortcuts } from "@/components/blood/use-shortcuts";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { RevealedTrack, TrackInfo } from "./betting-types";

export interface TimelinePlacerProps {
  currentTrack: TrackInfo | null;
  existingPreviewIndex: number | null;
  lobbyId: Id<"lobbies">;
  player: Omit<Doc<"players">, "sessionId">;
  revealedTracks: RevealedTrack[];
  roundId: Id<"rounds">;
}

export function TimelinePlacer({
  lobbyId,
  player,
  currentTrack,
  existingPreviewIndex,
  revealedTracks,
  roundId,
}: TimelinePlacerProps): React.ReactNode {
  const render = useView();
  const preview = useSessionMutation(api.rounds.setPlacementPreview);
  const submit = useSessionMutation(api.rounds.submitPlacement);
  const move = { lobbyId, roundId };
  const report = useContext(PlacementStatus);
  const { ui, dispatch, lookup, committing } = useRoundActions(
    {
      scope: {
        lobby: lobbyId,
        round: roundId,
        viewer: player._id,
        turn: player._id,
        host: player.isHost,
        phase: "placing",
      },
      placing: {
        name: player.displayName,
        timeline: player.timeline,
        known: revealedTracks,
        preview: existingPreviewIndex,
        present: existingPreviewIndex !== null,
        submitting: false,
        spectator: false,
        loaded: Boolean(currentTrack),
      },
    },
    {
      initialize: ({ index }) => {
        if (index === null) throw new Error("Missing initial slot");
        return preview({ ...move, proposedIndex: index, initializeOnly: true });
      },
      place: ({ index }) => {
        if (index === null) throw new Error("Missing placement slot");
        return preview({ ...move, proposedIndex: index });
      },
      submit: ({ index }) => submit({ ...move, expectedIndex: index }),
    },
  );
  useLayoutEffect(() => {
    if (!report || !committing) return;
    report(true);
    return () => report(false);
  }, [report, committing]);
  useShortcuts(lookup, dispatch);
  return render(ui.tree, dispatch);
}
