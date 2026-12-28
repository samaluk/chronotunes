import { absences, attendance, charges, observe, saveAbsences } from "./lib/attendance";
import { validate } from "convex-helpers/validators";
import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { getLobbyPlayers, roundWagers } from "./lib/game_context";
import { randomSeed } from "./lib/track_selection";
import { decide } from "../engine/bridge/wasm";
import { handover } from "./lib/lobby_settings";
import { applyHandover } from "./lobbies";

const recovery = v.object({
  roster: v.boolean(),
  turn: v.union(v.id("players"), v.null()),
  absences,
  ...handover.fields,
  successor: v.union(v.string(), v.null()),
});

async function readRoster(
  ctx: MutationCtx,
  lobby: Doc<"lobbies">,
  host: Awaited<ReturnType<typeof observe>>,
) {
  const [players, game] = await Promise.all([
    getLobbyPlayers(ctx, lobby._id),
    lobby.status === "in_game" && lobby.activeGameId ? ctx.db.get(lobby.activeGameId) : null,
  ]);
  const round = game?.currentRoundId ? await ctx.db.get(game.currentRoundId) : null;
  const [{ candidates, seats }, bets] = await Promise.all([
    attendance(ctx, players, host),
    round?.phase === "betting" ? roundWagers(ctx, round._id) : [],
  ]);
  return { candidates, seats, players, round, bets, order: game?.turnOrder };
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
  const { candidates, seats, players, round, bets, order } = await readRoster(ctx, lobby, host);
  const previous = players.find((p) => p.sessionId === lobby.hostSessionId);
  const plan = recoveryPlan({
    ...input,
    transfer: true,
    candidates: candidates.map(({ entries }, i) => ({ id: players[i]._id, entries })),
    host: previous?._id ?? host.id,
    order,
    seats,
    turn: round?.turnPlayerId,
    phase: round?.phase,
    wagers: charges(bets),
  });
  const successor = players.find((p) => p._id === plan.successor);
  if (successor) {
    if (previous) await ctx.db.patch(previous._id, { isHost: false });
    await saveAbsences(ctx, round?._id, plan.absences);
    if (round && plan.turn) {
      await ctx.db.patch(round.gameId, { turnPlayerId: plan.turn });
      await ctx.db.patch(round._id, { turnPlayerId: plan.turn, placementPreview: undefined });
    }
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
