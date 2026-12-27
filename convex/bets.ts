import { decide } from "../engine/bridge/wasm";
import { validate } from "convex-helpers/validators";
import { v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { confirmationMutation, previewSlot, slotArgs } from "./lib/game_moves";
import { mutationWithSession } from "./lib/sessions";

interface BetWithPlayer {
  declinedToBet: boolean;
  lockedIn: boolean;
  placedAt: number;
  playerDisplayName: string;
  playerId: Id<"players">;
  proposedIndex: number;
  status: "pending" | "won" | "lost";
}

export const preview = mutationWithSession({
  args: slotArgs,
  handler: async (ctx, args) =>
    await previewSlot(ctx, args, (playerId, index) => ({ previewBet: { index, playerId } })),
});

export const lockIn = confirmationMutation((lockBet) => ({ lockBet }));

export const cancel = confirmationMutation((cancelBet) => ({ cancelBet }));

export const listForRound = query({
  args: { lobbyId: v.id("lobbies") },
  handler: async (ctx, args): Promise<BetWithPlayer[]> => {
    const lobby = await ctx.db.get(args.lobbyId);

    if (!lobby?.activeGameId) {
      return [];
    }

    const game = await ctx.db.get(lobby.activeGameId);

    if (!game?.currentRoundId) {
      return [];
    }

    const round = await ctx.db.get(game.currentRoundId);

    if (!round) {
      return [];
    }

    const bets = await ctx.db
      .query("roundBets")
      .withIndex("by_round", (q) => q.eq("roundId", round._id))
      .collect();

    if (bets.length === 0) {
      return [];
    }

    const visible = decide({
      publicBets: {
        phase: round.phase,
        live: lobby.settings.showLiveBets,
        rows: bets.map(({ lockedIn, declinedToBet }) => ({ lockedIn, declinedToBet })),
      },
    });
    if (!validate(v.array(v.object({ index: v.number(), declined: v.boolean() })), visible)) {
      throw new Error("Invalid public bets");
    }
    const rows = await Promise.all(
      visible.map(async ({ index, declined }) => {
        const bet = bets[index];
        const player = await ctx.db.get(bet.playerId);
        if (!player) return null;
        return {
          declinedToBet: declined,
          lockedIn: bet.lockedIn,
          placedAt: bet.placedAt,
          playerDisplayName: player.displayName,
          playerId: bet.playerId,
          proposedIndex: bet.proposedIndex,
          status: bet.status,
        };
      }),
    );
    return rows.filter((row): row is BetWithPlayer => row !== null);
  },
});
