import { providers } from "./lib/providers";
import { decide } from "../engine/bridge/wasm";
import { v } from "convex/values";

import {
  createYouTubeApiPlaybackResolver,
  type PlaybackResolutionIssue,
  resolveCatalogPlaybackReferences,
  type PlaybackResolutionResult,
} from "./lib/playback_resolver";
import {
  type CatalogDerivationIssue,
  type CatalogDerivationResult,
  deriveCatalogTracks,
} from "./lib/spotify";
import { fetchSpotifyPlaylist, type SpotifyPlaylistFetchResult } from "./lib/spotify_fetcher";
import { catalogTrack, importBatch } from "./lib/track_validation";

import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";

/**
 * Replaces the entire ChronoTunes catalog with the provided tracks.
 *
 * This is an internal administrative mutation that cannot be called via the public API.
 * All tracks are strictly validated before any deletions take place, ensuring that malformed
 * batches do not corrupt or destroy the existing catalog.
 */
export const replaceCatalog = internalMutation({
  args: {
    source: v.optional(v.string()),
    tracks: v.array(catalogTrack),
  },
  handler: async (ctx, args) => {
    const { tracks, source = "spotify-playlist" } = args;

    const { deletedCount, importedCount, trackIds } = await importBatch(
      ctx,
      { import: { items: tracks, mode: "catalog" } },
      source,
    );
    return { deletedCount, importedCount, trackIds };
  },
});

export interface SpotifyImportReport {
  dryRun: boolean;
  duplicateCount: number;
  duplicates: CatalogDerivationIssue[];
  fetchSource: "api" | "embed";
  importedCount: number;
  malformed: CatalogDerivationIssue[];
  malformedCount: number;
  playlistId: string;
  playlistName?: string;
  replaceResult: {
    deletedCount: number;
    importedCount: number;
    trackIds: string[];
  } | null;
  resolvedCount: number;
  totalExamined: number;
  unavailable: CatalogDerivationIssue[];
  unavailableCount: number;
  unresolvedCount: number;
  unresolvedTracks: PlaybackResolutionIssue[];
  validCount: number;
}

function buildSpotifyImportReport(params: {
  derivation: CatalogDerivationResult;
  dryRun: boolean;
  fetchResult: SpotifyPlaylistFetchResult;
  replaceResult: { deletedCount: number; importedCount: number; trackIds: string[] } | null;
  playbackResolution: PlaybackResolutionResult;
}): SpotifyImportReport {
  const { derivation, dryRun, fetchResult, replaceResult, playbackResolution } = params;

  return {
    dryRun,
    duplicateCount: derivation.duplicateCount,
    duplicates: derivation.duplicates,
    fetchSource: fetchResult.source,
    importedCount: replaceResult?.importedCount ?? 0,
    malformed: derivation.malformed,
    malformedCount: derivation.malformedCount,
    playlistId: fetchResult.playlistId,
    playlistName: fetchResult.playlistName,
    replaceResult,
    resolvedCount: playbackResolution.resolvedCount,
    totalExamined: derivation.totalExamined,
    unavailable: derivation.unavailable,
    unavailableCount: derivation.unavailableCount,
    unresolvedCount: playbackResolution.unresolvedCount,
    unresolvedTracks: playbackResolution.unresolvedTracks,
    validCount: derivation.validCount,
  };
}

/**
 * Administrative action to fetch a Spotify playlist, derive validated metadata,
 * resolve external playback references, and optionally replace the catalog.
 *
 * Internal-only, callable via CLI (`convex run`) or deployment tooling.
 */
export const importSpotifyPlaylist = internalAction({
  args: {
    dryRun: v.optional(v.boolean()),
    playlistInput: v.string(),
    replaceExisting: v.optional(v.boolean()),
    spotifyClientId: v.optional(v.string()),
    spotifyClientSecret: v.optional(v.string()),
    spotifyToken: v.optional(v.string()),
    youtubeApiKey: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<SpotifyImportReport> => {
    const {
      playlistInput,
      replaceExisting = false,
      dryRun = false,
      spotifyClientId,
      spotifyClientSecret,
      spotifyToken,
      youtubeApiKey,
    } = args;

    const fetchResult = await fetchSpotifyPlaylist(playlistInput, {
      credentials: {
        clientId: spotifyClientId,
        clientSecret: spotifyClientSecret,
        token: spotifyToken,
      },
    });

    const derivation = deriveCatalogTracks(fetchResult.items);
    const { playback } = providers({ video: Boolean(youtubeApiKey?.trim()) });
    const playbackResolver =
      playback === "youtube"
        ? createYouTubeApiPlaybackResolver(youtubeApiKey ?? "")
        : async () => null;

    const playbackResolution = await resolveCatalogPlaybackReferences(
      derivation.validTracks,
      playbackResolver,
    );

    let replaceResult = null;
    if (
      decide({
        replace: {
          dry: dryRun,
          replace: replaceExisting,
          resolved: playbackResolution.resolvedCount,
        },
      }) === true
    ) {
      replaceResult = await ctx.runMutation(internal.catalog_admin.replaceCatalog, {
        source: `spotify:${fetchResult.playlistId}`,
        tracks: playbackResolution.resolvedTracks.map((t) => ({
          artist: t.artist,
          durationMs: t.durationMs,
          spotifyTrackId: t.spotifyTrackId,
          title: t.title,
          year: t.year,
          youtubeVideoId: t.youtubeVideoId,
        })),
      });
    }

    return buildSpotifyImportReport({
      derivation,
      dryRun,
      fetchResult,
      replaceResult,
      playbackResolution,
    });
  },
});
