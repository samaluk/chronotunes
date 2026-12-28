import { validate } from "convex-helpers/validators";
import { type Infer, v } from "convex/values";
import { providers } from "./lib/providers";
import { decide } from "../engine/bridge/wasm";
import {
  createYouTubeApiPlaybackResolver,
  playbackIssue,
  resolveCatalogPlaybackReferences,
} from "./lib/playback_resolver";
import { deriveCatalogTracks, issue } from "./lib/spotify";
import { fetchSpotifyPlaylist } from "./lib/spotify_fetcher";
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

const receipt = v.object({
  deletedCount: v.number(),
  importedCount: v.number(),
  trackIds: v.array(v.string()),
});
const write = v.object({ source: v.string(), tracks: v.array(catalogTrack) });
const report = v.object({
  dryRun: v.boolean(),
  duplicateCount: v.number(),
  duplicates: v.array(issue),
  fetchSource: v.union(v.literal("api"), v.literal("embed")),
  importedCount: v.number(),
  malformed: v.array(issue),
  malformedCount: v.number(),
  playlistId: v.string(),
  playlistName: v.optional(v.string()),
  replaceResult: v.union(v.null(), receipt),
  resolvedCount: v.number(),
  totalExamined: v.number(),
  unavailable: v.array(issue),
  unavailableCount: v.number(),
  unresolvedCount: v.number(),
  unresolvedTracks: v.array(playbackIssue),
  validCount: v.number(),
});
export type SpotifyImportReport = Infer<typeof report>;

const importArgs = v.object({
  dryRun: v.optional(v.boolean()),
  playlistInput: v.string(),
  replaceExisting: v.optional(v.boolean()),
  spotifyClientId: v.optional(v.string()),
  spotifyClientSecret: v.optional(v.string()),
  spotifyToken: v.optional(v.string()),
  youtubeApiKey: v.optional(v.string()),
});

export async function importPlaylist(
  args: Infer<typeof importArgs>,
  fetchFn: typeof fetch,
  persist: (batch: Infer<typeof write>) => Promise<Infer<typeof receipt>>,
): Promise<SpotifyImportReport> {
  const {
    dryRun: dry = false,
    replaceExisting = false,
    spotifyClientId,
    spotifyClientSecret,
    spotifyToken,
    youtubeApiKey,
  } = args;
  const replace = decide({ replace: { dry, replace: replaceExisting } });
  if (typeof replace !== "boolean") throw new Error("Invalid replacement policy");
  const {
    items,
    playlistId: id,
    playlistName: name,
    source,
  } = await fetchSpotifyPlaylist(args.playlistInput, {
    fetchFn,
    requireComplete: replace,
    credentials: {
      clientId: spotifyClientId,
      clientSecret: spotifyClientSecret,
      token: spotifyToken,
    },
  });
  const metadata = deriveCatalogTracks(items);
  const provider = providers({ video: Boolean(youtubeApiKey?.trim()) });
  const resolver =
    provider.playback === "youtube"
      ? createYouTubeApiPlaybackResolver(youtubeApiKey ?? "", fetchFn)
      : async () => null;
  const playback = await resolveCatalogPlaybackReferences(metadata.validTracks, resolver);
  const batch = decide({ catalogWrite: { id, replace, resolved: playback.resolvedTracks } });
  if (!validate(v.union(v.null(), write), batch)) throw new Error("Invalid catalog write");
  const result = batch ? await persist(batch) : null;
  const summary = decide({
    summary: { id, name, source, dry, metadata, playback, receipt: result },
  });
  if (!validate(report, summary)) throw new Error("Invalid import report");
  return summary;
}

export const importSpotifyPlaylist = internalAction({
  args: importArgs.fields,
  handler: async (ctx, args): Promise<SpotifyImportReport> =>
    await importPlaylist(
      args,
      fetch,
      async (batch) => await ctx.runMutation(internal.catalog_admin.replaceCatalog, batch),
    ),
});
