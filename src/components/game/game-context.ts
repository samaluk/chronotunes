"use client";

import { project } from "../../../engine/bridge/projection";
import { createContext, useContext } from "react";

import type { Doc, Id } from "@/convex/_generated/dataModel";
import type {
  RoundGuess,
  RoundPlacement,
  RoundPlacementPreview,
  RoundResolution,
} from "@/lib/game-rounds";
import type { RevealedTrack, TrackInfo } from "./betting-types";

export type RoundPhase = "placing" | "betting" | "resolved";

export interface CurrentRound {
  _creationTime: number;
  _id: Id<"rounds">;
  gameId: Id<"games">;
  departedTimeline?: Doc<"players">["timeline"];
  guess?: RoundGuess;
  phase: RoundPhase;
  placement?: RoundPlacement;
  placementPreview?: RoundPlacementPreview;
  resolution?: RoundResolution;
  roundNumber: number;
  startedAt: number;
  track: {
    trackId: Id<"tracks"> | Id<"rounds">;
    title?: string;
    artist?: string;
    year?: number;
    youtubeVideoId?: string;
  };
  turnPlayerId: Id<"players">;
}

export interface GameState {
  bettingWindowSeconds: number | undefined;
  currentRound: CurrentRound | null;
  game: Doc<"games"> | null;
  isGameFinished: boolean;
  isMyTurn: boolean;
  lobby: Omit<Doc<"lobbies">, "hostSessionId"> | null;
  me: Omit<Doc<"players">, "sessionId"> | null;
  phase: RoundPhase;
  players: Omit<Doc<"players">, "sessionId">[];
  revealedTracks: RevealedTrack[];
  selectedPlayerForTimeline: Omit<Doc<"players">, "sessionId"> | null;
  showLiveBets: boolean;
  track: TrackInfo | null;
  turnPlayer: Omit<Doc<"players">, "sessionId"> | null;
  timeline: Doc<"players">["timeline"];
  turnSeconds: number | undefined;
}

export interface GameActions {
  handleModalClose: () => void;
  setSelectedPlayerForTimeline: (player: Omit<Doc<"players">, "sessionId"> | null) => void;
}

export interface GameMeta {
  code: string;
  lobbyId: Id<"lobbies">;
  sessionId: string | null;
}

export interface GameContextValue {
  actions: GameActions;
  meta: GameMeta;
  state: GameState;
}

export const GameContext = createContext<GameContextValue | null>(null);
export const PlacementStatus = createContext<((committing: boolean) => void) | null>(null);

export function useGame(): GameContextValue {
  const context = useContext(GameContext);
  if (!context) {
    throw new Error("useGame must be used within a GameProvider");
  }
  return context;
}

/** Round-derived values the provider computes from its raw props. */
export interface DerivedRoundState {
  selectedPlayerForTimeline: GameState["selectedPlayerForTimeline"];
  isGameFinished: boolean;
  isMyTurn: boolean;
  phase: RoundPhase;
  track: TrackInfo | null;
  turnPlayer: Omit<Doc<"players">, "sessionId"> | null;
}

/**
 * Pure derivation of round state so it can be unit-tested independently of
 * rendering.
 */
export function deriveRoundState(args: {
  selected?: string;
  currentRound: CurrentRound | null;
  game: Doc<"games"> | null;
  me: Omit<Doc<"players">, "sessionId"> | null;
  players: Omit<Doc<"players">, "sessionId">[];
}): DerivedRoundState {
  const { currentRound, game, me, players } = args;

  const {
    turn,
    selected,
    phase,
    mine: isMyTurn,
    finished,
  } = project({
    turn: currentRound?.turnPlayerId,
    viewer: me?._id,
    selected: args.selected,
    seats: players.map((p) => p._id),
    status: game?.status,
    phase: currentRound?.phase,
  });
  const turnPlayer = turn === null ? null : (players[turn] ?? null);
  const track: TrackInfo | null = currentRound?.track
    ? {
        _id: currentRound.track.trackId,
        artist: currentRound.track.artist,
        title: currentRound.track.title,
        year: currentRound.track.year,
        youtubeVideoId: currentRound.track.youtubeVideoId,
      }
    : null;

  return {
    selectedPlayerForTimeline: selected === null ? null : (players[selected] ?? null),
    isGameFinished: finished,
    isMyTurn,
    phase,
    track,
    turnPlayer,
  };
}
