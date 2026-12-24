import { v } from "convex/values";

import { confirmationMutation, previewSlot, slotArgs } from "./lib/game_moves";
import { mutationWithSession, queryWithSession } from "./lib/sessions";
import { withWholeYear } from "./lib/track_validation";

export const getCurrent = queryWithSession({
  args: { lobbyId: v.id("lobbies") },
  handler: async (ctx, args) => {
    const { lobbyId } = args;

    const lobby = await ctx.db.get(lobbyId);

    if (!lobby?.activeGameId) {
      return null;
    }

    const game = await ctx.db.get(lobby.activeGameId);

    if (!game?.currentRoundId) {
      return null;
    }

    const round = await ctx.db.get(game.currentRoundId);

    if (!round) {
      return null;
    }

    const canSeeTrack = round.phase === "resolved";

    const track = await ctx.db.get(round.trackId);

    if (!track) {
      return null;
    }

    const trackInfo = canSeeTrack
      ? {
          artist: track.artist,
          title: track.title,
          trackId: track._id,
          year: withWholeYear(track).year,
          youtubeVideoId: track.externalIds.youtubeVideoId ?? undefined,
        }
      : {
          trackId: track._id,
          youtubeVideoId: track.externalIds.youtubeVideoId ?? undefined,
        };

    return {
      _creationTime: round._creationTime,
      _id: round._id,
      gameId: round.gameId,
      guess: round.guess,
      phase: round.phase,
      placement: round.placement,
      placementPreview: round.placementPreview,
      resolution: round.resolution,
      roundNumber: round.roundNumber,
      startedAt: round.startedAt,
      track: trackInfo,
      turnPlayerId: round.turnPlayerId,
    };
  },
});

export const setPlacementPreview = mutationWithSession({
  args: { ...slotArgs, initializeOnly: v.optional(v.boolean()) },
  handler: async (ctx, args) =>
    await previewSlot(ctx, args, (playerId, index) => ({
      previewPlacement: { index, initializeOnly: args.initializeOnly, playerId },
    })),
});

export const submitPlacement = confirmationMutation((submitPlacement) => ({ submitPlacement }));

export const declineBet = confirmationMutation((declineBet) => ({ declineBet }));
