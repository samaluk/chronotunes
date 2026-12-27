import { Presence } from "@convex-dev/presence";
import { ConvexError, v } from "convex/values";

import { components } from "./_generated/api";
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
    const member = await ctx.db
      .query("players")
      .withIndex("by_lobby_and_session", (q) => q.eq("lobbyId", roomId).eq("sessionId", sessionId))
      .first();
    if (!member) throw new ConvexError("You are not in this lobby");
    return await presenceComponent.heartbeat(
      ctx,
      roomId,
      member.sessionId,
      JSON.stringify([roomId, sessionId, connection]),
      15_000,
    );
  },
});

export const disconnectPresence = mutation({
  args: { sessionToken: v.string() },
  handler: async (ctx, { sessionToken }) => await presenceComponent.disconnect(ctx, sessionToken),
});
