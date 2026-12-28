import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import { internal } from "./_generated/api";
import { importPlaylist } from "./catalog_admin";
import { fetchSpotifyPlaylist } from "./lib/spotify_fetcher";
import { deriveCatalogTracks } from "./lib/spotify";
import { resolveCatalogPlaybackReferences } from "./lib/playback_resolver";
import schema from "./schema";
import { modules } from "./test.setup";

const playlistInput = "CloudCountFable0000123";
const credentials = { token: "fictional" };
const marker = "private-provider-detail";
const args = {
  playlistInput,
  spotifyToken: credentials.token,
  youtubeApiKey: "fictional",
  replaceExisting: true,
};
const next = (offset: number) =>
  `https://api.spotify.com/v1/playlists/${playlistInput}/tracks?offset=${offset}`;
const itemsNext = next(1).replace("/tracks?", "/items?");
const row = (index: number) => ({
  track: {
    id: `item-${index}`,
    name: `Azure Reed ${index}`,
    artists: [{ name: "Tiny Nacre" }],
    album: { release_date: "1998" },
  },
});
const page = (total: number, cursor: unknown = null) => ({ items: [row(0)], total, next: cursor });

async function catalog() {
  const t = convexTest(schema, modules);
  const read = () => t.query(internal.tracks.list, {});
  await t.mutation(internal.catalog_admin.replaceCatalog, {
    tracks: [{ title: "Scarlet Seed", artist: "Violet Thermos", year: 1981 }],
  });
  const before = await read();
  let writes = 0;
  const run = (fetchFn: typeof fetch, options: Partial<typeof args & { dryRun: boolean }> = {}) =>
    importPlaylist({ ...args, ...options }, fetchFn, async (batch) => {
      writes++;
      return await t.mutation(internal.catalog_admin.replaceCatalog, batch);
    });
  return { read, run, before, writes: () => writes };
}

const incomplete: [string, unknown, unknown?][] = [
  ["no completeness evidence", { items: [row(0)] }],
  ["unconfirmed tail", { items: [row(0)], next: next(1) }, { items: [row(1)] }],
  ["foreign items origin", page(2, itemsNext.replace("api.spotify.com", "example.invalid"))],
  ["wrong items path", page(2, itemsNext.replace(playlistInput, "OtherCloud"))],
  ["items userinfo", page(2, itemsNext.replace("api.spotify.com", "fiction@api.spotify.com"))],
  ["items fragment", page(2, itemsNext + "#frag")],
  ["duplicate items offset", page(2, itemsNext + "&offset=1")],
  ["skipped items offset", page(2, itemsNext.replace("offset=1", "offset=2"))],
  ["short first page", page(2)],
  ["short tail", page(3, next(1)), page(3)],
  ["omitted total", page(3, next(1)), { items: [row(1)] }],
  ["shrinking total", page(3, next(1)), page(2)],
  ["growing total", page(2, next(1)), { items: [row(1), row(2)], total: 3 }],
  ["missing list", page(2, next(1)), { total: 2 }],
  ["empty tail", page(2, next(1)), { items: [] }],
  ["no progress", { items: [], next: next(1) }],
  ["repeated cursor", page(3, next(1)), page(3, next(1))],
  ["skipped cursor", page(3, next(2))],
  ["duplicate offset", page(2, next(1) + "&offset=1")],
  ["wrong playlist", page(2, next(1).replace(playlistInput, "AnotherFable0000123"))],
  ["foreign cursor", page(2, next(1).replace("api.spotify.com", "example.invalid"))],
  ["invalid cursor", page(2, 3)],
  ["empty cursor", page(2, "")],
  ["invalid total", page(-1)],
  ["fractional total", page(1.5)],
  ["null total", { items: [row(0)], total: null }],
  ["more rows than announced", page(0)],
  ["over the action limit", page(501, next(1))],
  ["late provider failure", page(2, next(1)), new Response(marker, { status: 503 })],
];
for (const [label, first, last] of incomplete) {
  test(`rejects ${label} before lookup or persistence`, async () => {
    const { read, run, before, writes } = await catalog();
    let calls = 0;
    await expect(
      run(async () => {
        calls++;
        if (calls === 1) return Response.json({ tracks: first });
        if (calls > 2 || last === undefined) throw new Error(marker);
        return last instanceof Response ? last : Response.json(last);
      }),
    ).rejects.toThrow(/Spotify/);
    expect(calls).toBe(last === undefined ? 1 : 2);
    expect(writes()).toBe(0);
    expect(await read()).toStrictEqual(before);
  });
}

