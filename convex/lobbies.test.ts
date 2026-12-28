import presenceTest from "@convex-dev/presence/test";
import { decide } from "../engine/bridge/wasm";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import type { Value } from "convex/values";
import { describe, expect, test } from "vite-plus/test";

import { api } from "./_generated/api";
import { DEFAULT_SETTINGS } from "./lib/lobby_settings";
import { asSessionId } from "./lib/sessions";
import schema from "./schema";
import { modules } from "./test.setup";
import { factories } from "./test/factories";

const LOBBY_CODE_REGEX = /^[A-Z23456789]+$/;

test("host transfer picks the first matching participant and moves host authority", async () => {
  const backend = convexTest(schema, modules);
  const sessionId = asSessionId("transfer-host");
  const newHostSessionId = asSessionId("transfer-guest");
  await factories.lobbies.create(backend, newHostSessionId, "Other Lobby Host");
  const lobby = await factories.lobbies.create(backend, sessionId, "Host");
  const guest = await factories.players.create(backend, lobby.id, {
    sessionId: newHostSessionId,
  });
  const duplicate = await factories.players.create(backend, lobby.id, {
    sessionId: newHostSessionId,
  });
  const { code } = lobby.record;

  await backend.mutation(api.lobbies.transferHost, { code, newHostSessionId, sessionId });
  expect(await backend.run((ctx) => ctx.db.get(lobby.id))).toMatchObject({
    hostSessionId: newHostSessionId,
  });
  const players = await backend.query(api.players.list, { lobbyId: lobby.id });
  expect(players).toMatchObject([
    { _id: lobby.hostPlayerId, isHost: false },
    { _id: guest.id, isHost: true },
    { _id: duplicate.id, isHost: false },
  ]);
  await expect(
    backend.mutation(api.lobbies.updateSettings, {
      code,
      sessionId,
      settings: { startingCoins: 4 },
    }),
  ).rejects.toThrow("Only the host can update settings");
  await backend.mutation(api.lobbies.updateSettings, {
    code,
    sessionId: newHostSessionId,
    settings: { startingCoins: 4 },
  });
  expect(await backend.query(api.lobbies.get, { code })).toMatchObject({
    settings: { startingCoins: 4 },
  });
});

test("host transfer checks authorization and self-transfer before participant membership", async () => {
  const backend = convexTest(schema, modules);
  const hostSession = asSessionId("transfer-owner");
  const outsider = asSessionId("transfer-outsider");
  await factories.lobbies.create(backend, outsider, "Other Lobby Host");
  const lobby = await factories.lobbies.create(backend, hostSession, "Host");
  const { code } = lobby.record;
  const transfer = (sessionId: typeof hostSession, newHostSessionId: typeof hostSession) =>
    backend.mutation(api.lobbies.transferHost, { code, newHostSessionId, sessionId });

  await expect(transfer(outsider, outsider)).rejects.toThrow(
    "Only the host can transfer host privileges",
  );
  await expect(transfer(hostSession, outsider)).rejects.toThrow(
    "New host player is not in this lobby",
  );
  await backend.run(async (ctx) => ctx.db.delete(lobby.hostPlayerId));
  await expect(transfer(hostSession, hostSession)).rejects.toThrow(
    "Cannot transfer host to yourself",
  );
  await expect(transfer(hostSession, outsider)).rejects.toThrow("You are not in this lobby");
  expect(await backend.run((ctx) => ctx.db.get(lobby.id))).toMatchObject({
    hostSessionId: hostSession,
  });
});

