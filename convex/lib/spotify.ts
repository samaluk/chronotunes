import { validate } from "convex-helpers/validators";
import { type Infer, v } from "convex/values";
import { decide } from "../../engine/bridge/wasm";

export interface RawSpotifyArtist {
  id?: string | null;
  name?: string | null;
}

export interface RawSpotifyAlbum {
  name?: string | null;
  release_date?: string | null;
  release_date_precision?: string | null;
}

export interface RawSpotifyTrack {
  album?: RawSpotifyAlbum | null;
  artists?: RawSpotifyArtist[] | null;
  duration_ms?: number | null;
  id?: string | null;
  is_local?: boolean;
  is_playable?: boolean;
  name?: string | null;
  type?: string | null;
}

export interface RawSpotifyPlaylistItem {
  is_local?: boolean;
  track?: RawSpotifyTrack | null;
}

export const derivedTrack = v.object({
  artist: v.string(),
  durationMs: v.optional(v.number()),
  spotifyTrackId: v.string(),
  spotifyUrl: v.string(),
  title: v.string(),
  year: v.number(),
});

export const issue = v.object({
  artist: v.optional(v.string()),
  details: v.string(),
  index: v.number(),
  spotifyTrackId: v.optional(v.string()),
  title: v.optional(v.string()),
  reason: v.union(
    v.literal("missing_track_data"),
    v.literal("local_track"),
    v.literal("unavailable_track"),
    v.literal("missing_title"),
    v.literal("missing_artist"),
    v.literal("missing_release_year"),
    v.literal("invalid_year_range"),
    v.literal("duplicate_id"),
    v.literal("duplicate_title_artist"),
  ),
});

const derivation = v.object({
  allIssues: v.array(issue),
  duplicates: v.array(issue),
  malformed: v.array(issue),
  totalExamined: v.number(),
  validCount: v.number(),
  duplicateCount: v.number(),
  unavailableCount: v.number(),
  malformedCount: v.number(),
  unavailable: v.array(issue),
  validTracks: v.array(derivedTrack),
});

export type DerivedSpotifyTrack = Infer<typeof derivedTrack>;
export type CatalogDerivationIssue = Infer<typeof issue>;
export type CatalogDerivationResult = Infer<typeof derivation>;

export function parseSpotifyPlaylistId(raw: string): string {
  const input = decide({ clean: { raw } });
  if (typeof input !== "string") throw new Error("Invalid playlist input");
  let url: URL | undefined;
  try {
    url = new URL(input);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
  }
  const result = decide({ playlist: { raw, hostname: url?.hostname, path: url?.pathname } });
  if (!validate(v.object({ id: v.string(), error: v.string() }), result))
    throw new Error("Invalid playlist response");
  if (result.error) throw new Error(result.error);
  return result.id;
}

export function parseReleaseYear(releaseDate?: string | null): number | null {
  const result = decide({ year: { date: releaseDate ?? "" } });
  if (result !== null && typeof result !== "number") throw new Error("Invalid release year");
  return result;
}

export function canonicalTrackKey(title: string, artist: string): string {
  const key = decide({ canonical: { title, artist } });
  if (typeof key !== "string") throw new Error("Invalid track identity");
  return key;
}

export function deriveCatalogTracks(
  items: Array<RawSpotifyPlaylistItem | null | undefined>,
): CatalogDerivationResult {
  const result = decide({ derive: { items } });
  if (!validate(derivation, result)) throw new Error("Invalid catalog assessment");
  return result;
}
