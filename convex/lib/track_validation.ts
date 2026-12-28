import { validate } from "convex-helpers/validators";
import type { MutationCtx } from "../_generated/server";
import { ConvexError, v, type Infer } from "convex/values";

import { decide } from "../../engine/bridge/wasm";

export function wholeYears(values: number[]) {
  const result = decide({ wholeYears: { values } });
  if (!validate(v.array(v.number()), result) || result.length !== values.length)
    throw new Error("Invalid stored years");
  return result;
}

export const withWholeYear = <T extends { year: number }>(entry: T): T =>
  Number.isInteger(entry.year) ? entry : { ...entry, year: wholeYears([entry.year])[0] };

export const baseTrackImportFields = {
  artist: v.string(),
  durationMs: v.optional(v.number()),
  mbid: v.optional(v.string()),
  title: v.string(),
  year: v.number(),
  youtubeVideoId: v.optional(v.string()),
};

export const catalogTrack = v.object({
  ...baseTrackImportFields,
  spotifyTrackId: v.optional(v.string()),
});

export type TrackInput = Infer<typeof catalogTrack>;

const plan = v.object({
  error: v.string(),
  accepted: v.array(
    v.object({
      ...catalogTrack.fields,
      links: v.object({
        spotifyUrl: v.optional(v.string()),
        youtubeUrl: v.optional(v.string()),
      }),
    }),
  ),
  skipped: v.number(),
  clear: v.boolean(),
  partial: v.boolean(),
  message: v.string(),
});

export type Batch =
  | { csv: { content: string; replace: boolean } }
  | { import: { items: TrackInput[]; mode: "append" | "seed" | "catalog" | "csv" | "replaceCsv" } };

function importPlan(batch: Batch) {
  const result = decide(batch);
  if (!validate(plan, result)) throw new Error("Invalid catalog import plan");
  if (result.error) throw new ConvexError(result.error);
  return result;
}

export function validateTrackItem(item: TrackInput): void {
  importPlan({ import: { items: [item], mode: "append" } });
}

async function checkReplacement(ctx: MutationCtx, code?: string) {
  const [room, collision] = await Promise.all([
    ctx.db
      .query("lobbies")
      .withIndex("by_active_game", (q) => q.gt("activeGameId", undefined))
      .first(),
    code
      ? ctx.db
          .query("lobbies")
          .withIndex("by_code", (q) => q.eq("code", code))
          .first()
      : null,
  ]);
  const error = decide({ maintenance: { attached: Boolean(room), occupied: Boolean(collision) } });
  if (typeof error !== "string") throw new Error("Invalid maintenance response");
  if (error) throw new ConvexError(error);
}

export async function importBatch(
  ctx: MutationCtx,
  batch: Batch,
  source = "import",
  code?: string,
) {
  const { accepted, clear, partial, skipped, message } = importPlan(batch);
  if (clear) await checkReplacement(ctx, code);
  const existing = clear ? await ctx.db.query("tracks").collect() : [];
  await Promise.all(existing.map((track) => ctx.db.delete(track._id)));
  const createdAt = Date.now();
  const trackIds = await Promise.all(
    accepted.map(({ spotifyTrackId, youtubeVideoId, ...track }) =>
      ctx.db.insert("tracks", {
        ...track,
        createdAt,
        source,
        externalIds: { spotifyTrackId, youtubeVideoId },
      }),
    ),
  );
  return {
    trackIds,
    deletedCount: existing.length,
    importedCount: trackIds.length,
    skippedCount: skipped,
    hasErrors: partial,
    message,
  };
}
