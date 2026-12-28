import { attendance, charges, saveAbsences } from "./lib/attendance";
import { vSessionId } from "convex-helpers/server/sessions";
import { ConvexError, type Infer, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { lobbyCode } from "../engine/bridge/entry";
import { withWholeYear } from "./lib/track_validation";
import { discardGame, getLobbyPlayers, roundWagers } from "./lib/game_context";
import {
  DEFAULT_SETTINGS,
  generateLobbyCode,
  type handover,
  lobbySettingsValidator,
  roomPlan,
} from "./lib/lobby_settings";
import { mutationWithSession } from "./lib/sessions";

function findLobby(ctx: QueryCtx, raw: string) {
  const code = lobbyCode(raw);
  if (!code) return null;
  return ctx.db
    .query("lobbies")
    .withIndex("by_code", (q) => q.eq("code", code))
    .first();
}

const getLobbyByCode = async (ctx: MutationCtx, code: string) => {
  const lobby = await findLobby(ctx, code);
  if (!lobby) {
    throw new ConvexError("Lobby not found");
  }

  return lobby;
};

export const create = mutationWithSession({
  args: {
    displayName: v.string(),
  },
  handler: async (ctx, args) => {
    const { sessionId } = ctx;

    const { name: displayName } = roomPlan({ action: "name", name: args.displayName });

    const code = await generateLobbyCode(ctx);
    const lobbyId = await ctx.db.insert("lobbies", {
      code,
      hostSessionId: sessionId,
      settings: DEFAULT_SETTINGS,
      status: "lobby",
    });

    await ctx.db.insert("players", {
      coins: 0,
      createdAt: Date.now(),
      displayName,
      isHost: true,
      lobbyId,
      sessionId,
      timeline: [],
      timelineSize: 0,
    });

    return { code };
  },
});

const findLobbyParticipant = (ctx: MutationCtx, lobbyId: Id<"lobbies">, sessionId: string) =>
  ctx.db
    .query("players")
    .withIndex("by_lobby_and_session", (q) => q.eq("lobbyId", lobbyId).eq("sessionId", sessionId))
    .first();

export const join = mutationWithSession({
  args: {
    code: v.string(),
    displayName: v.string(),
  },
  handler: async (ctx, args) => {
    const { code } = args;
    const { sessionId } = ctx;

    const { name: displayName } = roomPlan({ action: "name", name: args.displayName });

    const lobby = await getLobbyByCode(ctx, code);

    const existing = await findLobbyParticipant(ctx, lobby._id, sessionId);
    roomPlan({ action: "join", member: Boolean(existing), status: lobby.status });

    await ctx.db.insert("players", {
      coins: 0,
      createdAt: Date.now(),
      displayName,
      isHost: false,
      lobbyId: lobby._id,
      sessionId,
      timeline: [],
      timelineSize: 0,
    });

    return { lobbyId: lobby._id };
  },
});

async function activeTurn(ctx: MutationCtx, lobby: Doc<"lobbies">) {
  const game = lobby.activeGameId && (await ctx.db.get(lobby.activeGameId));
  if (!game?.currentRoundId || game.lobbyId !== lobby._id) return null;
  const round = await ctx.db.get(game.currentRoundId);
  if (round?.gameId !== game._id) return null;
  return {
    round,
    input: {
      order: game.turnOrder,
      turn: round.turnPlayerId,
      phase: round.phase,
      archived: Boolean(round.departedTimeline),
      round: round._id,
    },
  };
}

async function saveDeparture(
  ctx: MutationCtx,
  round: Doc<"rounds">,
  plan: ReturnType<typeof roomPlan>,
  player?: Doc<"players">,
) {
  const { turn, archive, reserved } = plan;
  if (turn) await ctx.db.patch(round.gameId, { turnPlayerId: turn });
  if (turn || archive || reserved.length)
    await ctx.db.patch(round._id, {
      ...(turn ? { turnPlayerId: turn, placementPreview: undefined } : {}),
      ...(archive && player ? { departedTimeline: player.timeline } : {}),
      ...(reserved.length ? { departedDeal: [...(round.departedDeal ?? []), ...reserved] } : {}),
    });
}

export const leave = mutationWithSession({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const lobby = await getLobbyByCode(ctx, code);
    const [players, active] = await Promise.all([
      getLobbyPlayers(ctx, lobby._id),
      activeTurn(ctx, lobby),
    ]);
    const player = players.find((p) => p.sessionId === ctx.sessionId);
    const remaining = players.filter((p) => p !== player);
    const [{ seats }, bets] = await Promise.all([
      attendance(ctx, player && (active || player.isHost) ? remaining : []),
      player && remaining.length && active?.round.phase === "betting"
        ? roundWagers(ctx, active.round._id)
        : [],
    ]);
    const plan = roomPlan({
      action: "leave",
      deadline: lobby.hostTransferDeadline,
      host: player?.isHost ?? false,
      member: Boolean(player),
      remaining: seats,
      departure:
        active && player
          ? {
              ...active.input,
              wagers: charges(bets),
              leaving: player._id,
              timeline: player.timeline.map(withWholeYear),
            }
          : undefined,
    });
    if (!player) return;
    await ctx.db.delete(player._id);
    if (plan.close) {
      if (lobby.activeGameId) await discardGame(ctx, lobby._id, lobby.activeGameId);
      await ctx.db.delete(lobby._id);
      return;
    }
    await saveAbsences(ctx, active?.round._id, plan.absences);
    if (active) await saveDeparture(ctx, active.round, plan, player);
    const next = remaining.find((p) => p._id === plan.successor);
    if (next && plan.promotion) await applyHandover(ctx, lobby, plan.promotion, next);
  },
});

