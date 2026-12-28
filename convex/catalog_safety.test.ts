import presenceTest from "@convex-dev/presence/test";
import { convexTest } from "convex-test";
import { expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { importPlaylist } from "./catalog_admin";
import { asSessionId } from "./lib/sessions";
import schema from "./schema";
import { modules } from "./test.setup";

const tracks = Array.from({ length: 6 }, (_, i) => ({
  title: `Fiction ${i}`,
  artist: "Cloud Count",
  year: 1971 + i,
  youtubeVideoId: "unavailable",
}));
const csvContent =
  "row|title|artist|other|a|b|c|d|e|f|g|date\n1|Scarlet Seed|Violet Thermos|||||||||1981";
async function room(count = 6) {
  const t = convexTest(schema, modules);
  presenceTest.register(t);
  const sessionId = asSessionId("host");
  const guest = asSessionId("guest");
  const { code } = await t.mutation(api.lobbies.create, { displayName: "Sky", sessionId });
  const { lobbyId } = await t.mutation(api.lobbies.join, {
    code,
    displayName: "Sea",
    sessionId: guest,
  });
  const host = { sessionId, lobbyId };
  const read = () => t.query(internal.tracks.list, {});
  const replace = () =>
    t.mutation(internal.catalog_admin.replaceCatalog, { tracks: tracks.slice(0, count) });
  await replace();
  const start = async () => {
    const { gameId, roundId } = await t.mutation(api.games.start, host);
    const round = await t.query(api.rounds.getCurrent, { lobbyId });
    const me = await t.query(api.players.getMe, host);
    const mine = round?.turnPlayerId === me?._id;
    const turn = { lobbyId, roundId, sessionId: mine ? sessionId : guest };
    const other = { lobbyId, roundId, sessionId: mine ? guest : sessionId };
    return { gameId, turn, other, roundId };
  };
  return { t, host, code, guest, read, replace, start };
}

async function gameAt(phase: string) {
  const { t, host, guest, read, start, replace, code } = await room(phase === "finished" ? 3 : 6);
  const { gameId, turn, other, roundId } = await start();
  const args = { ...host, roundId };
  const place = async () => {
    await t.mutation(api.rounds.setPlacementPreview, { ...turn, proposedIndex: 0 });
    await t.mutation(api.rounds.submitPlacement, turn);
  };
  const resolve = async () => {
    await t.mutation(api.rounds.declineBet, other);
    await t.mutation(api.games.resolveRound, args);
  };
  if (phase === "paused") await t.run((ctx) => ctx.db.patch(gameId, { status: "paused" }));
  if (phase !== "placing" && phase !== "paused") await place();
  if (phase === "resolved" || phase === "finished") await resolve();
  if (phase === "finished") await t.mutation(api.games.resolveAndNext, args);
  const continueGame = async () => {
    if (phase === "paused") await t.run((ctx) => ctx.db.patch(gameId, { status: "active" }));
    if (phase === "placing" || phase === "paused") await place();
    if (phase !== "resolved" && phase !== "finished") await resolve();
    if (phase !== "finished") await t.mutation(api.games.resolveAndNext, args);
    else await t.mutation(api.games.playAgain, host);
  };
  return { t, code, read, replace, continueGame, host, guest, gameId };
}

for (const phase of ["placing", "betting", "paused", "resolved", "finished"]) {
  test(`destructive imports preserve the catalog during ${phase}`, async () => {
    const { t, code, read, replace, continueGame } = await gameAt(phase);
    const before = await read();
    await expect(replace()).rejects.toThrow("catalog is in use");
    await expect(
      t.mutation(internal.import_tracks.importTracksFromCsv, { tracks, clearExisting: true }),
    ).rejects.toThrow("catalog is in use");
    await expect(
      t.mutation(internal.import_tracks.parseAndImportCsv, { csvContent, clearExisting: true }),
    ).rejects.toThrow("catalog is in use");
    await expect(t.mutation(internal.seed.seed, {})).rejects.toThrow("catalog is in use");
    expect(await read()).toStrictEqual(before);
    await t.mutation(api.tracks.importTracks, { tracks: tracks.slice(0, 1) });
    expect(await read()).toHaveLength(before.length + 1);
    await continueGame();
    expect(await t.query(api.lobbies.get, { code })).toMatchObject({
      status: phase === "finished" ? "lobby" : "in_game",
    });
  });
}

for (const exit of ["closed", "orphan", "rematch"]) {
  test(`a ${exit} leaves no reachable game blocking maintenance`, async () => {
    const { t, host, code, guest, start, replace } = await room(3);
    const { roundId, turn, other } = await start();
    if (exit === "closed") {
      await t.mutation(api.lobbies.leave, { code, sessionId: guest });
      await t.mutation(api.lobbies.leave, { code, sessionId: host.sessionId });
    } else if (exit === "orphan") await t.run((ctx) => ctx.db.delete(host.lobbyId));
    else {
      await t.mutation(api.rounds.setPlacementPreview, { ...turn, proposedIndex: 0 });
      await t.mutation(api.rounds.submitPlacement, turn);
      await t.mutation(api.rounds.declineBet, other);
      await t.mutation(api.games.resolveRound, { ...host, roundId });
      await t.mutation(api.games.resolveAndNext, { ...host, roundId });
      await t.mutation(api.games.playAgain, host);
    }
    expect((await replace()).deletedCount).toBe(3);
  });
}
for (const owner of ["seed", "another player"]) {
  test(`seeding cannot overwrite TEST01 held by ${owner}`, async () => {
    const { t, host, read } = await room();
    if (owner === "seed") await t.mutation(internal.seed.seed, {});
    else await t.run((ctx) => ctx.db.patch(host.lobbyId, { code: "TEST01" }));
    const before = await read();
    const prior = await t.query(api.lobbies.get, { code: "TEST01" });
    await expect(t.mutation(internal.seed.seed, {})).rejects.toThrow("TEST01");
    expect(await read()).toStrictEqual(before);
    expect(
      await t.run((ctx) =>
        ctx.db
          .query("lobbies")
          .withIndex("by_code", (q) => q.eq("code", "TEST01"))
          .collect(),
      ),
    ).toMatchObject([{ _id: prior?._id }]);
  });
}

test("starting a game during playback lookup blocks the subsequent replacement", async () => {
  const { t, start, read, host } = await room();
  const before = await read();
  const attempt = importPlaylist(
    {
      playlistInput: "CloudCountFable0000123",
      replaceExisting: true,
      spotifyToken: "fixture",
      youtubeApiKey: "fixture",
    },
    async (input) => {
      if (new URL(new Request(input).url).hostname === "www.googleapis.com") {
        await start();
        return Response.json({ items: [{ id: { videoId: "unavailable" } }] });
      }
      const track = {
        id: "seed",
        name: "Scarlet Seed",
        artists: [{ name: "Violet Thermos" }],
        album: { release_date: "1981" },
      };
      return Response.json({ tracks: { items: [{ track }], total: 1 } });
    },
    async (batch) => await t.mutation(internal.catalog_admin.replaceCatalog, batch),
  );
  await expect(attempt).rejects.toThrow("catalog is in use");
  expect(await read()).toStrictEqual(before);
  expect(await t.query(api.rounds.getCurrent, { lobbyId: host.lobbyId })).not.toBeNull();
});

const day = 24 * 60 * 60 * 1000;
async function retirement(phase = "finished") {
  const roomState = await gameAt(phase);
  const { t, host, gameId } = roomState;
  const { lobbyId } = host;
  const connect = (sessionId: string, connection = "first") =>
    t.mutation(api.presence.sendHeartbeat, { roomId: lobbyId, sessionId, connection });
  const drop = (token: { sessionToken: string }) =>
    t.mutation(api.presence.disconnectPresence, token);
  const retire = () =>
    t.mutation(internal.games.retireAbandoned, { lobbyId, expectedGameId: gameId });
  const results = () => t.query(api.games.getResults, { lobbyId });
  return { ...roomState, lobbyId, connect, drop, retire, results };
}

test("abandoned standings can be retired only after every tab has stayed offline for a day", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const { t, code, lobbyId, host, guest, connect, drop, retire, results, replace } =
      await retirement();
    const prior = await results();
    expect(prior?.rounds[0].track).toMatchObject({ artist: "Cloud Count" });
    const hostTab = await connect(host.sessionId);
    vi.setSystemTime(Date.now() + day);
    await expect(retire()).rejects.toThrow("inactivity");
    const guestTab = await connect(guest);
    const second = await connect(guest, "second");
    await drop(guestTab);
    await drop(hostTab);
    vi.setSystemTime(Date.now() + day);
    await expect(retire()).rejects.toThrow("inactivity");
    await drop(second);
    vi.setSystemTime(Date.now() + day);
    const returning = await connect(guest);
    await expect(retire()).rejects.toThrow("inactivity");
    await drop(returning);
    vi.setSystemTime(Date.now() + day - 1);
    await expect(retire()).rejects.toThrow("inactivity");
    expect(await results()).toStrictEqual(prior);
    vi.setSystemTime(Date.now() + 1);
    await expect(replace()).rejects.toThrow("catalog is in use");
    await retire();
    await expect(retire()).rejects.toThrow("changed");
    expect(await results()).toBeNull();
    expect(await t.query(api.lobbies.get, { code })).toMatchObject({
      status: "lobby",
      _id: lobbyId,
    });
    for (const sessionId of [host.sessionId, guest]) {
      expect(await t.query(api.players.getMe, { lobbyId, sessionId })).toMatchObject({
        timeline: [],
        timelineSize: 0,
      });
      await connect(sessionId);
    }
    expect((await replace()).deletedCount).toBe(3);
    await t.mutation(api.games.start, host);
    await expect(retire()).rejects.toThrow("changed");
    await expect(replace()).rejects.toThrow("catalog is in use");
  } finally {
    vi.useRealTimers();
  }
});

