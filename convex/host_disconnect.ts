import { Presence } from "@convex-dev/presence";
import { validate } from "convex-helpers/validators";
import { v } from "convex/values";

import { components } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { getLobbyPlayers } from "./lib/game_context";
import { randomSeed } from "./lib/track_selection";
import { decide } from "../engine/bridge/wasm";
import { promote } from "./lobbies";

const presence = new Presence(components.presence);
const recovery = v.object({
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

export async function reconcile(
  ctx: MutationCtx,
  lobby: Doc<"lobbies">,
  now: number,
  transfer: boolean,
) {
  const players = transfer ? await getLobbyPlayers(ctx, lobby._id) : [];
  const sessions = transfer ? players.map((p) => p.sessionId) : [lobby.hostSessionId];
  const candidates = await Promise.all(
    sessions.map(async (id) => ({
      id,
      entries: await presence.listUser(ctx, id, false),
    })),
  );
  const plan = decide({
    presence: {
      input: {
        room: lobby._id,
        now,
        transfer,
        host: lobby.hostSessionId,
        deadline: lobby.hostTransferDeadline,
        candidates,
        seed: randomSeed(),
      },
    },
  });
  if (!validate(recovery, plan)) throw new Error("Invalid recovery plan");
  const successor = players.find((p) => p.sessionId === plan.successor);
  if (successor) {
    const previous = players.find((p) => p.isHost);
    if (previous) await ctx.db.patch(previous._id, { isHost: false });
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
      const lobbies = await ctx.db
        .query("lobbies")
        .filter((q) => {
          const live = q.or(q.eq(q.field("status"), "lobby"), q.eq(q.field("status"), "in_game"));
          return transfer
            ? q.and(
                live,
                q.neq(q.field("hostTransferDeadline"), undefined),
                q.lt(q.field("hostTransferDeadline"), now),
              )
            : live;
        })
        .collect();
      await Promise.all(lobbies.map((lobby) => reconcile(ctx, lobby, now, transfer)));
      return null;
    },
  });
}

export const checkHostDisconnect = checkPresence(false);
export const checkHostTransfer = checkPresence(true);
