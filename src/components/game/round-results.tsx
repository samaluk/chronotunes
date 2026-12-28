"use client";

import { useSessionMutation } from "convex-helpers/react/sessions";
import { useQuery } from "convex/react";
import { useFormatter } from "next-intl";
import { useEffect, useState } from "react";
import { useView, view } from "@/components/blood/view";
import { api } from "@/convex/_generated/api";
import { useRoundActions } from "./use-round-actions";
import { useGame } from "./game-context";

const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;

export function RoundResults({
  present,
}: { present?: (content: React.ReactNode) => React.ReactNode } = {}) {
  const {
    state,
    meta: { lobbyId },
  } = useGame();
  const { track, players, me, currentRound } = state;
  const resolution = currentRound?.resolution;
  const renderView = useView();
  const format = useFormatter();
  const [shown, setShown] = useState(false);
  const resolveAndNext = useSessionMutation(api.games.resolveAndNext);
  const { busy, dispatch } = useRoundActions(
    {
      scope: {
        lobby: lobbyId,
        round: currentRound?._id,
        game: currentRound?.gameId,
        turn: currentRound?.turnPlayerId,
        phase: currentRound?.phase,
        host: me?.isHost ?? false,
        viewer: me?._id,
      },
    },
    {
      advance: () => resolveAndNext({ lobbyId, roundId: currentRound?._id }),
    },
  );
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
  const content = renderView(tree, dispatch);
  return present ? present(content) : content;
}
