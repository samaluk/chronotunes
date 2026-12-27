import { ConvexError, v } from "convex/values";

import { decide } from "../../engine/bridge/wasm";

/** Apply the same whole year to legacy catalog entries in game queries and scoring. */
export const withWholeYear = <T extends { year: number }>(entry: T): T =>
  Number.isInteger(entry.year) ? entry : { ...entry, year: Math.floor(entry.year) };

export const baseTrackImportFields = {
  artist: v.string(),
  durationMs: v.optional(v.number()),
  mbid: v.optional(v.string()),
  title: v.string(),
  year: v.number(),
  youtubeVideoId: v.optional(v.string()),
};

/** Structural shape accepted by {@link validateTrackItem}; both import paths conform to it. */
export interface TrackValidationInput {
  artist: string;
  durationMs?: number;
  mbid?: string;
  title: string;
  year: number;
  youtubeVideoId?: string;
}

function check(task: unknown) {
  const error = decide(task);
  if (typeof error !== "string") throw new Error("Invalid catalog validation");
  if (error) throw new ConvexError(error);
}
export function validateBatch(count: number, replace = false): void {
  check({ batch: { count, replace } });
}
export function validateTrackItem(item: TrackValidationInput): void {
  check({
    validate: {
      item: {
        artist: item.artist.trim(),
        title: item.title.trim(),
        year: item.year,
        video: item.youtubeVideoId?.trim(),
        mbid: item.mbid?.trim(),
        duration: item.durationMs,
      },
    },
  });
}
