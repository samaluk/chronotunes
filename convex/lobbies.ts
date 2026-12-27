import { vSessionId } from "convex-helpers/server/sessions";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { getLobbyPlayers } from "./lib/game_context";
import {
  DEFAULT_SETTINGS,
  generateLobbyCode,
  lobbySettingsValidator,
  roomPlan,
} from "./lib/lobby_settings";
import { mutationWithSession } from "./lib/sessions";

const normalizeLobbyCode = (code: string) => code.trim().toUpperCase();

const getLobbyByCode = async (ctx: MutationCtx, code: string) => {
  const lobby = await ctx.db
    .query("lobbies")
    .withIndex("by_code", (q) => q.eq("code", normalizeLobbyCode(code)))
    .first();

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
    const { displayName } = args;
    const { sessionId } = ctx;

    roomPlan({ action: "name", length: displayName.length });

    let code: string;
    const maxAttempts = 10;
    /* oxlint-disable eslint/no-await-in-loop -- retry until a unique lobby code is found */
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      code = generateLobbyCode();
      const existing = await ctx.db
        .query("lobbies")
        .withIndex("by_code", (q) => q.eq("code", code))
        .first();
      if (!existing) {
        break;
      }
      if (attempt === maxAttempts - 1) {
        throw new ConvexError("Failed to generate unique lobby code");
      }
    }
    /* oxlint-enable eslint/no-await-in-loop */

    const lobbyId = await ctx.db.insert("lobbies", {
      // oxlint-disable-next-line typescript/no-non-null-assertion
      code: code!,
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

    // oxlint-disable-next-line typescript/no-non-null-assertion
    return { code: code! };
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
    const { code, displayName } = args;
    const { sessionId } = ctx;

    roomPlan({ action: "name", length: displayName.length });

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

export const leave = mutationWithSession({
  args: {
    code: v.string(),
  },
  handler: async (ctx, args) => {
    const { code } = args;
    const { sessionId } = ctx;

    const lobby = await getLobbyByCode(ctx, code);

    const player = await findLobbyParticipant(ctx, lobby._id, sessionId);

    const remaining = player?.isHost
      ? (await getLobbyPlayers(ctx, lobby._id)).filter((p) => p._id !== player._id)
      : [];
    const plan = roomPlan({
      action: "leave",
      host: player?.isHost ?? false,
      member: Boolean(player),
      remaining: remaining.map((p) => p._id),
    });
    if (player) await ctx.db.delete(player._id);
    if (plan.close) await ctx.db.delete(lobby._id);
    const next = remaining.find((p) => p._id === plan.successor);
    if (next) await promote(ctx, lobby, next);
  },
});

export async function promote(ctx: MutationCtx, lobby: Doc<"lobbies">, next: Doc<"players">) {
  await ctx.db.patch(next._id, { isHost: true });
  await ctx.db.patch(lobby._id, { hostSessionId: next.sessionId, hostTransferDeadline: undefined });
  if (lobby.hostTransferDeadline && lobby.activeGameId) {
    const game = await ctx.db.get(lobby.activeGameId);
    if (game?.status === "paused") await ctx.db.patch(game._id, { status: "active" });
  }
}

export const get = query({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const { code } = args;

    const lobby = await ctx.db
      .query("lobbies")
      .withIndex("by_code", (q) => q.eq("code", normalizeLobbyCode(code)))
      .first();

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
    roomPlan({
      action: "transfer",
      host: lobby.hostSessionId === sessionId,
      member: Boolean(current),
      target: next?.lobbyId === lobby._id,
      same: sessionId === (next?.sessionId ?? newHostSessionId),
    });
    if (current && next) {
      await ctx.db.patch(current._id, { isHost: false });
      await promote(ctx, lobby, next);
    }
  },
});