async function planRecovery(
  ctx: MutationCtx & { sessionId: string },
  lobbyId: Id<"lobbies">,
  roundId: Id<"rounds">,
  action: "resume" | "recover",
  phase?: "placing" | "betting",
) {
  const lobby = await ctx.db.get(lobbyId);
  const active = lobby && (await activeTurn(ctx, lobby));
  if (!active || !lobby) throw new ConvexError("No active round");
  const { round, input } = active;
  const host = lobby.hostSessionId === ctx.sessionId;
  const players = host ? await getLobbyPlayers(ctx, lobbyId) : [];
  const [{ seats }, bets] = await Promise.all([
    attendance(ctx, players),
    host ? roundWagers(ctx, round._id) : [],
  ]);
  const plan = roomPlan({
    action,
    phase,
    status: lobby.status,
    host,
    expected: roundId,
    remaining: seats,
    departure: { ...input, wagers: charges(bets) },
  });
  await saveAbsences(ctx, round._id, plan.absences);
  return { plan, players, bets, round };
}

const recoveryArgs = { lobbyId: v.id("lobbies"), roundId: v.id("rounds") };

export const resumeRound = mutationWithSession({
  args: { ...recoveryArgs, phase: v.union(v.literal("placing"), v.literal("betting")) },
  handler: async (ctx, { lobbyId, roundId, phase }) => {
    const { plan, round } = await planRecovery(ctx, lobbyId, roundId, "resume", phase);
    await saveDeparture(ctx, round, plan);
    return Boolean(plan.turn || plan.absences.passes.length);
  },
});

export const recoverTurn = mutationWithSession({
  args: recoveryArgs,
  handler: async (ctx, { lobbyId, roundId }) => {
    const {
      plan: { turn, replay },
      players,
      bets,
      round,
    } = await planRecovery(ctx, lobbyId, roundId, "recover");
    if (!turn || !replay) throw new Error("Missing replay plan");
    const balances = new Map(players.map((player) => [player._id, player.coins]));
    await Promise.all(
      replay.refunds.map(({ playerId, delta }) => {
        const coins = balances.get(playerId);
        if (coins === undefined) throw new Error("Missing refund recipient");
        return ctx.db.patch(playerId, { coins: coins + delta });
      }),
    );
    const currentRoundId = await ctx.db.insert("rounds", {
      gameId: round.gameId,
      roundNumber: round.roundNumber,
      phase: replay.phase,
      startedAt: Date.now(),
      turnPlayerId: turn,
      trackId: round.trackId,
      departedDeal: round.departedDeal,
    });
    await ctx.db.patch(round.gameId, { currentRoundId, turnPlayerId: turn });
    await Promise.all(bets.map((b) => ctx.db.delete(b._id)));
    await ctx.db.delete(round._id);
  },
});

export async function applyHandover(
  ctx: MutationCtx,
  lobby: Doc<"lobbies">,
  { deadline, transition }: Infer<typeof handover>,
  next?: Doc<"players">,
) {
  if (next) await ctx.db.patch(next._id, { isHost: true });
  const hostTransferDeadline = deadline ?? undefined;
  if (next || hostTransferDeadline !== lobby.hostTransferDeadline) {
    await ctx.db.patch(lobby._id, {
      hostTransferDeadline,
      ...(next ? { hostSessionId: next.sessionId } : {}),
    });
  }
  if (transition && lobby.activeGameId) {
    const game = await ctx.db.get(lobby.activeGameId);
    if (game?.lobbyId === lobby._id && game.status === transition.before)
      await ctx.db.patch(game._id, { status: transition.after });
  }
}

export const get = query({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const lobby = await findLobby(ctx, args.code);
    if (!lobby) return null;
    const {
      _id,
      _creationTime,
      code: roomCode,
      settings,
      status,
      activeGameId,
      hostTransferDeadline,
    } = lobby;
    return {
      _id,
      _creationTime,
      code: roomCode,
      settings,
      status,
      activeGameId,
      hostTransferDeadline,
    };
  },
});

export const updateSettings = mutationWithSession({
  args: {
    code: v.string(),
    settings: lobbySettingsValidator.partial(),
  },
  handler: async (ctx, args) => {
    const { code, settings } = args;
    const { sessionId } = ctx;

    const lobby = await getLobbyByCode(ctx, code);

    const plan = roomPlan({
      action: "settings",
      host: lobby.hostSessionId === sessionId,
      status: lobby.status,
      current: lobby.settings,
      changes: settings,
    });
    if (plan.settings) await ctx.db.patch(lobby._id, { settings: plan.settings });
  },
});

export const transferHost = mutationWithSession({
  args: {
    code: v.string(),
    newHostSessionId: v.optional(vSessionId),
    newHostPlayerId: v.optional(v.id("players")),
  },
  handler: async (ctx, args) => {
    const { code, newHostSessionId, newHostPlayerId } = args;
    const { sessionId } = ctx;

    const lobby = await getLobbyByCode(ctx, code);

    const [current, next] = await Promise.all([
      findLobbyParticipant(ctx, lobby._id, sessionId),
      newHostPlayerId
        ? ctx.db.get(newHostPlayerId)
        : newHostSessionId
          ? findLobbyParticipant(ctx, lobby._id, newHostSessionId)
          : null,
    ]);
    const { promotion } = roomPlan({
      action: "transfer",
      deadline: lobby.hostTransferDeadline,
      host: lobby.hostSessionId === sessionId,
      member: Boolean(current),
      target: next?.lobbyId === lobby._id,
      same: sessionId === (next?.sessionId ?? newHostSessionId),
    });
    if (current && next && promotion) {
      await ctx.db.patch(current._id, { isHost: false });
      await applyHandover(ctx, lobby, promotion, next);
    }
  },
});