describe("lobbies", () => {
  test("settings updates preserve defaults, accept false flags, and merge partial changes", async () => {
    const backend = convexTest(schema, modules);
    const sessionId = asSessionId("settings-contract-host");
    const { code } = await backend.mutation(api.lobbies.create, { displayName: "Host", sessionId });
    const initial = await backend.query(api.lobbies.get, { code });
    expect(initial?.settings).toStrictEqual(DEFAULT_SETTINGS);
    await backend.mutation(api.lobbies.updateSettings, { code, sessionId, settings: {} });
    expect((await backend.query(api.lobbies.get, { code }))?.settings).toStrictEqual(
      DEFAULT_SETTINGS,
    );
    const settings = {
      allowBetRetraction: false,
      allowGuessTitleArtist: false,
      bettingWindowSeconds: 5,
      maxYear: 2030,
      minYear: 1900,
      showLiveBets: false,
      startingCoins: 1,
      targetTimelineSize: 5,
      turnSeconds: 15,
    };
    await backend.mutation(api.lobbies.updateSettings, { code, sessionId, settings });
    expect((await backend.query(api.lobbies.get, { code }))?.settings).toStrictEqual(settings);
    await backend.mutation(api.lobbies.updateSettings, {
      code,
      sessionId,
      settings: { startingCoins: 2 },
    });
    expect((await backend.query(api.lobbies.get, { code }))?.settings).toStrictEqual({
      ...settings,
      startingCoins: 2,
    });
  });

  test.each<Record<string, Value>>([{ turnSeconds: "30" }, { unknownSetting: true }])(
    "rejects malformed settings at the API boundary: %j",
    async (settings) => {
      const backend = convexTest(schema, modules);
      const sessionId = asSessionId("invalid-settings-host");
      const { code } = await backend.mutation(api.lobbies.create, {
        displayName: "Host",
        sessionId,
      });
      const updateSettings = makeFunctionReference<"mutation">("lobbies:updateSettings");
      await expect(backend.mutation(updateSettings, { code, sessionId, settings })).rejects.toThrow(
        "Validator error",
      );
      expect((await backend.query(api.lobbies.get, { code }))?.settings).toStrictEqual(
        DEFAULT_SETTINGS,
      );
    },
  );

  test("create lobby generates 6-char code", async () => {
    const t = convexTest(schema, modules);
    const result = await t.mutation(api.lobbies.create, {
      displayName: "TestHost",
      sessionId: asSessionId("test-session-123"),
    });
    expect(result.code).toHaveLength(6);
  });

  test("create lobby returns alphanumeric code only", async () => {
    const t = convexTest(schema, modules);
    const result = await t.mutation(api.lobbies.create, {
      displayName: "AnotherHost",
      sessionId: asSessionId("test-session-456"),
    });
    expect(result.code).toMatch(LOBBY_CODE_REGEX);
  });

  test("create lobby creates lobby with status lobby", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.lobbies.create, {
      displayName: "StatusHost",
      sessionId: asSessionId("test-session-789"),
    });

    const lobby = await t.run(async (ctx) => {
      const lobbies = await ctx.db.query("lobbies").collect();
      return lobbies[0];
    });
    expect(lobby).not.toBeNull();
    expect(lobby?.status).toBe("lobby");
  });

  test("create lobby creates host player with isHost true", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.lobbies.create, {
      displayName: "HostPlayer",
      sessionId: asSessionId("test-session-host"),
    });

    const players = await t.run(async (ctx) => {
      const allPlayers = await ctx.db.query("players").collect();
      return allPlayers;
    });

    expect(players).toHaveLength(1);
    expect(players[0]?.isHost).toBe(true);
    expect(players[0]?.displayName).toBe("HostPlayer");
  });

  test("create lobby creates host with zero coins until game starts", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.lobbies.create, {
      displayName: "CoinsHost",
      sessionId: asSessionId("test-session-coins"),
    });

    const players = await t.run(async (ctx) => {
      const allPlayers = await ctx.db.query("players").collect();
      return allPlayers;
    });

    expect(players[0]?.coins).toBe(0);
  });

  test("create lobby rejects empty display name", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.lobbies.create, {
        displayName: "",
        sessionId: asSessionId("test-session-empty"),
      }),
    ).rejects.toThrow("Display name must be between 1 and 20 characters");
  });

  test("create lobby rejects display name too long", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.lobbies.create, {
        displayName: "A".repeat(51),
        sessionId: asSessionId("test-session-long"),
      }),
    ).rejects.toThrow("Display name must be between 1 and 20 characters");
  });

  test("create lobby generates unique codes", async () => {
    const t = convexTest(schema, modules);
    const result1 = await t.mutation(api.lobbies.create, {
      displayName: "Host1",
      sessionId: asSessionId("unique-session-1"),
    });
    const result2 = await t.mutation(api.lobbies.create, {
      displayName: "Host2",
      sessionId: asSessionId("unique-session-2"),
    });
    expect(result1.code).not.toBe(result2.code);
  });

  test("join lobby adds player to existing lobby", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "JoinHost",
      sessionId: asSessionId("join-host-session"),
    });

    await t.mutation(api.lobbies.join, {
      code,
      displayName: "JoinPlayer",
      sessionId: asSessionId("join-player-session"),
    });

    const players = await t.run(async (ctx) => {
      const allPlayers = await ctx.db.query("players").collect();
      return allPlayers;
    });

    expect(players).toHaveLength(2);
  });

  test("join lobby returns lobby id", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "JoinIdHost",
      sessionId: asSessionId("join-id-host"),
    });

    const result = await t.mutation(api.lobbies.join, {
      code,
      displayName: "JoinIdPlayer",
      sessionId: asSessionId("join-id-player"),
    });

    expect(result.lobbyId).toBeDefined();
  });

  test("join lobby rejects invalid code", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.lobbies.join, {
        code: "INVALID",
        displayName: "InvalidPlayer",
        sessionId: asSessionId("invalid-session"),
      }),
    ).rejects.toThrow("Lobby not found");
  });

  test("join lobby rejects empty display name", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("empty-display-host"),
    });

    await expect(
      t.mutation(api.lobbies.join, {
        code,
        displayName: "",
        sessionId: asSessionId("empty-display-session"),
      }),
    ).rejects.toThrow("Display name must be between 1 and 20 characters");
  });

  test("join lobby rejects display name too long", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("long-name-host"),
    });

    await expect(
      t.mutation(api.lobbies.join, {
        code,
        displayName: "A".repeat(51),
        sessionId: asSessionId("long-name-session"),
      }),
    ).rejects.toThrow("Display name must be between 1 and 20 characters");
  });

  test("join lobby rejects when session already in lobby", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("duplicate-session"),
    });

    await expect(
      t.mutation(api.lobbies.join, {
        code,
        displayName: "Player",
        sessionId: asSessionId("duplicate-session"),
      }),
    ).rejects.toThrow("You are already in this lobby");
  });

  test("join lobby rejects when lobby status is in_game", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("game-host"),
    });

    await t.run(async (ctx) => {
      const lobby = await ctx.db.query("lobbies").first();
      if (lobby) {
        await ctx.db.patch(lobby._id, { status: "in_game" });
      }
    });

    await expect(
      t.mutation(api.lobbies.join, {
        code,
        displayName: "Player",
        sessionId: asSessionId("game-player"),
      }),
    ).rejects.toThrow("Cannot join lobby that is not in lobby status");
    await expect(
      t.mutation(api.lobbies.join, {
        code,
        displayName: "Edited",
        sessionId: asSessionId("game-host"),
      }),
    ).rejects.toThrow("You are already in this lobby");
    const players = await t.run((ctx) => ctx.db.query("players").collect());
    expect(players.map((player) => player.displayName)).toStrictEqual(["Host"]);
  });

  test("join lobby is case insensitive for code", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("case-host"),
    });

    const upperCode = code.toUpperCase();
    const lowerCode = code.toLowerCase();

    const result1 = await t.mutation(api.lobbies.join, {
      code: upperCode,
      displayName: "Player1",
      sessionId: asSessionId("case-player-1"),
    });
    const result2 = await t.mutation(api.lobbies.join, {
      code: lowerCode,
      displayName: "Player2",
      sessionId: asSessionId("case-player-2"),
    });

    expect(result1.lobbyId).toBe(result2.lobbyId);
  });

  test("join lobby creates player with zero coins until game starts", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("coins-host"),
    });

    await t.mutation(api.lobbies.join, {
      code,
      displayName: "Player",
      sessionId: asSessionId("coins-player"),
    });

    const player = await t.run(async (ctx) => {
      const player = await ctx.db
        .query("players")
        .filter((q) => q.eq(q.field("sessionId"), "coins-player"))
        .first();
      return player;
    });

    expect(player?.coins).toBe(0);
  });

  test("leave lobby removes player from lobby", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("leave-host"),
    });

    await t.mutation(api.lobbies.join, {
      code,
      displayName: "Player",
      sessionId: asSessionId("leave-player"),
    });

    await t.mutation(api.lobbies.leave, {
      code,
      sessionId: asSessionId("leave-player"),
    });

    const players = await t.run(async (ctx) => {
      const allPlayers = await ctx.db.query("players").collect();
      return allPlayers;
    });

    expect(players).toHaveLength(1);
  });

  test("leave lobby rejects when player not in lobby", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("not-in-lobby-host"),
    });

    await expect(
      t.mutation(api.lobbies.leave, {
        code,
        sessionId: asSessionId("not-in-lobby-player"),
      }),
    ).rejects.toThrow("You are not in this lobby");
  });

  test("leave lobby rejects when lobby not found", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.lobbies.leave, {
        code: "NOTFOUND",
        sessionId: asSessionId("not-found-session"),
      }),
    ).rejects.toThrow("Lobby not found");
  });

  test("leave lobby transfers host when host leaves and players remain", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("transfer-host"),
    });

    await t.mutation(api.lobbies.join, {
      code,
      displayName: "Player",
      sessionId: asSessionId("transfer-player"),
    });

    presenceTest.register(t);
    await t.mutation(api.lobbies.leave, {
      code,
      sessionId: asSessionId("transfer-host"),
    });

    const players = await t.run(async (ctx) => {
      const allPlayers = await ctx.db.query("players").collect();
      return allPlayers;
    });

    const remainingPlayer = players.find((p) => p.sessionId === "transfer-player");
    expect(remainingPlayer?.isHost).toBe(true);
  });

  test("leave lobby deletes lobby when last player leaves", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("delete-host"),
    });

    await t.mutation(api.lobbies.leave, {
      code,
      sessionId: asSessionId("delete-host"),
    });

    const lobby = await t.query(api.lobbies.get, { code });
    expect(lobby).toBeNull();
  });

  test("leave lobby is case insensitive for code", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("case-leave-host"),
    });

    await t.mutation(api.lobbies.join, {
      code,
      displayName: "Player",
      sessionId: asSessionId("case-leave-player"),
    });

    await t.mutation(api.lobbies.leave, {
      code: code.toUpperCase(),
      sessionId: asSessionId("case-leave-player"),
    });

    const players = await t.run(async (ctx) => {
      const allPlayers = await ctx.db.query("players").collect();
      return allPlayers;
    });

    expect(players).toHaveLength(1);
  });

  test("leave lobby works when non-host leaves", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("non-host-leave-host"),
    });

    await t.mutation(api.lobbies.join, {
      code,
      displayName: "Player",
      sessionId: asSessionId("non-host-leave-player"),
    });

    await t.mutation(api.lobbies.leave, {
      code,
      sessionId: asSessionId("non-host-leave-player"),
    });

    const players = await t.run(async (ctx) => {
      const allPlayers = await ctx.db.query("players").collect();
      return allPlayers;
    });

    expect(players).toHaveLength(1);
    expect(players[0]?.isHost).toBe(true);
  });

  test("get lobby returns lobby by code", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("get-host"),
    });

    const lobby = await t.query(api.lobbies.get, { code });

    expect(lobby).not.toBeNull();
    expect(lobby?.code).toBe(code);
  });

  test("get lobby returns null for invalid code", async () => {
    const t = convexTest(schema, modules);
    const lobby = await t.query(api.lobbies.get, { code: "INVALID" });
    expect(lobby).toBeNull();
  });

  test("get lobby is case insensitive for code", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("case-get-host"),
    });

    const lobby1 = await t.query(api.lobbies.get, { code: code.toUpperCase() });
    const lobby2 = await t.query(api.lobbies.get, { code: code.toLowerCase() });

    expect(lobby1?.code).toBe(lobby2?.code);
  });

  test("get lobby returns lobby with settings", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("settings-host"),
    });

    const lobby = await t.query(api.lobbies.get, { code });

    expect(lobby).not.toBeNull();
    expect(lobby?.settings).toBeDefined();
    expect(lobby?.settings?.targetTimelineSize).toBe(10);
    expect(lobby?.settings?.startingCoins).toBe(3);
  });

  test("updateSettings allows host to update targetTimelineSize", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("update-target-host"),
    });

    await t.mutation(api.lobbies.updateSettings, {
      code,
      sessionId: asSessionId("update-target-host"),
      settings: { targetTimelineSize: 12 },
    });

    const lobby = await t.query(api.lobbies.get, { code });
    expect(lobby?.settings.targetTimelineSize).toBe(12);
  });

  test("updateSettings allows host to update startingCoins", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("update-coins-host"),
    });

    await t.mutation(api.lobbies.updateSettings, {
      code,
      sessionId: asSessionId("update-coins-host"),
      settings: { startingCoins: 5 },
    });

    const lobby = await t.query(api.lobbies.get, { code });
    expect(lobby?.settings.startingCoins).toBe(5);
  });

  test("updateSettings allows host to update turnSeconds", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("update-turn-host"),
    });

    await t.mutation(api.lobbies.updateSettings, {
      code,
      sessionId: asSessionId("update-turn-host"),
      settings: { turnSeconds: 60 },
    });

    const lobby = await t.query(api.lobbies.get, { code });
    expect(lobby?.settings.turnSeconds).toBe(60);
  });

  test("updateSettings allows host to update year range", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("update-year-host"),
    });

    await t.mutation(api.lobbies.updateSettings, {
      code,
      sessionId: asSessionId("update-year-host"),
      settings: { maxYear: 2000, minYear: 1950 },
    });

    const lobby = await t.query(api.lobbies.get, { code });
    expect(lobby?.settings.minYear).toBe(1950);
    expect(lobby?.settings.maxYear).toBe(2000);
  });

  test("updateSettings rejects non-host", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("non-host-update-host"),
    });

    await t.mutation(api.lobbies.join, {
      code,
      displayName: "Player",
      sessionId: asSessionId("non-host-update-player"),
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("non-host-update-player"),
        settings: { targetTimelineSize: 15 },
      }),
    ).rejects.toThrow("Only the host can update settings");
  });

  test("updateSettings rejects targetTimelineSize below 5", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("min-target-host"),
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("min-target-host"),
        settings: { targetTimelineSize: 4 },
      }),
    ).rejects.toThrow("Target timeline size must be between 5 and 15");

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("min-target-host"),
        settings: { targetTimelineSize: 0 },
      }),
    ).rejects.toThrow("Target timeline size must be between 5 and 15");
  });

  test("updateSettings rejects targetTimelineSize above 15", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("max-target-host"),
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("max-target-host"),
        settings: { targetTimelineSize: 16 },
      }),
    ).rejects.toThrow("Target timeline size must be between 5 and 15");
  });

  test("updateSettings rejects startingCoins below 1", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("min-coins-host"),
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("min-coins-host"),
        settings: { startingCoins: 0 },
      }),
    ).rejects.toThrow("Starting coins must be between 1 and 10");
  });

  test("updateSettings rejects startingCoins above 10", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("max-coins-host"),
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("max-coins-host"),
        settings: { startingCoins: 11 },
      }),
    ).rejects.toThrow("Starting coins must be between 1 and 10");
  });

  test("updateSettings rejects turnSeconds below 15", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("min-turn-host"),
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("min-turn-host"),
        settings: { turnSeconds: 14 },
      }),
    ).rejects.toThrow("Turn seconds must be between 15 and 120");
  });

  test("updateSettings rejects turnSeconds above 120", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("max-turn-host"),
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("max-turn-host"),
        settings: { turnSeconds: 121 },
      }),
    ).rejects.toThrow("Turn seconds must be between 15 and 120");
  });

  test("updateSettings rejects bettingWindowSeconds below 5", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("min-bet-host"),
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("min-bet-host"),
        settings: { bettingWindowSeconds: 4 },
      }),
    ).rejects.toThrow("Betting window seconds must be between 5 and 60");
  });

  test("updateSettings rejects bettingWindowSeconds above 60", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("max-bet-host"),
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("max-bet-host"),
        settings: { bettingWindowSeconds: 61 },
      }),
    ).rejects.toThrow("Betting window seconds must be between 5 and 60");
  });

  test("updateSettings rejects minYear below 1900", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("min-year-host"),
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("min-year-host"),
        settings: { minYear: 1899 },
      }),
    ).rejects.toThrow("Invalid minimum year");
  });

  test("updateSettings rejects minYear above maxYear", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("year-range-host"),
    });

    await t.run(async (ctx) => {
      const lobby = await ctx.db.query("lobbies").first();
      if (lobby) {
        await ctx.db.patch(lobby._id, {
          settings: { ...lobby.settings, maxYear: 2020, minYear: 2000 },
        });
      }
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("year-range-host"),
        settings: { minYear: 2025 },
      }),
    ).rejects.toThrow("Invalid minimum year");
  });

  test("updateSettings rejects maxYear below minYear", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("max-min-year-host"),
    });

    await t.run(async (ctx) => {
      const lobby = await ctx.db.query("lobbies").first();
      if (lobby) {
        await ctx.db.patch(lobby._id, {
          settings: { ...lobby.settings, maxYear: 2020, minYear: 2000 },
        });
      }
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("max-min-year-host"),
        settings: { maxYear: 1990 },
      }),
    ).rejects.toThrow("Invalid maximum year");
  });

  test("updateSettings rejects maxYear above 2030", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("max-max-year-host"),
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("max-max-year-host"),
        settings: { maxYear: 2031 },
      }),
    ).rejects.toThrow("Invalid maximum year");
  });

  test("updateSettings rejects when lobby not found", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code: "NOTFOUND",
        sessionId: asSessionId("not-found-session"),
        settings: { targetTimelineSize: 12 },
      }),
    ).rejects.toThrow("Lobby not found");
  });

  test("updateSettings rejects when lobby status is in_game", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("game-update-host"),
    });

    await t.run(async (ctx) => {
      const lobby = await ctx.db.query("lobbies").first();
      if (lobby) {
        await ctx.db.patch(lobby._id, { status: "in_game" });
      }
    });

    await expect(
      t.mutation(api.lobbies.updateSettings, {
        code,
        sessionId: asSessionId("game-update-host"),
        settings: { targetTimelineSize: 12 },
      }),
    ).rejects.toThrow("Cannot update settings for a lobby that is not in lobby status");
  });

  test("updateSettings is case insensitive for code", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("case-update-host"),
    });

    await t.mutation(api.lobbies.updateSettings, {
      code: code.toUpperCase(),
      sessionId: asSessionId("case-update-host"),
      settings: { targetTimelineSize: 12 },
    });

    const lobby = await t.query(api.lobbies.get, { code: code.toLowerCase() });
    expect(lobby?.settings.targetTimelineSize).toBe(12);
  });

  test("updateSettings allows host to toggle boolean settings", async () => {
    const t = convexTest(schema, modules);
    const { code } = await t.mutation(api.lobbies.create, {
      displayName: "Host",
      sessionId: asSessionId("toggle-host"),
    });

    await t.mutation(api.lobbies.updateSettings, {
      code,
      sessionId: asSessionId("toggle-host"),
      settings: { allowGuessTitleArtist: true, showLiveBets: false },
    });

    const lobby = await t.query(api.lobbies.get, { code });
    expect(lobby?.settings.allowGuessTitleArtist).toBe(true);
    expect(lobby?.settings.showLiveBets).toBe(false);
  });
});

