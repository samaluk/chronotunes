import { validate } from "convex-helpers/validators";
import { v } from "convex/values";

import { decide } from "../engine/bridge/wasm";
import { internalMutation } from "./_generated/server";
import { catalogTrack, importBatch } from "./lib/track_validation";

function rows(content: string, header: boolean) {
  const result = decide({ csvRows: { content, header } });
  if (!validate(v.array(catalogTrack), result)) throw new Error("Invalid CSV response");
  return result;
}

export const parseCsvTracks = (content: string) => rows(content, true);
export const parseCsvLine = (line: string) => rows(line, false)[0] ?? null;

export function parseDurationToMs(raw = ""): number | undefined {
  const result = decide({ duration: { raw } });
  if (result === null) return;
  if (typeof result !== "number") throw new Error("Invalid duration response");
  return result;
}

export function parseYear(raw = ""): number {
  const result = decide({ csvYear: { raw } });
  if (typeof result !== "number") throw new Error("Invalid year response");
  return result;
}

export const importTracksFromCsv = internalMutation({
  args: { clearExisting: v.optional(v.boolean()), tracks: v.array(catalogTrack) },
  handler: async (ctx, { tracks, clearExisting }) =>
    await importBatch(ctx, {
      import: { items: tracks, mode: clearExisting ? "replaceCsv" : "csv" },
    }),
});

export const parseAndImportCsv = internalMutation({
  args: { clearExisting: v.optional(v.boolean()), csvContent: v.string() },
  handler: async (ctx, { csvContent, clearExisting }) =>
    await importBatch(ctx, { csv: { content: csvContent, replace: clearExisting ?? false } }),
});
