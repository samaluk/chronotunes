"use client";
import { useSessionMutation, useSessionQuery } from "convex-helpers/react/sessions";
import { useQuery } from "convex/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useView, view } from "@/components/blood/view";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { runTrackedMutation } from "@/lib/run-safely";

export interface GameResultsProps {
  code: string;
  lobbyId: Id<"lobbies">;
}

export function GameResults({ lobbyId }: GameResultsProps) {
  const renderView = useView();
  const t = useTranslations("gameOver");
  const [busy, setLoading] = useState(false);
  const scores = useQuery(api.games.getResults, lobbyId ? { lobbyId } : "skip");
  const me = useSessionQuery(api.players.getMe, lobbyId ? { lobbyId } : "skip");
  const playAgain = useSessionMutation(api.games.playAgain);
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
  return renderView(tree, () => {
    if (scores)
      void runTrackedMutation({
        errorLabel: t("failedToPlayAgain"),
        mutation: () => playAgain({ expectedGameId: scores.game._id, lobbyId }),
        setLoading,
      });
  });
}
