import { ConvexError } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export interface GameContext {
  game: Doc<"games">;
  lobby: Doc<"lobbies">;
  round?: Doc<"rounds">;
}

export async function getGameContext(
  ctx: QueryCtx | MutationCtx,
  lobbyId: Id<"lobbies">,
): Promise<GameContext> {
  const lobby = await ctx.db.get(lobbyId);

  if (!lobby) {
    throw new ConvexError("Lobby not found");
  }

  if (!lobby.activeGameId) {
    throw new ConvexError("No active game in this lobby");
  }

  const game = await ctx.db.get(lobby.activeGameId);

  if (!game) {
    throw new ConvexError("Game not found");
  }

  let round: Doc<"rounds"> | undefined;

  if (game.currentRoundId) {
    round = (await ctx.db.get(game.currentRoundId)) ?? undefined;
  }

  return { game, lobby, round };
}

export async function getLobbyPlayers(
  ctx: QueryCtx | MutationCtx,
  lobbyId: Id<"lobbies">,
): Promise<Doc<"players">[]> {
  return await ctx.db
    .query("players")
    .withIndex("by_lobby", (q) => q.eq("lobbyId", lobbyId))
    .collect();
}

export async function getGameAndRound(
  ctx: QueryCtx | MutationCtx,
  lobbyId: Id<"lobbies">,
): Promise<{ game: Doc<"games">; round: Doc<"rounds"> }> {
  const lobby = await ctx.db.get(lobbyId);

  if (!lobby?.activeGameId) {
    throw new ConvexError("No active game in this lobby");
  }

  const game = await ctx.db.get(lobby.activeGameId);

  if (!game?.currentRoundId) {
    throw new ConvexError("Game or round not found");
  }

  const round = await ctx.db.get(game.currentRoundId);

  if (!round) {
    throw new ConvexError("Round not found");
  }

  return { game, round };
}

/** A live query can observe a lobby before the first deal or after a reset. */
export async function findCurrentRound(ctx: QueryCtx, lobby: Doc<"lobbies">) {
  if (!lobby.activeGameId) return null;
  const game = await ctx.db.get(lobby.activeGameId);
  return game?.currentRoundId ? await ctx.db.get(game.currentRoundId) : null;
}

export function roundWagers(ctx: QueryCtx, roundId: Id<"rounds">) {
  return ctx.db
    .query("roundBets")
    .withIndex("by_round", (q) => q.eq("roundId", roundId))
    .collect();
}

export async function discardGame(ctx: MutationCtx, lobbyId: Id<"lobbies">, gameId: Id<"games">) {
  const game = await ctx.db.get(gameId);
  if (game?.lobbyId !== lobbyId) return;
  const rounds = await ctx.db
    .query("rounds")
    .withIndex("by_game", (q) => q.eq("gameId", gameId))
    .collect();
  await Promise.all(
    rounds.map(async (round) => {
      const bets = await roundWagers(ctx, round._id);
      await Promise.all(bets.map((bet) => ctx.db.delete(bet._id)));
      await ctx.db.delete(round._id);
    }),
  );
  await ctx.db.delete(gameId);
}
