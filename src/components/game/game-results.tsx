"use client";
import { useSessionMutation, useSessionQuery } from "convex-helpers/react/sessions";
import { useQuery } from "convex/react";
import { useView, view } from "@/components/blood/view";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useRoundActions } from "./use-round-actions";

export interface GameResultsProps {
  code: string;
  lobbyId: Id<"lobbies">;
}

export function GameResults({ lobbyId }: GameResultsProps) {
  const renderView = useView();
  const scores = useQuery(api.games.getResults, lobbyId ? { lobbyId } : "skip");
  const me = useSessionQuery(api.players.getMe, lobbyId ? { lobbyId } : "skip");
  const playAgain = useSessionMutation(api.games.playAgain);
  const { busy, dispatch } = useRoundActions(
    {
      scope: {
        lobby: lobbyId,
        game: scores?.game._id,
        phase: scores?.game.status,
        host: me?.isHost ?? false,
        viewer: me?._id,
      },
    },
    {
      rematch: () => {
        if (!scores) throw new Error("Missing results");
        return playAgain({ expectedGameId: scores.game._id, lobbyId });
      },
    },
  );
  const tree = view({
    standings: {
      input: {
        scores,
        viewer: me?._id,
        host: me?.isHost ?? false,
        busy,
        pending: scores === undefined,
      },
    },
  });
  return renderView(tree, dispatch);
}
