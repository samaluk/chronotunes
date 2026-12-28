import { ProviderError, providerRequest } from "./provider_http";
import { providers } from "./providers";
import { decide } from "../../engine/bridge/wasm";
import { validate } from "convex-helpers/validators";
import { type Infer, v } from "convex/values";
import { canonicalTrackKey, derivedTrack, type DerivedSpotifyTrack } from "./spotify";

export const playbackIssue = v.object({
  details: v.string(),
  reason: v.union(v.literal("no_video_found"), v.literal("resolver_error")),
  track: derivedTrack,
});
const references = v.object({
  totalExamined: v.number(),
  resolvedCount: v.number(),
  unresolvedCount: v.number(),
  resolvedTracks: v.array(
    v.object({ ...derivedTrack.fields, youtubeUrl: v.string(), youtubeVideoId: v.string() }),
  ),
  unresolvedTracks: v.array(playbackIssue),
});
export type PlaybackResolutionIssue = Infer<typeof playbackIssue>;
export type PlaybackResolutionResult = Infer<typeof references>;

export type PlaybackResolver = (track: {
  artist: string;
  spotifyTrackId?: string;
  title: string;
  year: number;
}) => Promise<string | null>;

/**
 * Resolves external playback references (YouTube video IDs) for derived Spotify tracks
 * through an explicit, testable pipeline step.
 *
 * Unresolved tracks are excluded from the resolved output so they do not corrupt the catalog
 * with unplayable entries.
 */
export async function resolveCatalogPlaybackReferences(
  tracks: DerivedSpotifyTrack[],
  resolver: PlaybackResolver,
  options: { concurrency?: number } = {},
): Promise<PlaybackResolutionResult> {
  const groups = decide({ chunks: { count: tracks.length, concurrency: options.concurrency } });
  if (!validate(v.array(v.array(v.number())), groups)) throw new Error("Invalid lookup schedule");
  const items = [];
  for (const group of groups) {
    const results = await Promise.all(
      group.map(async (index) => {
        const track = tracks[index];
        const { artist, spotifyTrackId, title, year } = track;
        try {
          const id = await resolver({ artist, spotifyTrackId, title, year });
          return { track, id, failed: false, limited: false };
        } catch (error) {
          return {
            track,
            failed: true,
            limited: error instanceof Error && error.message === "API rate limit exceeded",
            failure: error instanceof ProviderError ? error.failure : undefined,
          };
        }
      }),
    );
    items.push(...results);
  }
  const result = decide({ references: { items } });
  if (!validate(references, result)) throw new Error("Invalid playback resolution");
  return result;
}

/**
 * Creates a mock playback resolver from a lookup map for hermetic testing.
 * Supports lookup by Spotify track ID or canonical key "Title::Artist" (case-insensitive).
 */
export function createMockPlaybackResolver(
  mapping: Record<string, string | null>,
): PlaybackResolver {
  return async (track) => {
    if (track.spotifyTrackId && track.spotifyTrackId in mapping) {
      return mapping[track.spotifyTrackId] ?? null;
    }

    const key = canonicalTrackKey(track.title, track.artist);
    if (key in mapping) {
      return mapping[key] ?? null;
    }

    return null;
  };
}

export function createYouTubeApiPlaybackResolver(
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): PlaybackResolver {
  if (providers({ video: Boolean(apiKey.trim()) }).playback !== "youtube")
    throw new Error("YouTube API key is required to create YouTube API resolver");
  return async ({ artist, title }) => {
    const query = decide({ search: { artist, title } });
    if (typeof query !== "string") throw new ProviderError("youtube");
    const params = new URLSearchParams({
      key: apiKey.trim(),
      maxResults: "1",
      part: "snippet",
      q: query,
      type: "video",
    });
    const raw = await providerRequest(
      fetchFn,
      "youtube",
      `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
      {},
    );
    const id = decide({ videoId: { raw } });
    if (id !== null && typeof id !== "string") throw new ProviderError("youtube");
    return id;
  };
}