test("public room snapshots never carry the credentials for another seat", async () => {
  const t = convexTest(schema, modules);
  const lobby = await factories.lobbies.create(t, "host-private", "Host");
  await factories.players.create(t, lobby.id, { sessionId: "guest-private" });
  const room = await t.query(api.lobbies.get, { code: lobby.record.code });
  const players = await t.query(api.players.list, { lobbyId: lobby.id });
  expect(room).not.toHaveProperty("hostSessionId");
  expect(players).toHaveLength(2);
  for (const player of players) {
    expect(player).not.toHaveProperty("sessionId");
  }
});

test("transfer by public player id requires no knowledge of another session", async () => {
  const t = convexTest(schema, modules);
  const sessionId = asSessionId("owner-id");
  const room = await factories.lobbies.create(t, sessionId, "Owner");
  const next = await factories.players.create(t, room.id, { sessionId: "secret-id" });
  const stranger = await factories.lobbies.create(t, "stranger-id", "Stranger");
  const args = { code: room.record.code, sessionId };
  await expect(
    t.mutation(api.lobbies.transferHost, { ...args, newHostPlayerId: stranger.hostPlayerId }),
  ).rejects.toThrow("New host player is not in this lobby");
  await t.mutation(api.lobbies.transferHost, { ...args, newHostPlayerId: next.id });
  expect(await t.query(api.players.list, { lobbyId: room.id })).toMatchObject([
    { isHost: false },
    { isHost: true },
  ]);
});

