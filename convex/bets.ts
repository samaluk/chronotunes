import { project } from "../engine/bridge/projection";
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

    let betsToReturn = bets;

    if (!project({ phase: round.phase, live: lobby.settings.showLiveBets }).previews) {
      betsToReturn = bets.filter((bet) => bet.lockedIn || bet.declinedToBet);
    }

    const players = await Promise.all(betsToReturn.map((bet) => ctx.db.get(bet.playerId)));
    // oxlint-disable-next-line typescript/no-non-null-assertion
    const playersById = new Map(players.filter(Boolean).map((player) => [player!._id, player!]));

    return betsToReturn
      .map((bet) => {
        const player = playersById.get(bet.playerId);

        if (!player) {
          return null;
        }

        return {
          declinedToBet: !bet.lockedIn && Boolean(bet.declinedToBet),
          lockedIn: bet.lockedIn,
          placedAt: bet.placedAt,
          playerDisplayName: player.displayName,
          playerId: bet.playerId,
          proposedIndex: bet.proposedIndex,
          status: bet.status,
        };
      })
      .filter((bet): bet is BetWithPlayer => bet !== null);
  },
});
