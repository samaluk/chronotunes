"use client";
import { useQuery } from "convex/react";
import { useIsClient } from "usehooks-ts";
import { useView, view } from "@/components/blood/view";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
export type PublicPlayer = Omit<Doc<"players">, "sessionId">;

export interface PlayerTimelineModalProps {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  player: PublicPlayer;
}
export function useCollection(
  player: PublicPlayer | null,
  modal: boolean,
  open: boolean,
  close: () => void,
) {
  const mounted = useIsClient();
  const renderView = useView();
  const trackIds = player?.timeline.map((entry) => entry.trackId) ?? [];
  const tracks = useQuery(api.tracks.get, mounted && trackIds.length > 0 ? { trackIds } : "skip");
  const tree = view({
    collection: {
      input: {
        modal,
        open,
        mounted,
        player: player && {
          _id: player._id,
          displayName: player.displayName,
          isHost: player.isHost,
          timeline: player.timeline,
          timelineSize: player.timelineSize,
        },
        tracks: tracks?.flatMap((track) =>
          track
            ? [{ trackId: track._id, artist: track.artist, title: track.title, year: track.year }]
            : [],
        ),
      },
    },
  });
  return renderView(tree, close);
}

export function PlayerTimelineModal({ player, open, onOpenChange }: PlayerTimelineModalProps) {
  return useCollection(player, true, open, () => onOpenChange(false));
}
