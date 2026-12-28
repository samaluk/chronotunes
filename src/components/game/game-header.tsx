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
        number: game?.currentRoundNumber,
        phase,
        mine: isMyTurn ?? false,
        name: turnPlayer?.displayName,
        correct: currentRound?.resolution?.turnPlayerWasCorrect,
        media: Boolean(track),
      },
    },
  });
  return renderView(tree, undefined, {
    timer: (
      <GameTimer
        mine={isMyTurn}
        startedAt={currentRound?.startedAt}
        submittedAt={currentRound?.placement?.submittedAt}
        totalSeconds={bettingWindowSeconds}
      />
    ),
    media: (
      <YouTubePlayer
        game={currentRound?.gameId}
        round={currentRound?._id}
        track={track?._id}
        youtubeVideoId={track?.youtubeVideoId}
      />
    ),
    volume: <VolumeSlider />,
  });
}
