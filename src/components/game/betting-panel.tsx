"use client";
import { useSessionMutation } from "convex-helpers/react/sessions";
import { useQuery } from "convex/react";
import { useView } from "@/components/blood/view";
import { useShortcuts } from "@/components/blood/use-shortcuts";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Player, RevealedTrack, TimelineEntry, TrackInfo } from "./betting-types";
import { useRoundActions } from "./use-round-actions";

export interface BettingPanelProps {
  lobbyId: Id<"lobbies">;
  showLiveBets?: boolean;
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
  return { _id, displayName, isHost, coins };
}
export function BettingPanel(props: Readonly<BettingPanelProps>) {
  const { lobbyId, roundId, me } = props;
  const render = useView();
  const saved = useQuery(api.bets.listForRound, { lobbyId });
  const bets = saved ?? [];
  const resume = useSessionMutation(api.lobbies.resumeRound);
  const preview = useSessionMutation(api.bets.preview);
  const lock = useSessionMutation(api.bets.lockIn);
  const cancel = useSessionMutation(api.bets.cancel);
  const decline = useSessionMutation(api.rounds.declineBet);
  const resolve = useSessionMutation(api.games.resolveRound);
  const move = { lobbyId, roundId };
  const { ui, dispatch, lookup } = useRoundActions(
    {
      betting: {
        me: me && seat(me),
        players: (props.players ?? []).map(seat),
        turn: props.turnPlayerId,
        placement: props.turnPlayerPlacementIndex,
        timeline: props.turnPlayerTimeline,
        known: props.revealedTracks,
        bets,
        round: roundId,
        busy: "",
        notice: false,
        loaded: Boolean(props.track) && saved !== undefined,
        live: props.showLiveBets,
      },
      scope: {
        lobby: lobbyId,
        round: roundId,
        viewer: me?._id,
        host: me?.isHost ?? false,
        turn: props.turnPlayerId,
        phase: "betting",
      },
    },
    {
      preview: ({ index }) => {
        if (index === null) throw new Error("Missing bet slot");
        return preview({ ...move, proposedIndex: index });
      },
      lock: ({ index }) => lock({ ...move, expectedIndex: index }),
      cancel: ({ row, index }) =>
        cancel({ ...move, expectedIndex: row === null ? index : bets[row].proposedIndex }),
      decline: ({ row, index }) =>
        decline({ ...move, expectedIndex: row === null ? index : bets[row].proposedIndex }),
      resolve: () => resolve(move),
      resume: () => resume({ ...move, phase: "betting" }),
    },
  );
  useShortcuts(lookup, dispatch);
  return render(ui.tree, dispatch);
}
