import { Presence } from "@convex-dev/presence";
import { validate } from "convex-helpers/validators";
import { type Infer, v } from "convex/values";

import { components } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { findCurrentRound, getLobbyPlayers } from "./lib/game_context";
import { randomSeed } from "./lib/track_selection";
import { decide } from "../engine/bridge/wasm";
import { promote } from "./lobbies";

const presence = new Presence(components.presence);
// Each component user has exactly one room. Neither a long session history
// nor members who left the room can displace the host from a bounded lookup.
export const presenceKey = (roomId: Id<"lobbies">, sessionId: string) =>
  JSON.stringify([roomId, sessionId]);

const recovery = v.object({
  away: v.boolean(),
  reassign: v.boolean(),
  pass: v.union(
    v.null(),
    v.object({
      betId: v.null(),
      playerId: v.id("players"),
      declinedToBet: v.literal(true),
      lockedIn: v.literal(false),
      proposedIndex: v.number(),
      status: v.literal("pending"),
    }),
  ),
  deadline: v.union(v.number(), v.null()),
  successor: v.union(v.string(), v.null()),
  transition: v.union(
    v.null(),
    v.object({
      before: v.union(v.literal("active"), v.literal("paused")),
      after: v.union(v.literal("active"), v.literal("paused")),
    }),
  ),
});

async function readPresence(ctx: MutationCtx, lobby: Doc<"lobbies">, transfer: boolean) {
  const [players, round] = await Promise.all([
    transfer ? getLobbyPlayers(ctx, lobby._id) : [],
    transfer && lobby.status === "in_game" ? findCurrentRound(ctx, lobby) : null,
  ]);
  const sessions = transfer ? players.map((p) => p.sessionId) : [lobby.hostSessionId];
  const candidates = await Promise.all(
    sessions.map(async (id) => ({
      id,
      entries: await presence.listUser(ctx, presenceKey(lobby._id, id), false, 1),
    })),
  );
  const previous = players.find((p) => p.sessionId === lobby.hostSessionId);
  const wager =
    round && previous
      ? await ctx.db
          .query("roundBets")
          .withIndex("by_round_and_player", (q) =>
            q.eq("roundId", round._id).eq("playerId", previous._id),
          )
          .unique()
      : null;
  return { candidates, players, previous, round, wager };
}

async function applyRoundRecovery(
  ctx: MutationCtx,
  round: Doc<"rounds">,
  wager: Doc<"roundBets"> | null,
  successor: Id<"players">,
  plan: Infer<typeof recovery>,
  now: number,
) {
  if (plan.reassign) {
    await ctx.db.patch(round.gameId, { turnPlayerId: successor });
    await ctx.db.patch(round._id, { turnPlayerId: successor, placementPreview: undefined });
  }
  if (plan.pass) {
    const { declinedToBet, lockedIn, proposedIndex, status, playerId } = plan.pass;
    const pass = {
      declinedToBet,
      lockedIn,
      proposedIndex,
      status,
      playerId,
      placedAt: now,
      roundId: round._id,
    };
    if (wager) await ctx.db.patch(wager._id, pass);
    else await ctx.db.insert("roundBets", pass);
  }
}

export async function reconcile(
  ctx: MutationCtx,
  lobby: Doc<"lobbies">,
  now: number,
  transfer: boolean,
) {
  const { candidates, players, previous, round, wager } = await readPresence(ctx, lobby, transfer);
  const plan = decide({
    presence: {
      input: {
        now,
        transfer,
        host: lobby.hostSessionId,
        deadline: lobby.hostTransferDeadline,
        room: lobby._id,
        status: lobby.status,
        candidates,
        former: previous?._id,
        turn: round?.turnPlayerId,
        phase: round?.phase,
        wager: wager && { lockedIn: wager.lockedIn, declinedToBet: wager.declinedToBet },
        seed: randomSeed(),
      },
    },
  });
  if (!validate(recovery, plan)) throw new Error("Invalid recovery plan");
  const successor = players.find((p) => p.sessionId === plan.successor);
  if (successor) {
    if (previous) await ctx.db.patch(previous._id, { isHost: false, away: plan.away });
    if (round) await applyRoundRecovery(ctx, round, wager, successor._id, plan, now);
    await promote(ctx, lobby, successor);
    return;
  }
  const deadline = plan.deadline ?? undefined;
  if (deadline !== lobby.hostTransferDeadline)
    await ctx.db.patch(lobby._id, { hostTransferDeadline: deadline });
  if (plan.transition && lobby.activeGameId) {
    const game = await ctx.db.get(lobby.activeGameId);
    if (game?.status === plan.transition.before)
      await ctx.db.patch(game._id, { status: plan.transition.after });
  }
}

function checkPresence(transfer: boolean) {
  return internalMutation({
    args: {},
    returns: v.null(),
    handler: async (ctx) => {
      const now = Date.now();
      const rooms = ctx.db.query("lobbies");
      const lobbies = await (
        transfer
          ? rooms.filter((q) =>
              q.and(
                q.neq(q.field("hostTransferDeadline"), undefined),
                q.lt(q.field("hostTransferDeadline"), now),
              ),
            )
          : rooms
      ).collect();
      await Promise.all(lobbies.map((lobby) => reconcile(ctx, lobby, now, transfer)));
      return null;
    },
  });
}

export const checkHostDisconnect = checkPresence(false);
export const checkHostTransfer = checkPresence(true);
