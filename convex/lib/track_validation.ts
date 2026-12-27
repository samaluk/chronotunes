import type { Doc } from "../_generated/dataModel";
import { validate } from "convex-helpers/validators";
import type { MutationCtx } from "../_generated/server";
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

const plan = v.object({
  error: v.string(),
  accepted: v.array(v.number()),
  clear: v.boolean(),
  partial: v.boolean(),
  message: v.string(),
});

export type ImportMode = "append" | "catalog" | "csv" | "replaceCsv";

function importPlan(tracks: TrackValidationInput[], mode: ImportMode) {
  const items = tracks.map((item) => ({
    artist: item.artist.trim(),
    title: item.title.trim(),
    year: item.year,
    video: item.youtubeVideoId?.trim(),
    mbid: item.mbid?.trim(),
    duration: item.durationMs,
  }));
  const result = decide({ import: { items, mode } });
  if (!validate(plan, result)) throw new Error("Invalid catalog import plan");
  if (result.error) throw new ConvexError(result.error);
  return result;
}

export function validateTrackItem(item: TrackValidationInput): void {
  importPlan([item], "append");
}

export async function importBatch<T extends TrackValidationInput>(
  ctx: MutationCtx,
  tracks: T[],
  mode: ImportMode,
  record: (track: T, now: number) => Omit<Doc<"tracks">, "_creationTime" | "_id">,
) {
  const { accepted, clear, partial, message } = importPlan(tracks, mode);
  const existing = clear ? await ctx.db.query("tracks").collect() : [];
  await Promise.all(existing.map((track) => ctx.db.delete(track._id)));
  const now = Date.now();
  const trackIds = await Promise.all(
    accepted.map((index) => ctx.db.insert("tracks", record(tracks[index], now))),
  );
  return {
    trackIds,
    deletedCount: existing.length,
    importedCount: trackIds.length,
    hasErrors: partial,
    message,
  };
}