test("blood accepts a free tenth code and rejects ten collisions", () => {
  const step = (attempt: number, occupied: boolean) =>
    decide({
      code: {
        seed: 1,
        previous: { code: "AAAAAA", attempt, occupied },
      },
    });
  expect(decide({ code: { seed: 0 } })).toStrictEqual({
    code: "AAAAAA",
    attempt: 1,
    lookup: true,
    error: "",
  });
  expect(step(9, true)).toStrictEqual({ code: "BAAAAA", attempt: 10, lookup: true, error: "" });
  expect(step(10, false)).toStrictEqual({ code: "AAAAAA", attempt: 10, lookup: false, error: "" });
  expect(step(10, true)).toMatchObject({
    lookup: false,
    error: "Failed to generate unique lobby code",
  });
});

test.for([
  { action: "transfer", deadline: undefined, status: "paused" },
  { action: "leave", deadline: undefined, status: "paused" },
  { action: "transfer", deadline: 0, status: "active" },
  { action: "leave", deadline: 1, status: "active" },
])(
  "$action applies the promotion plan with deadline $deadline",
  async ({ action, deadline, status }) => {
    const t = convexTest(schema, modules);
    const sessionId = asSessionId("former");
    const { id, record, playerIds } = await factories.lobbies.createWithPlayers(t, sessionId, 1);
    const game = await factories.games.create(t, id, playerIds, { status: "paused" });
    await t.run((ctx) => ctx.db.patch(id, { hostTransferDeadline: deadline }));
    const { code } = record;
    const newHostPlayerId = playerIds[1];
    presenceTest.register(t);
    if (action === "leave") await t.mutation(api.lobbies.leave, { code, sessionId });
    else await t.mutation(api.lobbies.transferHost, { code, sessionId, newHostPlayerId });
    const lobby = await t.query(api.lobbies.get, { code });
    expect(lobby?.hostTransferDeadline).toBeUndefined();
    expect(lobby?.activeGameId).toBe(game.id);
    expect(await t.query(api.games.getCurrent, { lobbyId: id })).toMatchObject({
      status,
      startedAt: game.record.startedAt,
    });
    expect(
      (await t.query(api.players.list, { lobbyId: id })).filter((p) => p.isHost).map((p) => p._id),
    ).toStrictEqual([newHostPlayerId]);
    expect(
      decide({
        room: {
          input: {
            action,
            deadline,
            host: true,
            member: true,
            target: true,
            remaining: [{ id: newHostPlayerId, host: false }],
            status: "in_game",
          },
        },
      }),
    ).toMatchObject({
      promotion: {
        deadline: null,
        transition: deadline === undefined ? null : { before: "paused", after: "active" },
      },
    });
  },
);

