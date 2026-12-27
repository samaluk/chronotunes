import { Presence } from "@convex-dev/presence";
import { ConvexError, v } from "convex/values";

import { components } from "./_generated/api";
import { presenceKey, reconcile } from "./host_disconnect";
import { mutation } from "./_generated/server";

const presenceComponent = new Presence(components.presence);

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
    const { sessionToken } = await presenceComponent.heartbeat(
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
      const now = Date.now();
      await reconcile(
        ctx,
        lobby,
        now,
        lobby.hostTransferDeadline !== undefined && lobby.hostTransferDeadline < now,
      );
    }
    return { sessionToken };
  },
});

export const disconnectPresence = mutation({
  args: { sessionToken: v.string() },
  handler: async (ctx, { sessionToken }) => await presenceComponent.disconnect(ctx, sessionToken),
});
