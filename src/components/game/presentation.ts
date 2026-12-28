import { useEffect } from "react";
import { usePlan } from "@/components/blood/use-plan";
import { decide } from "../../../engine/bridge/wasm";
import type { CurrentRound, GameState } from "./game-context";

export type RoundContext = Pick<GameState, "currentRound" | "game" | "me">;

function scope(lobby: string, { currentRound, game, me }: RoundContext) {
  return {
    lobby,
    game: game?._id,
    round: currentRound?._id,
    viewer: me?._id,
    turn: currentRound?.turnPlayerId,
    phase: currentRound?.phase,
    status: game?.status,
    roundGame: currentRound?.gameId,
  };
}

export function useResultDialog(lobby: string, state: RoundContext) {
  const { result, token, send } = usePlan("resultDialog", scope(lobby, state));
  const { delay, open, shown } = result;
  useEffect(() => {
    if (typeof delay !== "number") return;
    const timer = window.setTimeout(() => send({ event: "elapsed", token }), delay);
    return () => window.clearTimeout(timer);
  }, [delay, token, send]);
  if (
    typeof open !== "boolean" ||
    typeof shown !== "boolean" ||
    (delay !== null && typeof delay !== "number")
  )
    throw new Error("Invalid result dialog");
  return { open, shown, close: () => send({ event: "close", token }) };
}

export function useSelection(lobby: string, state: RoundContext, players: GameState["players"]) {
  const { result, token, send } = usePlan("selection", {
    scope: scope(lobby, state),
    seats: players.map((player) => player._id),
  });
  const selected = result["selected"];
  if (selected !== null && typeof selected !== "string") throw new Error("Invalid timeline player");
  return { selected: selected ?? undefined, select: (player?: string) => send({ token, player }) };
}

export function turnTimeline(players: GameState["players"], round?: CurrentRound | null) {
  const archive = round?.departedTimeline;
  const index = decide({
    turnTimeline: {
      turn: round?.turnPlayerId,
      seats: players.map((player) => player._id),
      archive: Boolean(archive),
    },
  });
  if (index === null) return [];
  if (typeof index !== "number") throw new Error("Invalid timeline index");
  const timeline = [...players.map((player) => player.timeline), archive][index];
  if (!timeline) throw new Error("Missing timeline source");
  return timeline;
}
