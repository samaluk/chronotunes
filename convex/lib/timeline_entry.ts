import { v } from "convex/values";

// Timeline entry for player's timeline (embedded array)
export const timelineEntry = v.object({
  earnedAtRoundNumber: v.number(),
  earnedBy: v.union(v.literal("placement"), v.literal("bet"), v.literal("initial")),
  trackId: v.id("tracks"),
  year: v.number(),
});
