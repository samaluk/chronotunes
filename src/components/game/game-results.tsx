"use client";

import { useSessionMutation, useSessionQuery } from "convex-helpers/react/sessions";
import { useQuery } from "convex/react";
import { Music, Play, Repeat, Trophy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { runTrackedMutation } from "@/lib/run-safely";
import { cn } from "@/lib/utils";

export interface GameResultsProps {
  code: string;
  lobbyId: Id<"lobbies">;
}

interface ResultsPlayer {
  _id: Id<"players">;
  displayName: string;
  timeline: {
    earnedAtRoundNumber: number;
    earnedBy: string;
    trackId: Id<"tracks">;
    year: number;
  }[];
  timelineSize: number;
}

function ResultsLoading(): React.ReactNode {
  const t = useTranslations("gameOver");
  return (
    <div className="flex min-h-100 items-center justify-center">
      <div className="text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-primary border-b-2" />
        <p className="mt-4 text-muted-foreground">{t("loading")}</p>
      </div>
    </div>
  );
}

function ResultsNotFound(): React.ReactNode {
  const t = useTranslations("gameOver");
  return (
    <div className="flex min-h-100 items-center justify-center">
      <div className="text-center">
        <p className="text-muted-foreground">{t("notFound")}</p>
      </div>
    </div>
  );
}

function formatDuration(startTime: number, endTime: number): string {
  const durationMs = endTime - startTime;
  const minutes = Math.floor(durationMs / 60_000);
  const seconds = Math.floor((durationMs % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

const RANK_BADGE_CLASSES = [
  "bg-warning/15 text-warning dark:bg-warning/40 dark:text-warning",
  "bg-muted text-muted-foreground dark:bg-muted dark:text-muted-foreground",
  "bg-warning/10 text-warning/80 dark:bg-warning/25 dark:text-warning/80",
];

const getRankBadgeClass = (rank: number): string =>
  RANK_BADGE_CLASSES[rank] ?? "bg-muted text-muted-foreground";

function WinnerCard({
  meId,
  winner,
}: {
  meId: Id<"players"> | undefined;
  winner: ResultsPlayer;
}): React.ReactNode {
  const t = useTranslations("gameOver");
  const common = useTranslations("common");
  return (
    <Card className="overflow-hidden border-warning/40 bg-gradient-to-br from-warning/10 to-warning/15 dark:from-warning/20 dark:to-warning/20">
      <CardContent className="p-8">
        <div className="flex flex-col items-center gap-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-warning/15 dark:bg-warning/40">
            <Trophy className="h-8 w-8 text-warning dark:text-warning" />
          </div>
          <div className="text-center">
            <p className="text-muted-foreground text-sm uppercase tracking-wider">{t("winner")}</p>
            <p className="font-bold text-2xl text-warning dark:text-warning">
              {winner.displayName}
              {winner._id === meId && <span className="ml-2 text-sm">{common("you")}</span>}
            </p>
            <p className="mt-1 text-warning text-sm dark:text-warning">
              {t("songsOnTimeline", { count: winner.timelineSize })}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function standingRowClassName(index: number, isMe: boolean): string {
  return cn(
    "flex items-center justify-between rounded-lg border p-4 transition-all",
    index === 0
      ? "border-warning/40 bg-gradient-to-r from-warning/10 to-warning/15 dark:border-warning/50 dark:from-warning/15 dark:to-warning/10"
      : "bg-muted/30",
    isMe && "ring-2 ring-primary/20",
  );
}

function StandingRow({
  index,
  meId,
  player,
}: {
  index: number;
  meId: Id<"players"> | undefined;
  player: ResultsPlayer;
}): React.ReactNode {
  const t = useTranslations("gameOver");
  const common = useTranslations("common");
  const isMe = player._id === meId;

  return (
    <div className={standingRowClassName(index, isMe)} key={player._id}>
      <div className="flex items-center gap-4">
        <div
          className={cn(
            "flex h-10 w-10 items-center justify-center rounded-full font-bold",
            getRankBadgeClass(index),
          )}
        >
          {index + 1}
        </div>
        <div>
          <p className="font-medium">
            {player.displayName}
            {isMe && <span className="ml-2 text-primary text-xs">{common("you")}</span>}
            {index === 0 && <Trophy className="ml-2 inline h-4 w-4 text-warning" />}
          </p>
          <p className="text-muted-foreground text-sm">
            {t("songsCollected", { count: player.timeline.length })}
          </p>
        </div>
      </div>
      <div className="text-right">
        <p className="font-bold text-lg">{player.timelineSize}</p>
        <p className="text-muted-foreground text-xs">
          {t("songs", { count: player.timelineSize })}
        </p>
      </div>
    </div>
  );
}

function StandingsList({
  meId,
  players,
  winnerLeft,
}: {
  meId: Id<"players"> | undefined;
  players: ResultsPlayer[];
  winnerLeft: boolean;
}): React.ReactNode {
  const t = useTranslations("gameOver");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Trophy className="h-5 w-5" />
          {t("finalStandings")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {players.map((player, index) => (
            <StandingRow
              index={winnerLeft ? index + 1 : index}
              key={player._id}
              meId={meId}
              player={player}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function SongHistoryRow({
  roundNumber,
  track,
}: {
  roundNumber: number;
  track: { artist?: string; title?: string; year?: number };
}): React.ReactNode {
  const t = useTranslations("gameOver");
  return (
    <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-3">
      <div className="flex items-center gap-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 font-medium text-primary text-sm">
          {roundNumber}
        </div>
        <div>
          <p className="font-medium">{track.title}</p>
          <p className="text-muted-foreground text-sm">{track.artist}</p>
        </div>
      </div>
      <div className="text-right">
        <p className="font-bold text-lg">{track.year}</p>
        <p className="text-muted-foreground text-xs">{t("yearLabel")}</p>
      </div>
    </div>
  );
}

export function GameResults({ lobbyId }: GameResultsProps): React.ReactNode {
  const t = useTranslations("gameOver");
  const [isPlayingAgain, setIsPlayingAgain] = useState(false);

  const results = useQuery(api.games.getResults, lobbyId ? { lobbyId } : "skip");
  const me = useSessionQuery(api.players.getMe, lobbyId ? { lobbyId } : "skip");
  const playAgain = useSessionMutation(api.games.playAgain);

  if (results === undefined) {
    return <ResultsLoading />;
  }

  if (!results) {
    return <ResultsNotFound />;
  }

  const { game, players, rounds } = results;
  const handlePlayAgain = async (): Promise<void> => {
    await runTrackedMutation({
      errorLabel: t("failedToPlayAgain"),
      mutation: () => playAgain({ expectedGameId: game._id, lobbyId }),
      setLoading: setIsPlayingAgain,
    });
  };

  const meId = me?._id;
  const standings = players.toSorted((a, b) => b.timelineSize - a.timelineSize);
  const winner = game.winnerPlayerId
    ? standings.find((player) => player._id === game.winnerPlayerId)
    : standings[0];
  const winnerLeft = Boolean(game.winnerPlayerId && !winner);
  const songHistory = rounds
    .filter((round) => round.track)
    .toSorted((a, b) => a.roundNumber - b.roundNumber);

  return (
    <div className="w-full space-y-8">
      <div className="space-y-4 text-center">
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-warning/15 dark:bg-warning/20">
          <Trophy className="h-10 w-10 text-warning dark:text-warning" />
        </div>
        <div>
          <h1 className="font-bold text-3xl">{t("title")}</h1>
          <p className="mt-2 text-muted-foreground">
            {winnerLeft ? t("winnerLeft") : t("congratulations")}
          </p>
        </div>
      </div>

      {winner && <WinnerCard meId={meId} winner={winner} />}

      <StandingsList meId={meId} players={standings} winnerLeft={winnerLeft} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Music className="h-5 w-5" />
            {t("songHistory")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {songHistory.length > 0 ? (
            <div className="space-y-3">
              {songHistory.map((round) => (
                <SongHistoryRow
                  key={round.roundNumber}
                  roundNumber={round.roundNumber}
                  track={round.track ?? {}}
                />
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-muted-foreground">{t("noSongsPlayed")}</p>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-col items-center justify-between gap-4 rounded-xl bg-muted/50 p-6 sm:flex-row">
        <div className="text-muted-foreground text-sm">
          <p>
            {t("gameDuration", {
              duration: game.endedAt
                ? formatDuration(game.startedAt, game.endedAt)
                : t("unknownDuration"),
            })}
          </p>
          <p>{t("roundsPlayed", { count: game.currentRoundNumber })}</p>
        </div>
        {me?.isHost && (
          <Button disabled={isPlayingAgain} onClick={handlePlayAgain} size="lg">
            {isPlayingAgain ? (
              <>
                <Repeat className="mr-2 h-4 w-4 animate-spin" />
                {t("startingNewGame")}
              </>
            ) : (
              <>
                <Play className="mr-2 h-4 w-4" />
                {t("playAgain")}
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
