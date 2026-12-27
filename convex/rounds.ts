import { decide } from "../engine/bridge/wasm";
import { validate } from "convex-helpers/validators";
import { v } from "convex/values";

import { query } from "./_generated/server";
import { confirmationMutation, previewSlot, slotArgs } from "./lib/game_moves";
import { mutationWithSession } from "./lib/sessions";
import { withWholeYear } from "./lib/track_validation";

const publicTrack = v.object({
  trackId: v.union(v.id("tracks"), v.id("rounds")),
  youtubeVideoId: v.optional(v.string()),
  artist: v.optional(v.string()),
  title: v.optional(v.string()),
  year: v.optional(v.number()),
});

/**
 * Everyone in the lobby shares one cached result, so nothing here may depend on the caller. Clients
 * loaded before that still send a session.
 */
export const getCurrent = query({
  args: { lobbyId: v.id("lobbies"), sessionId: v.optional(v.string()) },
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

    const track = await ctx.db.get(round.trackId);

    if (!track) {
      return null;
    }

    const trackInfo = decide({
      publicTrack: {
        round: round._id,
        phase: round.phase,
        track: {
          artist: track.artist,
          title: track.title,
          trackId: track._id,
          year: withWholeYear(track).year,
          youtubeVideoId: track.externalIds.youtubeVideoId,
        },
      },
    });
    if (!validate(publicTrack, trackInfo)) throw new Error("Invalid public track");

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
