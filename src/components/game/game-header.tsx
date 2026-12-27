"use client";

import { useView, view } from "@/components/blood/view";
import { VolumeSlider } from "@/components/player/volume-slider";
import { YouTubePlayer } from "@/components/player/you-tube-player";
import { useGame } from "./game-context";
import { GameTimer } from "./game-timer";

export function GameHeader() {
  const { state } = useGame();
  const { currentRound, turnPlayer, track, phase, isMyTurn, game, bettingWindowSeconds } = state;
  const renderView = useView();
  const tree = view({
    header: {
      input: {
        number: game?.currentRoundNumber ?? 1,
        phase,
        mine: isMyTurn ?? false,
        name: turnPlayer?.displayName,
        correct: currentRound?.resolution?.turnPlayerWasCorrect,
        timer: Boolean(currentRound?.startedAt && bettingWindowSeconds),
        media: Boolean(track),
      },
    },
  });
  return renderView(tree, undefined, {
    timer: (
      <GameTimer
        className={isMyTurn ? "bg-warning/10 dark:bg-warning/15" : ""}
        startedAt={currentRound?.startedAt ?? 0}
        totalSeconds={bettingWindowSeconds ?? 0}
      />
    ),
    media: <YouTubePlayer youtubeVideoId={track?.youtubeVideoId ?? ""} />,
    volume: <VolumeSlider />,
  });
}
