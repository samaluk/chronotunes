"use client";

import { turnTimeline } from "./presentation";
import { useRoundActions } from "./use-round-actions";
import { useSessionId, useSessionMutation, useSessionQuery } from "convex-helpers/react/sessions";
import { useQuery } from "convex/react";
import { useIsClient } from "usehooks-ts";

import { useView, view } from "@/components/blood/view";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

import { BettingPanel } from "./betting-panel";
import { GameHeader } from "./game-header";
import { GameProvider } from "./game-provider";
import { useGame, type GameState } from "./game-context";
import { GameResults } from "./game-results";

import { TimelinePlacer } from "./timeline-placer";
import { TurnPlayerTimeline } from "./turn-player-timeline";
import { PlayerTimelineModal } from "./player-timeline-modal";
import { PlayersBar } from "./players-bar";
import { ResolvedPhaseContent } from "./resolved-phase-content";

function useGameScreen(state: GameState, lobbyId: Id<"lobbies">, pending: boolean) {
  const resume = useSessionMutation(api.lobbies.resumeRound);
  const recover = useSessionMutation(api.lobbies.recoverTurn);
  const { me, track, turnPlayer, currentRound: round, game } = state;
  const scope = {
    game: game?._id,
    status: game?.status,
    phase: round?.phase,
    host: me?.isHost ?? false,
    seated: Boolean(turnPlayer),
    archived: Boolean(round?.departedTimeline),
  };
  const { busy: recovering, dispatch } = useRoundActions(
    {
      scope: {
        ...scope,
        lobby: lobbyId,
        round: round?._id,
        viewer: me?._id,
        turn: round?.turnPlayerId,
      },
    },
    {
      resume: () => {
        if (!round) throw new Error("Missing round");
        return resume({ lobbyId, roundId: round._id, phase: "placing" });
      },
      recover: () => {
        if (!round) throw new Error("Missing round");
        return recover({ lobbyId, roundId: round._id });
      },
    },
  );
  const selected = state.selectedPlayerForTimeline;
  const tree = view({
    screen: {
      input: {
        ...scope,
        pending,
        roundGame: round?.gameId,
        lobby: Boolean(state.lobby),
        selected: Boolean(selected),
        mine: state.isMyTurn,
        member: Boolean(me),
        ready: Boolean(track),
        recovering,
      },
    },
  });
  return { tree, dispatch };
}

function GameContent({ pending }: { pending: boolean }) {
  const {
    state,
    meta: { code, lobbyId },
    actions,
  } = useGame();
  const renderView = useView();
  const { tree, dispatch } = useGameScreen(state, lobbyId, pending);
  const {
    me,
    track,
    revealedTracks,
    timeline,
    turnPlayer,
    currentRound: round,
    selectedPlayerForTimeline: selected,
  } = state;
  const preview = round?.placementPreview?.proposedIndex ?? null;
  return renderView(tree, dispatch, {
    collection: selected && (
      <PlayerTimelineModal open player={selected} onOpenChange={actions.handleModalClose} />
    ),
    roster: (
      <PlayersBar
        viewerId={me?._id}
        highlightPlayerId={round?.turnPlayerId}
        lobbyId={lobbyId}
        onPlayerClick={actions.setSelectedPlayerForTimeline}
      />
    ),
    header: <GameHeader />,
    place: me && round && (
      <TimelinePlacer
        currentTrack={track}
        existingPreviewIndex={preview}
        lobbyId={lobbyId}
        player={me}
        revealedTracks={revealedTracks}
        roundId={round._id}
      />
    ),
    spectate: (
      <TurnPlayerTimeline
        existingPreviewIndex={preview}
        revealedTracks={revealedTracks}
        timeline={timeline}
        timelineSize={turnPlayer?.timelineSize ?? 0}
        turnPlayerName={turnPlayer?.displayName}
      />
    ),
    bets: round && (
      <BettingPanel
        lobbyId={lobbyId}
        me={me}
        showLiveBets={state.showLiveBets}
        players={state.players}
        revealedTracks={revealedTracks}
        roundId={round._id}
        track={track}
        turnPlayerId={round.turnPlayerId}
        turnPlayerPlacementIndex={round.placement?.proposedIndex ?? null}
        turnPlayerTimeline={timeline}
      />
    ),
    resolved: <ResolvedPhaseContent />,
    standings: <GameResults code={code} lobbyId={lobbyId} />,
  });
}

export interface GameViewProps {
  code: string;
  lobbyId: Id<"lobbies">;
}

/** All session-guarded Convex queries for one mounted game view. */
function useGameQueries(code: string, lobbyId: Id<"lobbies">, mounted: boolean) {
  const haveCode = mounted && code.length > 0;
  const lobbyArgs = mounted && lobbyId !== undefined ? { lobbyId } : "skip";

  const lobby = useQuery(api.lobbies.get, haveCode ? { code } : "skip");
  const players = useQuery(api.players.list, lobbyArgs);
  const me = useSessionQuery(api.players.getMe, lobbyArgs);
  const game = useQuery(api.games.getCurrent, lobbyArgs);
  const currentRound = useQuery(api.rounds.getCurrent, lobbyArgs);

  const timeline = turnTimeline(players ?? [], currentRound);
  const turnPlayerTrackIds = timeline.map((t) => t.trackId);

  const revealedTracks = useQuery(
    api.tracks.getPublicByIds,
    turnPlayerTrackIds.length > 0 ? { trackIds: turnPlayerTrackIds } : "skip",
  );

  return { currentRound, game, lobby, me, players, revealedTracks, timeline };
}

export function GameView({ lobbyId, code }: GameViewProps) {
  const mounted = useIsClient();
  const [sessionId] = useSessionId();
  const { lobby, game, me, players, currentRound, revealedTracks, timeline } = useGameQueries(
    code,
    lobbyId,
    mounted,
  );
  const pending = !mounted || [lobby, game, players, currentRound].includes(undefined);
  return (
    <GameProvider
      timeline={timeline}
      code={code}
      currentRound={currentRound ?? null}
      game={game ?? null}
      lobby={lobby ?? null}
      lobbyId={lobbyId}
      me={me ?? null}
      players={players ?? []}
      revealedTracks={revealedTracks ?? []}
      sessionId={sessionId ?? null}
    >
      <GameContent pending={pending} />
    </GameProvider>
  );
}