test("entry uses the editable draft, then derives validation, saved values and navigation from raw input", () => {
  const name = "🌙".repeat(10);
  const padded = `\u00a0 ${name}\ufeff`;
  const state = { name: padded, code: "  aBc012\u3000", joining: true, busy: false };
  const step = (event: string, value = "", session = true) =>
    decide({ entry: { input: { state, session, event, value } } });
  expect(step("name", "  Sol ")).toMatchObject({ state: { name: "  Sol " }, command: "" });
  expect(step("code", "ab")).toMatchObject({ state: { code: "ab" }, command: "" });
  expect(step("join")).toMatchObject({
    state: { name, code: "ABC012", busy: true },
    command: "join",
    route: "/lobby/ABC012",
    error: "",
  });
  const finish = (event: string, value = "") =>
    decide({
      entry: {
        input: {
          state: { ...state, busy: true, joining: event === "joined", code: "ABC012", serial: 1 },
          event,
          value,
          token: 1,
          session: true,
        },
      },
    });
  expect(finish("joined")).toMatchObject({ command: "navigate", route: "/lobby/ABC012" });
  expect(finish("created", " abc234 ")).toMatchObject({
    command: "navigate",
    route: "/lobby/ABC234",
  });
  expect(finish("created", "abc/23")).toMatchObject({
    command: "",
    error: "failedToCreate",
    route: "",
  });
  expect(step("join", "", false)).toMatchObject({ command: "", error: "sessionError" });
});

