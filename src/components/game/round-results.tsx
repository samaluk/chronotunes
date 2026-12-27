"use client";

import { useSessionMutation } from "convex-helpers/react/sessions";
import { useQuery } from "convex/react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useView, view } from "@/components/blood/view";
import { api } from "@/convex/_generated/api";
import { runTrackedMutation } from "@/lib/run-safely";
import { useGame } from "./game-context";

const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;

export function RoundResults() {
  const {
    state,
    meta: { lobbyId },
  } = useGame();
  const { track, players, me, currentRound } = state;
  const resolution = currentRound?.resolution;
  const renderView = useView();
  const format = useFormatter();
  const t = useTranslations("results");
  const [busy, setLoading] = useState(false);
  const [shown, setShown] = useState(false);
  const resolveAndNext = useSessionMutation(api.games.resolveAndNext);
  const bets = useQuery(api.bets.listForRound, lobbyId ? { lobbyId } : "skip");
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), 300);
    return () => clearTimeout(timer);
  }, []);
  const tree = view({
    reveal: {
      input: {
        players: players.map(({ _id, displayName, isHost }) => ({ _id, displayName, isHost })),
        viewer: me?._id,
        turn: currentRound?.turnPlayerId,
        track,
        correct: resolution?.turnPlayerWasCorrect,
        awards: resolution?.awardedPlayerIds ?? [],
        bets: bets ?? [],
        shown,
        busy,
        time: resolution
          ? format.dateTime(resolution.resolvedAt, {
              hour: "2-digit",
              minute: "2-digit",
              timeZone,
            })
          : "",
      },
    },
  });
  return renderView(tree, () => {
    void runTrackedMutation({
      errorLabel: t("failedToAdvance"),
      mutation: () => resolveAndNext({ lobbyId, roundId: currentRound?._id }),
      setLoading,
    });
  });
}
