import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { getLobbyPlayers } from "./lib/game_context";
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

    const players = await getLobbyPlayers(ctx, lobbyId);

    return players.map((player) => {
      const {
        _id,
        _creationTime,
        lobbyId: room,
        createdAt,
        displayName,
        isHost,
        timeline,
        timelineSize,
        coins,
      } = withTimelineYears(player);
      return {
        _id,
        _creationTime,
        lobbyId: room,
        createdAt,
        displayName,
        isHost,
        timeline,
        timelineSize,
        coins,
      };
    });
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