test("stale lengths cannot override the name, code and session error order", () => {
  const submit = (name: string, length: number, code: string, session: boolean) =>
    decide({
      entry: {
        input: {
          state: { name, code, busy: false, joining: true },
          event: "join",
          value: "",
          length,
          session,
        },
      },
    });
  expect(submit(" \u00a0\ufeff", 3, "", false)).toMatchObject({
    error: "displayNameRequired",
    command: "",
  });
  expect(submit("🌙".repeat(10) + "x", 0, "", false)).toMatchObject({
    error: "displayNameLength",
    command: "",
  });
  for (const code of ["abc", "ßa234", "abı234", "ＡBC234", "ABC2345", "AB C23", "ABC-234"]) {
    expect(submit(" Sol ", 0, code, false)).toMatchObject({
      error: "invalidLobbyCode",
      command: "",
    });
  }
  expect(submit(" \u0085 ", 99, " ABC234 ", true)).toMatchObject({
    command: "join",
    state: { name: "\u0085" },
  });
});

test("create and join validate trimmed UTF-16 names before any writes", async () => {
  const t = convexTest(schema, modules);
  const sessionId = asSessionId("cloud");
  const guest = asSessionId("moon");
  const name = "🌙".repeat(10);
  const invalid = [" \u00a0\ufeff", name + "a", "x".repeat(19) + "🌙"];
  const error = "Display name must be between 1 and 20 characters";
  for (const displayName of invalid) {
    await expect(t.mutation(api.lobbies.create, { sessionId, displayName })).rejects.toThrow(error);
    await expect(
      t.mutation(api.lobbies.join, { sessionId, displayName, code: "" }),
    ).rejects.toThrow(error);
  }
  expect(await t.run((ctx) => ctx.db.query("lobbies").collect())).toStrictEqual([]);
  expect(await t.run((ctx) => ctx.db.query("players").collect())).toStrictEqual([]);
  const { code } = await t.mutation(api.lobbies.create, {
    sessionId,
    displayName: ` ${name}\u3000`,
  });
  const args = { code: `\ufeff${code.toLowerCase()} \t`, sessionId: guest };
  for (const displayName of invalid) {
    await expect(t.mutation(api.lobbies.join, { ...args, displayName })).rejects.toThrow(error);
  }
  const { lobbyId } = await t.mutation(api.lobbies.join, {
    ...args,
    displayName: " \u2009É Sol\ufeff",
  });
  const players = await t.query(api.players.list, { lobbyId });
  expect(players.map((p) => p.displayName)).toStrictEqual([name, "É Sol"]);
});

