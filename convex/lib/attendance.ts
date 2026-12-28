import { Presence } from "@convex-dev/presence";
import { type Infer, v } from "convex/values";
import { components } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export const presence = new Presence(components.presence);
// Each component user has exactly one room. Neither a long session history
// nor members who left the room can displace a seat from a bounded lookup.
export const presenceKey = (roomId: Id<"lobbies">, sessionId: string) =>
  JSON.stringify([roomId, sessionId]);

export async function observe(ctx: MutationCtx, lobbyId: Id<"lobbies">, id: string) {
  const entries = await presence.listUser(ctx, presenceKey(lobbyId, id), false, 1);
  return { id, entries: entries.filter((e) => e.roomId === lobbyId) };
}

export async function attendance(
  ctx: MutationCtx,
  players: Doc<"players">[],
  host?: Awaited<ReturnType<typeof observe>>,
) {
  const candidates = await Promise.all(
    players.map((p) =>
      host?.id === p.sessionId ? Promise.resolve(host) : observe(ctx, p.lobbyId, p.sessionId),
    ),
  );
  const seats = players.map((p, i) => ({
    id: p._id,
    host: p.isHost,
    away: p.away,
    online: candidates[i].entries[0]?.online,
  }));
  return { candidates, seats };
}

export function charges(bets: Doc<"roundBets">[]) {
  return bets.map(({ _id, playerId, lockedIn, declinedToBet }) => ({
    betId: _id,
    playerId,
    lockedIn,
    declinedToBet,
  }));
}

export const absences = v.object({
  away: v.array(v.id("players")),
  passes: v.array(
    v.object({
      betId: v.union(v.id("roundBets"), v.null()),
      playerId: v.id("players"),
      declinedToBet: v.literal(true),
      lockedIn: v.literal(false),
      proposedIndex: v.number(),
      status: v.literal("pending"),
    }),
  ),
});

export async function saveAbsences(
  ctx: MutationCtx,
  roundId: Id<"rounds"> | undefined,
  changes: Infer<typeof absences>,
) {
  await Promise.all(changes.away.map((id) => ctx.db.patch(id, { away: true })));
  await Promise.all(
    changes.passes.map(async ({ betId, ...bet }) => {
      if (!roundId) throw new Error("Missing round for decline");
      const pass = { ...bet, placedAt: Date.now(), roundId };
      if (betId) await ctx.db.patch(betId, pass);
      else await ctx.db.insert("roundBets", pass);
    }),
  );
}
