import { decide } from "../../engine/bridge/wasm";
import { validate } from "convex-helpers/validators";
import { type Infer, v } from "convex/values";
import { canonicalTrackKey, derivedTrack, type DerivedSpotifyTrack } from "./spotify";

const playbackIssue = v.object({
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
  const concurrency = Math.max(1, options.concurrency ?? 5);
  const items = [];
  for (let i = 0; i < tracks.length; i += concurrency) {
    const chunk = tracks.slice(i, i + concurrency);
    const results = await Promise.all(
      chunk.map(async (track) => {
        try {
          const { artist, spotifyTrackId, title, year } = track;
          const id = await resolver({ artist, spotifyTrackId, title, year });
          return { track, id, failed: false };
        } catch (error) {
          return {
            track,
            failed: true,
            message: error instanceof Error ? error.message : undefined,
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Creates an official YouTube Data API v3 resolver using an operator's API key.
 */
export function createYouTubeApiPlaybackResolver(
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): PlaybackResolver {
  if (!apiKey.trim()) {
    throw new Error("YouTube API key is required to create YouTube API resolver");
  }

  return async (track) => {
    const query = `${track.title} ${track.artist} official audio`;
    const params = new URLSearchParams({
      key: apiKey.trim(),
      maxResults: "1",
      part: "snippet",
      q: query,
      type: "video",
    });

    const response = await fetchFn(
      `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
    );

    if (!response.ok) {
      if (response.status === 429) {
        throw new Error("YouTube API rate limit exceeded (HTTP 429). Please wait before retrying.");
      }
      const errorText = await response.text();
      if (response.status === 403 && errorText.includes("quotaExceeded")) {
        throw new Error(
          "YouTube API daily quota exceeded. Quota resets daily at midnight Pacific Time.",
        );
      }
      throw new Error(`YouTube API request failed (${response.status}): ${errorText}`);
    }

    const rawData: unknown = await response.json();
    if (isRecord(rawData) && Array.isArray(rawData["items"])) {
      const firstItem: unknown = rawData["items"][0];
      if (
        isRecord(firstItem) &&
        isRecord(firstItem["id"]) &&
        typeof firstItem["id"]["videoId"] === "string"
      ) {
        return firstItem["id"]["videoId"];
      }
    }

    return null;
  };
}