test("saved codes address the same room for reads, settings, transfer and leave without renaming legacy players", async () => {
  const t = convexTest(schema, modules);
  const sessionId = asSessionId("legacy");
  const legacy = "  Existing  ";
  const { id } = await factories.lobbies.create(t, sessionId, legacy, { code: "ISS012" });
  const code = "\u00a0iss012\ufeff";
  expect(await t.query(api.lobbies.get, { code })).toMatchObject({ _id: id, code: "ISS012" });
  for (const invalid of ["ıSS012", "Iß012", "IſS012"]) {
    expect(await t.query(api.lobbies.get, { code: invalid })).toBeNull();
    await expect(t.mutation(api.lobbies.leave, { sessionId, code: invalid })).rejects.toThrow(
      "Lobby not found",
    );
  }
  const guest = asSessionId("guest");
  await t.mutation(api.lobbies.join, { sessionId: guest, code, displayName: " Mira " });
  await t.mutation(api.lobbies.updateSettings, { sessionId, code, settings: { startingCoins: 4 } });
  expect(await t.query(api.lobbies.get, { code })).toMatchObject({
    settings: { startingCoins: 4 },
  });
  await t.mutation(api.lobbies.transferHost, { sessionId, code, newHostSessionId: guest });
  const players = await t.query(api.players.list, { lobbyId: id });
  expect(players.map((p) => [p.displayName, p.isHost])).toStrictEqual([
    [legacy, false],
    ["Mira", true],
  ]);
  presenceTest.register(t);
  await t.mutation(api.lobbies.leave, { sessionId: guest, code });
  expect(await t.query(api.players.list, { lobbyId: id })).toMatchObject([
    { displayName: legacy, isHost: true },
  ]);
});