function playlistFixture(request: Request) {
  if (request.redirect !== "error") throw new Error(marker);
  const url = new URL(request.url);
  if (url.hostname === "www.googleapis.com") {
    if (url.searchParams.get("q")?.includes("Reed 1")) throw new Error(marker);
    return Response.json({ items: [{ id: { videoId: "unavailable" } }] });
  }
  if (url.searchParams.has("offset"))
    return Response.json({
      next: null,
      items: [row(0), row(1), null, { track: { ...row(2).track, album: {} } }],
    });
  return Response.json({ tracks: { items: [row(0)], next: next(1) } });
}

test("complete metadata permits explicit replacement with only resolved rows", async () => {
  const { read, run, before, writes } = await catalog();
  const exercise = (options?: Partial<typeof args & { dryRun: boolean }>) =>
    run(async (input, init) => playlistFixture(new Request(input, init)), options);
  for (const options of [{ dryRun: true }, { replaceExisting: false }]) {
    const preview = await exercise(options);
    expect(preview).toMatchObject({
      totalExamined: 5,
      validCount: 2,
      unavailableCount: 1,
      duplicateCount: 1,
      malformedCount: 1,
      resolvedCount: 1,
      unresolvedCount: 1,
      importedCount: 0,
      replaceResult: null,
    });
    expect(JSON.stringify(preview)).not.toContain(marker);
    expect(await read()).toStrictEqual(before);
  }
  expect(writes()).toBe(0);
  const result = await exercise();
  expect(result.replaceResult).toMatchObject({ deletedCount: 1, importedCount: 1 });
  expect(await read()).toMatchObject([
    { _id: result.replaceResult?.trackIds[0], title: "Azure Reed 0" },
  ]);
});

test("the embed cap counts malformed rows and never invents a year", async () => {
  const trackList = [
    null,
    { title: "Azure Reed", subtitle: "Tiny Nacre", uri: "spotify:track:fiction" },
    {},
  ];
  const json = JSON.stringify({
    props: { pageProps: { state: { data: { entity: { trackList } } } } },
  });
  const result = await fetchSpotifyPlaylist(playlistInput, {
    maxTracks: 2,
    fetchFn: async () => new Response(`<script id="__NEXT_DATA__">${json}</script>`),
  });
  expect(deriveCatalogTracks(result.items)).toMatchObject({
    totalExamined: 2,
    unavailableCount: 1,
    malformed: [{ index: 1, reason: "missing_release_year" }],
  });
});

for (const auth of [credentials, { clientId: "fictional", clientSecret: "fictional" }, {}]) {
  test(`sanitizes thrown, malformed and refused responses with ${Object.keys(auth).join(",") || "embed"}`, async () => {
    for (const response of [
      null,
      new Response(marker),
      new Response(marker, { status: 429, statusText: marker }),
    ]) {
      let redirect;
      const pending = fetchSpotifyPlaylist(playlistInput, {
        credentials: auth,
        fetchFn: async (_, init) => {
          redirect = init?.redirect;
          if (!response) throw new Error(marker);
          return response;
        },
      });
      await expect(pending).rejects.toThrow(/Spotify/);
      await expect(pending).rejects.not.toThrow(marker);
      expect(redirect).toBe("error");
    }
  });
}

for (const concurrency of [1, 2, 4, 10]) {
  test(`reverse completion keeps original order at concurrency ${concurrency}`, async () => {
    const tracks = deriveCatalogTracks(Array.from({ length: 13 }, (_, i) => row(i))).validTracks;
    const pending: (() => void)[] = [];
    let peak = 0;
    const result = await resolveCatalogPlaybackReferences(
      tracks,
      async ({ spotifyTrackId }) => {
        const index = Number(spotifyTrackId?.slice(5));
        await new Promise<void>((done) => {
          pending.push(done);
          peak = Math.max(peak, pending.length);
          if (pending.length === concurrency || index === 12)
            while (pending.length) pending.pop()?.();
        });
        if (index % 3 === 2) throw new Error(marker);
        return index % 3 === 1 ? null : "unavailable";
      },
      { concurrency },
    );
    expect(peak).toBe(concurrency);
    expect(result.resolvedTracks.map((t) => t.title)).toStrictEqual(
      tracks.filter((_, i) => i % 3 === 0).map((t) => t.title),
    );
    expect(result.unresolvedTracks.map((t) => t.track)).toStrictEqual(
      tracks.filter((_, i) => i % 3 !== 0),
    );
    expect(JSON.stringify(result)).not.toContain(marker);
  });
}

