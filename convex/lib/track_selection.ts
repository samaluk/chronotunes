import { validate } from "convex-helpers/validators";
import { v } from "convex/values";
import { decide } from "../../engine/bridge/wasm";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { getLobbyPlayers } from "./game_context";
import { drawTrack, type Draw } from "./rules_engine";
import { wholeYears } from "./track_validation";

export function randomSeed(): number {
  return Math.floor(Math.random() * Number.MAX_SAFE_INTEGER);
}

export async function loadCatalog(
  ctx: QueryCtx,
  min: number,
  max: number,
): Promise<Pick<Draw, "catalog" | "minYear" | "maxYear">> {
  const range = decide({ yearRange: { min, max } });
  if (!validate(v.object({ minYear: v.number(), maxYear: v.number(), until: v.number() }), range))
    throw new Error("Invalid catalog range");
  const { minYear, maxYear, until } = range;
  const rows = await ctx.db
    .query("tracks")
    .withIndex("by_year", (q) => q.gte("year", minYear).lt("year", until))
    .collect();
  const years = wholeYears(rows.map((row) => row.year));
  return {
    catalog: rows.map(({ _id }, i) => ({ trackId: _id, year: years[i] })),
    minYear,
    maxYear,
  };
}

export async function selectTrackForRound(
  ctx: QueryCtx,
  { gameId, minYear, maxYear }: { gameId: Id<"games">; minYear: number; maxYear: number },
  roster?: Doc<"players">[],
): Promise<ReturnType<typeof drawTrack>> {
  const [catalog, rounds, game] = await Promise.all([
    loadCatalog(ctx, minYear, maxYear),
    ctx.db
      .query("rounds")
      .withIndex("by_game", (q) => q.eq("gameId", gameId))
      .collect(),
    roster ? null : ctx.db.get(gameId),
  ]);
  const players = roster ?? (game ? await getLobbyPlayers(ctx, game.lobbyId) : []);
  return drawTrack({
    ...catalog,
    history: {
      rounds: rounds.map(({ trackId, departedDeal }) => ({ trackId, departedDeal })),
      timelines: players.map(({ timeline }) => timeline.map(({ trackId }) => ({ trackId }))),
    },
    seed: randomSeed(),
  });
}
