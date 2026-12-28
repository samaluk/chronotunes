import { importBatch } from "./lib/track_validation";
import { DEFAULT_SETTINGS } from "./lib/lobby_settings";
import { internalMutation } from "./_generated/server";
import { DEMO_CATALOG } from "./lib/demo_catalog";

export const seed = internalMutation({
  args: {},
  handler: async (ctx) => {
    const code = "TEST01";
    const { trackIds } = await importBatch(
      ctx,
      { import: { items: [...DEMO_CATALOG], mode: "seed" } },
      "seed",
      code,
    );

    const lobbyId = await ctx.db.insert("lobbies", {
      code,
      hostSessionId: "host-session",
      settings: DEFAULT_SETTINGS,
      status: "lobby",
    });

    const hostPlayerId = await ctx.db.insert("players", {
      coins: DEFAULT_SETTINGS.startingCoins,
      createdAt: Date.now(),
      displayName: "Host Player",
      isHost: true,
      lobbyId,
      sessionId: "host-session",
      timeline: [],
      timelineSize: 0,
    });

    return {
      hostPlayerId,
      lobbyCode: code,
      lobbyId,
      message: "Database seeded successfully",
      trackCount: trackIds.length,
      tracks: DEMO_CATALOG.map((track, index) => ({ ...track, id: trackIds[index] })),
    };
  },
});
