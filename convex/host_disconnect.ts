import { Presence } from "@convex-dev/presence";
import { validate } from "convex-helpers/validators";
import { type Infer, v } from "convex/values";

import { components } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { findCurrentRound, getLobbyPlayers } from "./lib/game_context";
import { randomSeed } from "./lib/track_selection";
import { decide } from "../engine/bridge/wasm";
import { handover } from "./lib/lobby_settings";
import { applyHandover } from "./lobbies";

const presence = new Presence(components.presence);
// Each component user has exactly one room. Neither a long session history
// nor members who left the room can displace the host from a bounded lookup.
export const presenceKey = (roomId: Id<"lobbies">, sessionId: string) =>
  JSON.stringify([roomId, sessionId]);

const recovery = v.object({
  roster: v.boolean(),
  away: v.boolean(),
  reassign: v.boolean(),
  placedAt: v.union(v.number(), v.null()),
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
  ...handover.fields,
  successor: v.union(v.string(), v.null()),
});

async function observe(ctx: MutationCtx, lobbyId: Id<"lobbies">, id: string) {
  return { id, entries: await presence.listUser(ctx, presenceKey(lobbyId, id), false, 1) };
}

async function readRoster(
  ctx: MutationCtx,
  lobby: Doc<"lobbies">,
  host: Awaited<ReturnType<typeof observe>>,
) {
  const [players, round] = await Promise.all([
    getLobbyPlayers(ctx, lobby._id),
    lobby.status === "in_game" ? findCurrentRound(ctx, lobby) : null,
  ]);
  const guests = await Promise.all(
    players
      .filter((player) => player.sessionId !== host.id)
      .map((player) => observe(ctx, lobby._id, player.sessionId)),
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
  return { candidates: [host, ...guests], players, previous, round, wager };
}

async function applyRoundRecovery(
  ctx: MutationCtx,
  round: Doc<"rounds">,
  wager: Doc<"roundBets"> | null,
  successor: Id<"players">,
  plan: Infer<typeof recovery>,
) {
  if (plan.reassign) {
    await ctx.db.patch(round.gameId, { turnPlayerId: successor });
    await ctx.db.patch(round._id, { turnPlayerId: successor, placementPreview: undefined });
  }
  if (plan.pass && plan.placedAt !== null) {
    const { declinedToBet, lockedIn, proposedIndex, status, playerId } = plan.pass;
    const pass = {
      declinedToBet,
      lockedIn,
      proposedIndex,
      status,
      playerId,
      placedAt: plan.placedAt,
      roundId: round._id,
    };
    if (wager) await ctx.db.patch(wager._id, pass);
    else await ctx.db.insert("roundBets", pass);
  }
}

function recoveryPlan(input: unknown) {
  const plan = decide({ presence: { input } });
  if (!validate(recovery, plan)) throw new Error("Invalid recovery plan");
  return plan;
}

export async function reconcile(
  ctx: MutationCtx,
  lobby: Doc<"lobbies">,
  now: number,
  check?: "disconnect" | "transfer",
) {
  const host = await observe(ctx, lobby._id, lobby.hostSessionId);
  // Only an observed disconnect needs the game's status before its first deadline.
  const game =
    lobby.activeGameId &&
    lobby.hostTransferDeadline === undefined &&
    host.entries[0]?.online === false
      ? await ctx.db.get(lobby.activeGameId)
      : null;
  const input = {
    now,
    check,
    host: host.id,
    deadline: lobby.hostTransferDeadline,
    room: lobby._id,
    status: lobby.status,
    game: game?.status,
    seed: randomSeed(),
  };
  const pending = recoveryPlan({ ...input, candidates: [host], transfer: false });
  if (!pending.roster) return applyHandover(ctx, lobby, pending);
  const { candidates, players, previous, round, wager } = await readRoster(ctx, lobby, host);
  const plan = recoveryPlan({
    ...input,
    transfer: true,
    candidates,
    former: previous?._id,
    turn: round?.turnPlayerId,
    phase: round?.phase,
    wager: wager && { lockedIn: wager.lockedIn, declinedToBet: wager.declinedToBet },
  });
  const successor = players.find((p) => p.sessionId === plan.successor);
  if (successor) {
    if (previous) await ctx.db.patch(previous._id, { isHost: false, away: plan.away });
    if (round) await applyRoundRecovery(ctx, round, wager, successor._id, plan);
  }
  await applyHandover(ctx, lobby, plan, successor);
}

function checkPresence(check: "disconnect" | "transfer") {
  return internalMutation({
    args: {},
    returns: v.null(),
    handler: async (ctx) => {
      const now = Date.now();
      const rooms = ctx.db.query("lobbies");
      const lobbies = await (
        check === "transfer"
          ? rooms.filter((q) =>
              q.or(
                q.and(
                  q.neq(q.field("hostTransferDeadline"), undefined),
                  q.lt(q.field("hostTransferDeadline"), now),
                ),
                // Independently paused games use the host's disconnect time.
                q.and(
                  q.eq(q.field("hostTransferDeadline"), undefined),
                  q.neq(q.field("activeGameId"), undefined),
                ),
              ),
            )
          : rooms
      ).collect();
      await Promise.all(lobbies.map((lobby) => reconcile(ctx, lobby, now, check)));
      return null;
    },
  });
}

export const checkHostDisconnect = checkPresence("disconnect");
export const checkHostTransfer = checkPresence("transfer");