test("pending room commands ignore edits until a failed request restores the submitted draft", () => {
  for (const joining of [false, true]) {
    const state = { joining, busy: true, serial: 1, name: "Nia", code: joining ? "ABC234" : "" };
    const step = (event: string, value: string) =>
      decide({ entry: { input: { state, event, value, session: true, token: 1 } } });
    for (const event of ["name", "code", "invalidCode", "cancel", "show", "create", "join"]) {
      expect(step(event, "Nina")).toMatchObject({ state, command: "", error: "", route: "" });
    }
    expect(step("failed", "")).toMatchObject({
      state: { ...state, busy: false },
      command: "",
      error: joining ? "failedToJoin" : "failedToCreate",
    });
  }
});

test("new seats start empty, even after a transfer and a rematch", async () => {
  const t = convexTest(schema, modules);
  await factories.tracks.createMany(t, 4);
  const creator = asSessionId("creator");
  const guest = asSessionId("guest");
  const next = asSessionId("next");
  const { code } = await t.mutation(api.lobbies.create, {
    sessionId: creator,
    displayName: "  Sol ",
  });
  const settings = (sessionId: typeof creator, startingCoins: number) =>
    t.mutation(api.lobbies.updateSettings, { code, sessionId, settings: { startingCoins } });
  await settings(creator, 7);
  const { lobbyId } = await t.mutation(api.lobbies.join, {
    code: code.toLowerCase(),
    sessionId: guest,
    displayName: "  Mar  ",
  });
  const roster = () => t.query(api.players.list, { lobbyId });
  const before = await roster();
  const empty = { coins: 0, timeline: [], timelineSize: 0 };
  expect(before).toMatchObject([
    { ...empty, displayName: "Sol", isHost: true },
    { ...empty, displayName: "Mar", isHost: false },
  ]);
  expect(await t.query(api.lobbies.get, { code })).not.toHaveProperty("hostSessionId");
  for (const row of before) expect(row).not.toHaveProperty("sessionId");
  const host = { lobbyId, sessionId: guest };
  await t.mutation(api.lobbies.transferHost, {
    code,
    sessionId: creator,
    newHostPlayerId: before[1]._id,
  });
  const roles = [
    { _id: before[0]._id, isHost: false },
    { _id: before[1]._id, isHost: true },
  ];
  expect(await roster()).toMatchObject(roles.map((role) => ({ ...role, ...empty })));
  const { gameId } = await t.mutation(api.games.start, host);
  expect(await roster()).toMatchObject(
    roles.map((role) => ({ ...role, coins: 7, timelineSize: 1 })),
  );
  await t.mutation(api.games.skipTurn, host);
  await t.mutation(api.games.skipTurn, host);
  await t.mutation(api.games.playAgain, { ...host, expectedGameId: gameId });
  await settings(guest, 4);
  await t.mutation(api.lobbies.join, { code, sessionId: next, displayName: "Luz" });
  expect(await roster()).toMatchObject([
    ...roles.map((role) => ({ ...role, ...empty, coins: 7 })),
    { ...empty, displayName: "Luz", isHost: false },
  ]);
  await t.mutation(api.games.start, host);
  const dealt = await roster();
  expect(dealt).toHaveLength(3);
  for (const row of dealt) {
    expect(row.coins).toBe(4);
    expect(row.timeline).toHaveLength(1);
  }
});

test("invalid names take precedence over a missing lobby or an existing seat", async () => {
  const t = convexTest(schema, modules);
  const sessionId = asSessionId("member");
  const room = await t.mutation(api.lobbies.create, { sessionId, displayName: "Sol" });
  for (const code of ["!", room.code]) {
    for (const displayName of ["  ", "x".repeat(21)]) {
      await expect(t.mutation(api.lobbies.join, { sessionId, code, displayName })).rejects.toThrow(
        "Display name must be between 1 and 20 characters",
      );
    }
  }
});

test("blood prepares a new lobby only for the creator and empty seats for both roles", () => {
  const prepare = (action: string, name: string) =>
    decide({ room: { input: { action, name, host: false, status: "" } } });
  const seat = { coins: 0, timeline: [], timelineSize: 0, displayName: "Sol" };
  expect(prepare("create", " Sol ")).toMatchObject({
    error: "",
    lobby: { status: "lobby", settings: DEFAULT_SETTINGS },
    seat: { ...seat, isHost: true },
  });
  expect(prepare("prepareJoin", " Sol ")).toMatchObject({
    error: "",
    lobby: null,
    seat: { ...seat, isHost: false },
  });
  for (const action of ["create", "prepareJoin"]) {
    expect(prepare(action, " ")).toMatchObject({
      error: "Display name must be between 1 and 20 characters",
      lobby: null,
      seat: null,
    });
  }
});
