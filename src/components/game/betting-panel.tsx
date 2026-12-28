"use client";
import { storedSlot } from "../../../engine/bridge/slots";
import { useSessionMutation } from "convex-helpers/react/sessions";
import { useQuery } from "convex/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { controls, useView } from "@/components/blood/view";
import { useShortcuts } from "@/components/blood/use-shortcuts";
import { toast } from "@/components/ui/toast-queue";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { runSafely } from "@/lib/run-safely";
import type { Player, RevealedTrack, TimelineEntry, TrackInfo } from "./betting-types";
import { useForbiddenSlotShake } from "./use-forbidden-slot-shake";
import { useResumeRound } from "./use-resume-round";
import { usePreviewDiscarded } from "./use-preview-discarded";

export interface BettingPanelProps {
  lobbyId: Id<"lobbies">;
  me: Player | null;
  players?: Player[];
  revealedTracks: RevealedTrack[];
  roundId: Id<"rounds">;
  track: TrackInfo | null;
  turnPlayerId?: Id<"players"> | null;
  turnPlayerPlacementIndex?: number | null;
  turnPlayerTimeline: TimelineEntry[];
}

function seat(player: Player) {
  const { _id, displayName, isHost, coins } = player;
  return { _id, displayName, isHost, coins: Math.floor(coins) };
}
export function BettingPanel(props: Readonly<BettingPanelProps>) {
  const { lobbyId, roundId, me } = props;
  const render = useView();
  const t = useTranslations("betting");
  const bets = useQuery(api.bets.listForRound, { lobbyId }) ?? [];
  const resume = useResumeRound(lobbyId);
  const preview = useSessionMutation(api.bets.preview);
  const lock = useSessionMutation(api.bets.lockIn);
  const cancel = useSessionMutation(api.bets.cancel);
  const decline = useSessionMutation(api.rounds.declineBet);
  const resolve = useSessionMutation(api.games.resolveRound);
  const [busy, setBusy] = useState("");
  const [local, setLocal] = useState<{
    index: number;
    server: number | null;
    round: string;
  } | null>(null);
  const { shakeSlotIndex, triggerForbiddenSlot } = useForbiddenSlotShake();
  const input = {
    me: me && seat(me),
    players: (props.players ?? []).map(seat),
    turn: props.turnPlayerId,
    placement:
      props.turnPlayerPlacementIndex == null ? null : storedSlot(props.turnPlayerPlacementIndex),
    timeline: props.turnPlayerTimeline,
    known: props.revealedTracks,
    bets: bets.map((bet) => ({
      ...bet,
      proposedIndex: storedSlot(bet.proposedIndex),
    })),
    optimistic: local,
    round: roundId,
    busy,
    shake: shakeSlotIndex,
    notice: false,
    loaded: Boolean(props.track),
  };
  const snapshot = controls({ betting: { input } });
  if (local && !snapshot.retain) setLocal(null);
  const notice = usePreviewDiscarded(snapshot.discarded);
  const view = notice ? controls({ betting: { input: { ...input, notice } } }) : snapshot;
  const expected = view.selected ?? view.server;
  const expectedIndex =
    expected === Number.MAX_SAFE_INTEGER
      ? bets.find((b) => b.playerId === me?._id)?.proposedIndex
      : expected;
  const selection = { lobbyId, roundId, expectedIndex };
  const dispatch = async (action: string, index: number) => {
    if (action === "shake") {
      triggerForbiddenSlot(index);
      toast.error(t("turnPlayerSlotBlocked"), { id: "turn-player-slot-blocked" });
      return;
    }
    if (busy) return;
    const commands = new Map<string, () => Promise<unknown>>([
      ["preview", () => preview({ lobbyId, roundId, proposedIndex: index })],
      ["lock", () => lock(selection)],
      ["cancel", () => cancel(selection)],
      ["decline", () => decline(selection)],
      ["resume", () => resume(roundId, "betting")],
      ["resolve", () => resolve({ lobbyId, roundId })],
    ]);
    const command = commands.get(action);
    if (!command) return;
    setBusy(action);
    if (action === "preview") setLocal({ index, server: view.server, round: roundId });
    const success = await runSafely(command, (error: unknown) => {
      console.error(error);
    });
    if (success !== (action === "preview")) setLocal(null);
    setBusy("");
  };
  const send = (action: string, index: number) => {
    void dispatch(action, index);
  };
  useShortcuts(view.keys, send);
  return render(view.tree, send);
}