test("unknown presence and mismatched or incomplete game records cannot prove abandonment", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const { t, host, guest, connect, drop, retire, gameId, replace, results } = await retirement();
    const prior = await results();
    await drop(await connect(host.sessionId));
    vi.setSystemTime(Date.now() + day);
    await expect(retire()).rejects.toThrow("inactivity");
    await drop(await connect(guest));
    vi.setSystemTime(Date.now() + day);
    const other = await t.mutation(api.lobbies.create, {
      sessionId: asSessionId("other"),
      displayName: "Hill",
    });
    const otherRoom = await t.query(api.lobbies.get, other);
    if (!otherRoom) throw new Error("Missing second room");
    await t.run((ctx) => ctx.db.patch(gameId, { lobbyId: otherRoom._id }));
    await expect(retire()).rejects.toThrow("changed");
    await t.run((ctx) => ctx.db.patch(gameId, { lobbyId: host.lobbyId, endedAt: undefined }));
    await expect(retire()).rejects.toThrow("inactivity");
    await t.run((ctx) => ctx.db.patch(gameId, { endedAt: Date.now() }));
    await expect(retire()).rejects.toThrow("inactivity");
    await expect(replace()).rejects.toThrow("catalog is in use");
    expect((await results())?.rounds).toStrictEqual(prior?.rounds);
  } finally {
    vi.useRealTimers();
  }
});

for (const phase of ["placing", "paused"]) {
  test(`offline ${phase} games cannot be retired`, async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { host, guest, connect, drop, retire, replace, continueGame } = await retirement(phase);
      const hostTab = await connect(host.sessionId);
      await drop(await connect(guest));
      await drop(hostTab);
      vi.setSystemTime(Date.now() + day);
      await expect(retire()).rejects.toThrow("finished");
      await expect(replace()).rejects.toThrow("catalog is in use");
      await continueGame();
    } finally {
      vi.useRealTimers();
    }
  });
}