test("a nested first page cannot hide an outer total or next cursor", async () => {
  const { read, run, before, writes } = await catalog();
  const tracks = { items: [row(0)] };
  for (const raw of [
    { tracks, items: { ...tracks, total: 1 } },
    { items: { ...tracks, total: 1 }, total: 2 },
    { tracks, total: 2 },
    { tracks, next: "https://example.invalid/never" },
    { tracks: { ...tracks, next: null }, next: next(1) },
  ]) {
    let calls = 0;
    await expect(
      run(async () => {
        calls++;
        if (calls > 1) throw new Error(marker);
        return Response.json(raw);
      }),
    ).rejects.toThrow(/Spotify/);
    expect(calls).toBe(1);
  }
  expect(writes()).toBe(0);
  expect(await read()).toStrictEqual(before);
});

test("a valid outer cursor preserves duplicate rows and stops at the cap", async () => {
  let calls = 0;
  const result = await fetchSpotifyPlaylist(playlistInput, {
    credentials,
    maxTracks: 2,
    fetchFn: async () => {
      calls++;
      if (calls === 1)
        return Response.json({ tracks: { items: [row(0)] }, next: next(1), total: 3 });
      return Response.json({ items: [row(0)], next: next(2), total: 3 });
    },
  });
  expect(calls).toBe(2);
  expect(deriveCatalogTracks(result.items)).toMatchObject({
    totalExamined: 2,
    validCount: 1,
    duplicateCount: 1,
  });
});

test("imports current playlist items and flat continuation in provider order", async () => {
  const { run, read, writes } = await catalog();
  const requests: URL[] = [];
  const result = await run(async (input) => {
    const url = new URL(new Request(input).url);
    if (url.hostname === "www.googleapis.com")
      return Response.json({ items: [{ id: { videoId: "unavailable" } }] });
    requests.push(url);
    if (requests.length === 1)
      return Response.json({
        name: "Sky Notes",
        items: { items: [{ item: row(3).track }], offset: 0, total: 5, next: itemsNext },
      });
    return Response.json({
      items: [
        { item: row(3).track },
        { item: null, track: row(4).track },
        { item: { ...row(2).track, album: {} } },
        { item: row(1).track },
      ],
      offset: 1,
      total: 5,
      next: null,
    });
  });
  expect(requests).toHaveLength(2);
  expect(requests[0].searchParams.get("fields")).toBe(
    "name,items(items(is_local,item(id,name,type,is_local,is_playable,duration_ms,artists(name),album(name,release_date))),next,offset,total)",
  );
  expect(requests[1].href).toBe(itemsNext);
  expect(result).toMatchObject({
    playlistName: "Sky Notes",
    totalExamined: 5,
    validCount: 2,
    unavailableCount: 1,
    duplicateCount: 1,
    malformedCount: 1,
    resolvedCount: 2,
    importedCount: 2,
  });
  expect(writes()).toBe(1);
  expect(await read()).toMatchObject(
    [3, 1].map((i, index) => ({
      _id: result.replaceResult?.trackIds[index],
      title: `Azure Reed ${i}`,
    })),
  );
});

test("unconfirmed previews and empty pages leave the catalog untouched", async () => {
  const { run, before, writes, read } = await catalog();
  for (const options of [{ dryRun: true }, { replaceExisting: false }]) {
    const result = await run(
      async (input) =>
        new URL(new Request(input).url).hostname === "www.googleapis.com"
          ? Response.json({ items: [{ id: { videoId: "unavailable" } }] })
          : Response.json({ items: [row(0)] }),
      options,
    );
    expect(result).toMatchObject({ validCount: 1, importedCount: 0 });
  }
  for (const paging of [{ total: 0 }, { next: null }, {}]) {
    expect(await run(async () => Response.json({ items: [], ...paging }))).toMatchObject({
      totalExamined: 0,
      replaceResult: null,
    });
  }
  expect(writes()).toBe(0);
  expect(await read()).toStrictEqual(before);
});

test("an earlier total can establish completeness on a tail without a cursor", async () => {
  const { run } = await catalog();
  let pageNumber = 0;
  const report = await run(async (input) => {
    if (new URL(new Request(input).url).hostname === "www.googleapis.com")
      return Response.json({ items: [{ id: { videoId: "unavailable" } }] });
    return Response.json(pageNumber++ === 0 ? page(2, next(1)) : { items: [row(1)] });
  });
  expect(report.importedCount).toBe(2);
});
