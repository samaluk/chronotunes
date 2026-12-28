"use client";

import { controls, useView } from "@/components/blood/view";

import type { RevealedTrack, TimelineEntry } from "./betting-types";

export interface TurnPlayerTimelineProps {
  existingPreviewIndex: number | null;
  revealedTracks: RevealedTrack[];
  timeline: TimelineEntry[];
  timelineSize: number;
  turnPlayerName?: string;
}

export function TurnPlayerTimeline({
  turnPlayerName,
  timeline,
  revealedTracks,
  existingPreviewIndex,
}: TurnPlayerTimelineProps): React.ReactNode {
  const render = useView();
  return render(
    controls({
      placing: {
        input: {
          name: turnPlayerName,
          timeline,
          known: revealedTracks,
          preview: existingPreviewIndex,
          present: existingPreviewIndex !== null,
          submitting: false,
          spectator: true,
          loaded: true,
        },
      },
    }).tree,
  );
}
