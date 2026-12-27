"use client";

import { useQuery } from "convex/react";
import { view, useView } from "@/components/blood/view";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";

export interface PlayersBarProps {
  viewerId?: Id<"players"> | null;
  highlightPlayerId?: Id<"players"> | null;
  lobbyId: Id<"lobbies">;
  onPlayerClick?: (player: Omit<Doc<"players">, "sessionId">) => void;
}

export const PlayersBar = ({
  lobbyId,
  viewerId,
  highlightPlayerId,
  onPlayerClick,
}: PlayersBarProps): React.ReactNode => {
  const players = useQuery(api.players.list, { lobbyId });

  const renderView = useView();
  const tree = view({
    roster: {
      input: {
        players: players?.map(({ _id, displayName, isHost, timelineSize, coins }) => ({
          _id,
          displayName,
          isHost,
          timelineSize,
          coins,
        })),
        viewer: viewerId,
        turn: highlightPlayerId,
        clickable: Boolean(onPlayerClick),
      },
    },
  });
  return renderView(tree, (_, index) => {
    const player = players?.[index];
    if (player) onPlayerClick?.(player);
  });
};
