"use client";
import { storedSlot } from "../../../engine/bridge/slots";

import { useSessionMutation } from "convex-helpers/react/sessions";
import { useEffect, useState } from "react";
import { controls, useView } from "@/components/blood/view";
import { useShortcuts } from "@/components/blood/use-shortcuts";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { runTrackedMutation } from "@/lib/run-safely";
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
  const [pending, setPending] = useState<{ index: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const preview = useSessionMutation(api.rounds.setPlacementPreview);
  const submit = useSessionMutation(api.rounds.submitPlacement);
  const view = controls({
    placing: {
      input: {
        name: player.displayName,
        timeline: player.timeline,
        known: revealedTracks,
        preview: existingPreviewIndex === null ? null : storedSlot(existingPreviewIndex),
        pending: pending?.index,
        submitting,
        spectator: false,
        loaded: Boolean(currentTrack),
      },
    },
  });
  const dispatch = (action: string, index: number) => {
    if (action === "submit") {
      void runTrackedMutation({
        setLoading: setSubmitting,
        mutation: () => submit({ lobbyId, roundId, expectedIndex: view.selected }),
        errorLabel: "Failed to submit placement",
      });
    }
    if (action === "preview" && index !== view.selected) {
      const request = { index };
      setPending(request);
      void preview({ lobbyId, roundId, proposedIndex: index })
        .catch((error: unknown) => {
          console.error(error);
        })
        .finally(() => setPending((latest) => (latest === request ? null : latest)));
    }
  };
  useShortcuts(view.keys, dispatch);
  const initialSlot = view.initialize;
  useEffect(() => {
    if (initialSlot === null) return;
    const initialize = async () => {
      await preview({ lobbyId, roundId, proposedIndex: initialSlot, initializeOnly: true });
    };
    void initialize().catch((error: unknown) => {
      console.error(error);
    });
  }, [initialSlot, lobbyId, preview, roundId]);
  return render(view.tree, dispatch);
}
