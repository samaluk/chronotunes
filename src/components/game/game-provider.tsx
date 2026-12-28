"use client";

import { useSelection } from "./presentation";

import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { RevealedTrack } from "./betting-types";
import type { CurrentRound, GameActions, GameMeta, GameState } from "./game-context";
import { deriveRoundState, GameContext } from "./game-context";

export interface GameProviderProps {
  children: React.ReactNode;
  code: string;
  currentRound: CurrentRound | null;
  game: Doc<"games"> | null;
  lobby: Omit<Doc<"lobbies">, "hostSessionId"> | null;
  lobbyId: Id<"lobbies">;
  me: Omit<Doc<"players">, "sessionId"> | null;
  players: Omit<Doc<"players">, "sessionId">[];
  revealedTracks: RevealedTrack[];
  timeline: GameState["timeline"];
  sessionId: string | null;
}

export function GameProvider({
  children,
  lobbyId,
  code,
  lobby,
  players,
  me,
  game,
  currentRound,
  revealedTracks,
  timeline,
  sessionId,
}: Readonly<GameProviderProps>): React.ReactNode {
  const { selected, select } = useSelection(lobbyId, { currentRound, game, me }, players);
  const derived = deriveRoundState({ currentRound, game, me, players, selected });

  const state: GameState = {
    bettingWindowSeconds: lobby?.settings?.bettingWindowSeconds,
    currentRound,
    game,
    isGameFinished: derived.isGameFinished,
    isMyTurn: derived.isMyTurn,
    lobby,
    me,
    phase: derived.phase,
    players,
    revealedTracks,
    selectedPlayerForTimeline: derived.selectedPlayerForTimeline,
    showLiveBets: lobby?.settings?.showLiveBets ?? false,
    timeline,
    track: derived.track,
    turnPlayer: derived.turnPlayer,
    turnSeconds: lobby?.settings?.turnSeconds,
  };

  const actions: GameActions = {
    handleModalClose: () => select(),
    setSelectedPlayerForTimeline: (player) => select(player?._id),
  };

  const meta: GameMeta = { code, lobbyId, sessionId };

  const value = { actions, meta, state };

  return <GameContext value={value}>{children}</GameContext>;
}
