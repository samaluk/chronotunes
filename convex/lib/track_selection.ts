import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { getLobbyPlayers } from "./game_context";
import { drawTrack, type Track } from "./rules_engine";
import { withWholeYear } from "./track_validation";

export function randomSeed(): number {
  return Math.floor(Math.random() * Number.MAX_SAFE_INTEGER);
}

export async function loadCatalog(
  ctx: QueryCtx,
  minYear: number,
  maxYear: number,
): Promise<Track[]> {
  const rows = await ctx.db
    .query("tracks")
    .withIndex("by_year", (q) => q.gte("year", minYear).lte("year", maxYear))
    .collect();
  return rows.map(({ _id, year }) => withWholeYear({ trackId: _id, year }));
}

export async function selectTrackForRound(
  ctx: QueryCtx,
  { gameId, minYear, maxYear }: { gameId: Id<"games">; minYear: number; maxYear: number },
): Promise<ReturnType<typeof drawTrack>> {
  const [catalog, rounds, game] = await Promise.all([
    loadCatalog(ctx, minYear, maxYear),
    ctx.db
      .query("rounds")
      .withIndex("by_game", (q) => q.eq("gameId", gameId))
      .collect(),
    ctx.db.get(gameId),
  ]);
  const players = game ? await getLobbyPlayers(ctx, game.lobbyId) : [];
  const used = [...rounds, ...players.flatMap((player) => player.timeline)].map(
    (entry) => entry.trackId,
  );
  return drawTrack({ catalog, used, minYear, maxYear, seed: randomSeed() });
}
