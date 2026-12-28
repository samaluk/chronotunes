import { presence, presenceKey } from "./lib/attendance";
import { ConvexError, v } from "convex/values";

import { reconcile } from "./host_disconnect";
import { mutation } from "./_generated/server";

export const sendHeartbeat = mutation({
  args: {
    interval: v.optional(v.number()),
    roomId: v.id("lobbies"),
    sessionId: v.string(),
    userId: v.optional(v.string()),
    connection: v.optional(v.string()),
  },
  handler: async (ctx, { roomId, sessionId, connection }) => {
    const [member, lobby] = await Promise.all([
      ctx.db
        .query("players")
        .withIndex("by_lobby_and_session", (q) =>
          q.eq("lobbyId", roomId).eq("sessionId", sessionId),
        )
        .first(),
      ctx.db.get(roomId),
    ]);
    if (!member) throw new ConvexError("You are not in this lobby");
    const { sessionToken } = await presence.heartbeat(
      ctx,
      roomId,
      presenceKey(roomId, member.sessionId),
      JSON.stringify([member._id, connection]),
      15_000,
    );
    // A returning player keeps the same seat, timeline and charged bets.
    if (member.away) await ctx.db.patch(member._id, { away: undefined });
    // Evaluate only occupied rooms. A normal host heartbeat needs no roster or presence query.
    if (lobby && (!member.isHost || lobby.hostTransferDeadline !== undefined)) {
      await reconcile(ctx, lobby, Date.now());
    }
    return { sessionToken };
  },
});

export const disconnectPresence = mutation({
  args: { sessionToken: v.string() },
  handler: async (ctx, { sessionToken }) => await presence.disconnect(ctx, sessionToken),
});
