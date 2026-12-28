"use client";

import { useRoundActions } from "./use-round-actions";
import { useSessionId, useSessionMutation, useSessionQuery } from "convex-helpers/react/sessions";
import { useQuery } from "convex/react";
import { useIsClient } from "usehooks-ts";

import { useView, view } from "@/components/blood/view";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

import { BettingPhaseContent } from "./betting-phase-content";
import { GameHeader } from "./game-header";
import { GameProvider } from "./game-provider";
import { useGame } from "./game-context";
import { GameResults } from "./game-results";

import { PlacingPhaseContent } from "./placing-phase-content";
import { PlayerTimelineModal } from "./player-timeline-modal";
import { PlayersBar } from "./players-bar";
import { ResolvedPhaseContent } from "./resolved-phase-content";

function GameContent({ pending }: { pending: boolean }) {
  const {
    state,
    meta: { code, lobbyId },
    actions,
  } = useGame();
  const renderView = useView();
  const resume = useSessionMutation(api.lobbies.resumeRound);
  const recover = useSessionMutation(api.lobbies.recoverTurn);
  const round = state.currentRound;
  const { busy: recovering, dispatch } = useRoundActions(
    {
      scope: {
        lobby: lobbyId,
        game: state.game?._id,
        status: state.game?.status,
        round: round?._id,
        phase: round?.phase,
        viewer: state.me?._id,
        host: state.me?.isHost ?? false,
        seated: Boolean(state.turnPlayer),
        archived: Boolean(round?.departedTimeline),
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
        pending,
        lobby: Boolean(state.lobby),
        status: state.game?.status,
        phase: state.currentRound?.phase,
        selected: Boolean(selected),
        seated: Boolean(state.turnPlayer),
        mine: state.isMyTurn,
        archived: Boolean(state.currentRound?.departedTimeline),
        host: state.me?.isHost,
        recovering,
      },
    },
  });
  return renderView(tree, dispatch, {
    collection: selected && (
      <PlayerTimelineModal open player={selected} onOpenChange={actions.handleModalClose} />
    ),
    roster: (
      <PlayersBar
        viewerId={state.me?._id}
        highlightPlayerId={state.currentRound?.turnPlayerId}
        lobbyId={lobbyId}
        onPlayerClick={actions.setSelectedPlayerForTimeline}
      />
    ),
    header: <GameHeader />,
    placing: <PlacingPhaseContent />,
    betting: <BettingPhaseContent />,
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
  const haveLobby = mounted && lobbyId !== undefined;

  const lobby = useQuery(api.lobbies.get, haveCode ? { code } : "skip");
  const players = useQuery(api.players.list, haveLobby ? { lobbyId } : "skip");
  const me = useSessionQuery(api.players.getMe, haveLobby ? { lobbyId } : "skip");
  const game = useQuery(api.games.getCurrent, haveLobby ? { lobbyId } : "skip");
  const currentRound = useQuery(api.rounds.getCurrent, haveLobby ? { lobbyId } : "skip");

  const turnPlayer = players?.find((p) => p._id === currentRound?.turnPlayerId);
  const timeline = turnPlayer?.timeline ?? currentRound?.departedTimeline ?? [];
  const turnPlayerTrackIds = timeline.map((t) => t.trackId);

  const revealedTracks = useQuery(
    api.tracks.getPublicByIds,
    turnPlayerTrackIds.length > 0 ? { trackIds: turnPlayerTrackIds } : "skip",
  );

  return { currentRound, game, lobby, me, players, revealedTracks };
}

export function GameView({ lobbyId, code }: GameViewProps) {
  const mounted = useIsClient();
  const [sessionId] = useSessionId();
  const { lobby, game, me, players, currentRound, revealedTracks } = useGameQueries(
    code,
    lobbyId,
    mounted,
  );
  const pending = !mounted || [lobby, game, players, currentRound].includes(undefined);
  return (
    <GameProvider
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
