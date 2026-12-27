import { validate } from "convex-helpers/validators";
import { v } from "convex/values";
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

export interface DerivedSpotifyTrack {
  artist: string;
  durationMs?: number;
  spotifyTrackId: string;
  spotifyUrl: string;
  title: string;
  year: number;
}

export type DerivationIssueReason =
  | "missing_track_data"
  | "local_track"
  | "unavailable_track"
  | "missing_title"
  | "missing_artist"
  | "missing_release_year"
  | "invalid_year_range"
  | "duplicate_id"
  | "duplicate_title_artist";

export interface CatalogDerivationIssue {
  artist?: string;
  details: string;
  index: number;
  reason: DerivationIssueReason;
  spotifyTrackId?: string;
  title?: string;
}

export interface CatalogDerivationResult {
  allIssues: CatalogDerivationIssue[];
  duplicates: CatalogDerivationIssue[];
  malformed: CatalogDerivationIssue[];
  totalExamined: number;
  unavailable: CatalogDerivationIssue[];
  validTracks: DerivedSpotifyTrack[];
}

const SPOTIFY_ID_REGEX = /^[0-9A-Za-z]{15,30}$/;

function parseSpotifyUri(input: string): string | null {
  if (!input.startsWith("spotify:playlist:")) {
    return null;
  }
  const id = input.slice("spotify:playlist:".length).trim();
  if (SPOTIFY_ID_REGEX.test(id)) {
    return id;
  }
  throw new Error(`Invalid Spotify playlist URI: "${input}"`);
}

function parseSpotifyUrl(input: string): string | null {
  if (!input.startsWith("http://") && !input.startsWith("https://")) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error(`Invalid Spotify playlist URL: "${input}"`);
  }

  if (!url.hostname.includes("spotify.com")) {
    throw new Error(`URL host is not Spotify: "${url.hostname}"`);
  }

  const segments = url.pathname.split("/").filter(Boolean);
  const playlistIndex = segments.indexOf("playlist");
  if (playlistIndex !== -1 && playlistIndex + 1 < segments.length) {
    const id = segments[playlistIndex + 1];
    if (id && SPOTIFY_ID_REGEX.test(id)) {
      return id;
    }
  }
  throw new Error(`No valid playlist ID found in URL: "${input}"`);
}

/**
 * Extracts a Spotify playlist ID from a public web URL, Spotify URI, or bare ID.
 * Throws an Error if the input does not match any valid Spotify playlist format.
 */
export function parseSpotifyPlaylistId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Spotify playlist identifier or URL is required");
  }

  const fromUri = parseSpotifyUri(trimmed);
  if (fromUri) {
    return fromUri;
  }

  const fromUrl = parseSpotifyUrl(trimmed);
  if (fromUrl) {
    return fromUrl;
  }

  if (SPOTIFY_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  throw new Error(`Invalid Spotify playlist URL or identifier: "${input}"`);
}

/**
 * Parses release year from an ISO date string (YYYY, YYYY-MM, or YYYY-MM-DD).
 * Returns null if the date is missing, unparseable, or out of the allowed ChronoTunes range (1900-2030).
 */
export function parseReleaseYear(releaseDate?: string | null): number | null {
  if (!releaseDate) {
    return null;
  }

  const trimmed = releaseDate.trim();
  if (!trimmed || trimmed === "0000" || trimmed === "0000-00-00") {
    return null;
  }

  const yearPart = trimmed.split("-")[0];
  if (!yearPart || yearPart.length !== 4) {
    return null;
  }

  const year = Number.parseInt(yearPart, 10);
  if (Number.isNaN(year)) {
    return null;
  }

  if (decide({ year: { value: year } }) !== true) {
    return null;
  }

  return year;
}

/**
 * Normalizes title and artist strings for duplicate matching.
 */
export function canonicalTrackKey(title: string, artist: string): string {
  return `${title.trim().toLowerCase()}::${artist.trim().toLowerCase()}`;
}

const assessment = v.object({
  category: v.union(
    v.literal("valid"),
    v.literal("malformed"),
    v.literal("duplicates"),
    v.literal("unavailable"),
  ),
  details: v.string(),
  reason: v.union(
    v.literal(""),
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
  year: v.union(v.number(), v.null()),
  duration: v.union(v.number(), v.null()),
});

function sourceTrack(item: RawSpotifyPlaylistItem | null | undefined) {
  const track = item?.track;
  const date = track?.album?.release_date;
  const prefix = date?.trim().split("-")[0] ?? "";
  const artist = (track?.artists ?? [])
    .map((a) => a.name?.trim())
    .filter(Boolean)
    .join(", ");
  const title = track?.name?.trim() ?? "";
  return {
    missing: !track,
    kind: track?.type,
    local: Boolean(item?.is_local || track?.is_local),
    playable: track?.is_playable,
    title,
    artist,
    id: track?.id?.trim() ?? "",
    canonical: canonicalTrackKey(title, artist),
    date,
    year: Number.parseInt(prefix, 10),
    digits: prefix.length,
    duration: track?.duration_ms,
  };
}

export function deriveCatalogTracks(
  items: Array<RawSpotifyPlaylistItem | null | undefined>,
): CatalogDerivationResult {
  const rows = items.map(sourceTrack);
  const outcomes = decide({ derive: { items: rows } });
  if (!validate(v.array(assessment), outcomes) || outcomes.length !== rows.length)
    throw new Error("Invalid catalog assessment");
  const result: CatalogDerivationResult = {
    allIssues: [],
    duplicates: [],
    malformed: [],
    totalExamined: rows.length,
    unavailable: [],
    validTracks: [],
  };
  for (const [index, outcome] of outcomes.entries()) {
    const { id: spotifyTrackId, title, artist } = rows[index];
    const { category, reason, details, year, duration } = outcome;
    if (category === "valid" && year !== null) {
      result.validTracks.push({
        artist,
        durationMs: duration ?? undefined,
        spotifyTrackId,
        spotifyUrl: `https://open.spotify.com/track/${spotifyTrackId}`,
        title,
        year,
      });
    } else if (reason && category !== "valid") {
      const issue = {
        index,
        reason,
        details,
        artist: artist || undefined,
        title: title || undefined,
        spotifyTrackId: spotifyTrackId || undefined,
      };
      result.allIssues.push(issue);
      result[category].push(issue);
    }
  }
  return result;
}
