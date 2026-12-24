import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { queryWithSession } from "./lib/sessions";
import { withWholeYear } from "./lib/track_validation";

const withTimelineYears = (player: Doc<"players">): Doc<"players"> => ({
  ...player,
  timeline: player.timeline.map(withWholeYear),
});

export const list = query({
  args: { lobbyId: v.id("lobbies") },
  handler: async (ctx, args) => {
    const { lobbyId } = args;

    const players = await ctx.db
      .query("players")
      .filter((q) => q.eq(q.field("lobbyId"), lobbyId))
      .collect();

    return players.map(withTimelineYears);
  },
});

export const getMe = queryWithSession({
  args: { lobbyId: v.id("lobbies") },
  handler: async (ctx, args) => {
    const { lobbyId } = args;
    const { sessionId } = ctx;

    const player = await ctx.db
      .query("players")
      .withIndex("by_lobby_and_session", (q) => q.eq("lobbyId", lobbyId).eq("sessionId", sessionId))
      .unique();

    return player && withTimelineYears(player);
  },
});
