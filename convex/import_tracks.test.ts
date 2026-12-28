import { decide } from "../engine/bridge/wasm";
import { ConvexError } from "convex/values";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";

import { internal } from "./_generated/api";
import { parseCsvLine, parseCsvTracks, parseDurationToMs, parseYear } from "./import_tracks";
import { validateTrackItem } from "./lib/track_validation";
import schema from "./schema";
import { modules } from "./test.setup";

const HEADER =
  "index|title|artist|album|albumArtist|duration|pos|durationMs|num|disc|id|year|x|x|x|x|x|x|x|spotify|mbid";

function csvRow(overrides: Record<number, string> = {}): string {
  const fields = [
    "1",
    "Imagine",
    "John Lennon",
    "Imagine",
    "John Lennon",
    "183",
    "1",
    "183000",
    "1",
    "1",
    "id",
    "1971-09-09",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
  ];
  for (const [index, value] of Object.entries(overrides)) {
    fields[Number(index)] = value;
  }
  return fields.join("|");
}

describe("parseYear", () => {
  test("parses ISO date year", () => {
    expect(parseYear("1987-05-01")).toBe(1987);
  });

  test("parses bare quoted year", () => {
    expect(parseYear('"1999"')).toBe(1999);
  });

  test("defaults placeholder date to 2000", () => {
    expect(parseYear("0000-00-00")).toBe(2000);
  });

  test("defaults missing value to 2000", () => {
    expect(parseYear(undefined)).toBe(2000);
  });

  test("defaults garbage to 2000", () => {
    expect(parseYear("not-a-date")).toBe(2000);
  });
});

describe("parseDurationToMs", () => {
  test("returns undefined for missing duration", () => {
    expect(parseDurationToMs(undefined)).toBeUndefined();
  });

  test("parses minutes:seconds to milliseconds", () => {
    expect(parseDurationToMs("3:45")).toBe(225_000);
  });

  test("parses hours:minutes:seconds to milliseconds", () => {
    expect(parseDurationToMs("1:02:03")).toBe(3_723_000);
  });

  test("parses raw millisecond strings", () => {
    expect(parseDurationToMs("183000")).toBe(183_000);
  });

  test("rejects malformed durations", () => {
    expect(parseDurationToMs("abc")).toBeUndefined();
    expect(parseDurationToMs("1:2:3:4")).toBeUndefined();
    expect(parseDurationToMs("x:30")).toBeUndefined();
  });
});

describe("parseCsvLine", () => {
  test("parses a full row", () => {
    const item = parseCsvLine(csvRow());
    expect(item).toMatchObject({
      artist: "John Lennon",
      durationMs: 183_000,
      title: "Imagine",
      year: 1971,
    });
  });

  test("parses colon duration in the duration column", () => {
    const item = parseCsvLine(csvRow({ 7: "3:45" }));
    expect(item?.durationMs).toBe(225_000);
  });

  test("returns null for blank and short rows", () => {
    expect(parseCsvLine("")).toBeNull();
    expect(parseCsvLine("   \t ")).toBeNull();
    expect(parseCsvLine("a|b|c")).toBeNull();
  });

  test("returns null when artist is missing", () => {
    const item = parseCsvLine(csvRow({ 2: "" }));
    expect(item).toBeNull();
  });

  test("strips surrounding quotes", () => {
    const item = parseCsvLine(csvRow({ 1: '"Imagine"', 11: '"1971-01-01"' }));
    expect(item?.title).toBe("Imagine");
    expect(item?.year).toBe(1971);
  });

  test("keeps optional ids when present", () => {
    const item = parseCsvLine(csvRow({ 19: "spotify-id", 20: "mbid-123" }));
    expect(item?.spotifyTrackId).toBe("spotify-id");
    expect(item?.mbid).toBe("mbid-123");
  });
});

describe("parseCsvTracks", () => {
  test("skips header and blank lines", () => {
    const tracks = parseCsvTracks([HEADER, csvRow(), "", csvRow({ 1: "Jealous Guy" })].join("\n"));
    expect(tracks).toHaveLength(2);
    expect(tracks[0]?.title).toBe("Imagine");
    expect(tracks[1]?.title).toBe("Jealous Guy");
  });

  test("returns empty list for header-only input", () => {
    expect(parseCsvTracks(HEADER)).toStrictEqual([]);
  });
});

describe("validateTrackItem", () => {
  function baseItem(): Parameters<typeof validateTrackItem>[0] {
    return { artist: "Artist", title: "Title", year: 1990 };
  }

  test("accepts a valid item", () => {
    expect(() => validateTrackItem(baseItem())).not.toThrow();
  });

  test("rejects empty title", () => {
    expect(() => validateTrackItem({ ...baseItem(), title: "  " })).toThrow(ConvexError);
  });

  test("rejects empty artist", () => {
    expect(() => validateTrackItem({ ...baseItem(), artist: "" })).toThrow(ConvexError);
  });

  test("rejects out-of-range years", () => {
    expect(() => validateTrackItem({ ...baseItem(), year: 1899 })).toThrow(ConvexError);
    expect(() => validateTrackItem({ ...baseItem(), year: 2031 })).toThrow(ConvexError);
  });

  test("rejects blank optional ids", () => {
    expect(() => validateTrackItem({ ...baseItem(), mbid: " " })).toThrow(ConvexError);
    expect(() => validateTrackItem({ ...baseItem(), youtubeVideoId: "" })).toThrow(ConvexError);
  });

  test("rejects negative durations", () => {
    expect(() => validateTrackItem({ ...baseItem(), durationMs: -1 })).toThrow(ConvexError);
  });
});

describe("importTracksFromCsv", () => {
  test("imports valid tracks and flags invalid ones", async () => {
    const t = convexTest(schema, modules);

    const result = await t.mutation(internal.import_tracks.importTracksFromCsv, {
      tracks: [
        { artist: "Artist", title: "Good", year: 1990 },
        { artist: "", title: "Bad", year: 1990 },
      ],
    });

    expect(result.importedCount).toBe(1);
    expect(result.hasErrors).toBe(true);
    expect(result.skippedCount).toBe(1);
  });

  test("clears existing tracks when requested", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.import_tracks.importTracksFromCsv, {
      tracks: [{ artist: "First", title: "First", year: 1990 }],
    });

    const result = await t.mutation(internal.import_tracks.importTracksFromCsv, {
      clearExisting: true,
      tracks: [{ artist: "Second", title: "Second", year: 1991 }],
    });

    expect(result.deletedCount).toBe(1);
    expect(result.importedCount).toBe(1);
  });

  test("rejects an empty batch", async () => {
    const t = convexTest(schema, modules);

    await expect(
      t.mutation(internal.import_tracks.importTracksFromCsv, { tracks: [] }),
    ).rejects.toThrow("At least one track must be provided");
  });
});

test("a malformed CSV replacement cannot erase a working catalog", async () => {
  const t = convexTest(schema, modules);
  const tracks = [{ artist: "Cloud Count", title: "Fiction", year: 1981 }];
  await t.mutation(internal.import_tracks.importTracksFromCsv, { tracks });
  const before = await t.query(internal.tracks.list);
  await expect(
    t.mutation(internal.import_tracks.importTracksFromCsv, {
      clearExisting: true,
      tracks: [...tracks, { artist: "Cloud Count", title: "Invalid", year: 1880 }],
    }),
  ).rejects.toThrow("Track year");
  expect(await t.query(internal.tracks.list)).toStrictEqual(before);
});

test("raw pipe input and stored records agree on quoted fields, missing rows and rejected replacements", async () => {
  const t = convexTest(schema, modules);
  const row = (title: string, artist: string, year: string) =>
    csvRow({ 1: title, 2: artist, 7: '"1:02.5"', 11: year, 19: "  sky ", 20: "  " });
  const valid = row(' "Círculo | ""Norte""" ', '" Äire "', '"1997-05"');
  const invalid = row("Old", "Fiction", "1800");
  const csvContent = [
    HEADER,
    "",
    "short",
    row("", "Missing", "1990"),
    valid,
    invalid,
    row("South", "Río", "0000-00-00"),
  ].join("\r\n");
  const expected = {
    title: 'Círculo | "Norte"',
    artist: "Äire",
    durationMs: 62500,
    year: 1997,
    spotifyTrackId: "sky",
  };
  const result = await t.mutation(internal.import_tracks.parseAndImportCsv, { csvContent });
  expect(result).toMatchObject({
    importedCount: 2,
    skippedCount: 1,
    deletedCount: 0,
    hasErrors: true,
    message: "Import completed with some errors",
  });
  const before = await t.query(internal.tracks.list);
  expect(before).toMatchObject([
    {
      title: expected.title,
      artist: expected.artist,
      durationMs: 62500,
      year: 1997,
      externalIds: { spotifyTrackId: "sky" },
      links: { spotifyUrl: "https://open.spotify.com/track/sky" },
    },
    { title: "South", year: 2000 },
  ]);
  expect(decide({ csv: { content: csvContent, replace: false } })).toMatchObject({
    accepted: [expected, { title: "South", year: 2000 }],
    skipped: 1,
    partial: true,
    clear: false,
  });
  await expect(
    t.mutation(internal.import_tracks.parseAndImportCsv, { csvContent, clearExisting: true }),
  ).rejects.toThrow("Track year must be between 1900 and 2030");
  await expect(
    t.mutation(internal.import_tracks.parseAndImportCsv, {
      csvContent: HEADER + "\nshort",
      clearExisting: true,
    }),
  ).rejects.toThrow("No valid tracks found in CSV");
  expect(await t.query(internal.tracks.list)).toStrictEqual(before);
});

test("an unterminated quoted field cannot silently truncate a replacement", async () => {
  const t = convexTest(schema, modules);
  const row = csvRow({ 1: "Sample", 2: "Rain", 11: "2011" });
  await t.mutation(internal.import_tracks.parseAndImportCsv, {
    csvContent: [HEADER, row].join("\n"),
  });
  const before = await t.query(internal.tracks.list);
  const csvContent = [HEADER, row, csvRow({ 1: '"Unfinished', 2: "Rain" })].join("\n");
  await expect(
    t.mutation(internal.import_tracks.parseAndImportCsv, { csvContent, clearExisting: true }),
  ).rejects.toThrow("Unterminated quoted field");
  expect(await t.query(internal.tracks.list)).toStrictEqual(before);
});

test("a replacement rejects every malformed nonblank record while keeping valid quoted rows", async () => {
  const t = convexTest(schema, modules);
  const valid = '0|"Valid"|"Person"|||||1:02.5||||2002';
  const multiline = '1|"Cloud | ""Count""\r\nNorth"|"Person"|||||2:00||||1997';
  const csvContent = [HEADER, "  ", valid, "", multiline, "\t"].join("\r\n");
  const replace = (content: string) =>
    t.mutation(internal.import_tracks.parseAndImportCsv, {
      csvContent: content,
      clearExisting: true,
    });
  expect(await replace(csvContent)).toMatchObject({ importedCount: 2, skippedCount: 0 });
  const before = await t.query(internal.tracks.list);
  expect(before.map((t) => t.title)).toStrictEqual(["Valid", 'Cloud | "Count"\r\nNorth']);
  for (const tail of [
    "2|incomplete|x",
    "||||",
    '0|""|Person|||||1:02.5||||2002',
    '0|Name|"  "|||||1:02.5||||2002',
    '0|"A|"B"|||||1:02.5||||2002',
    '0|"A"unexpected|"B"|||||1:02.5||||2002',
    '0|Bad"quote|B|||||1:02.5||||2002',
  ]) {
    const content = [HEADER, valid, tail].join("\r\n");
    const replacement = decide({ csv: { content, replace: true } });
    expect(replacement).toMatchObject({ clear: false, accepted: [] });
    expect(replacement).toHaveProperty("error", "Malformed record in CSV");
    await expect(replace(content)).rejects.toThrow("CSV");
    expect(await t.query(internal.tracks.list)).toStrictEqual(before);
    const append = decide({ csv: { content, replace: false } });
    expect(append).toMatchObject({ clear: false, error: "" });
    expect(append).toHaveProperty("accepted.0.title", "Valid");
  }
});

test("discarding the CSV header still checks its quotes before replacing a catalog", async () => {
  const t = convexTest(schema, modules);
  const run = (csvContent: string) =>
    t.mutation(internal.import_tracks.parseAndImportCsv, { csvContent, clearExisting: true });
  await run([HEADER, csvRow({ 1: "Keep", 2: "Cloud Count" })].join("\n"));
  const before = await t.query(internal.tracks.list);
  const rows = [csvRow({ 1: '"First"' }), csvRow({ 1: '"Second"' })];
  for (const header of ['index|"title|artist', 'index|bad"title|artist', 'index|"title"x|artist']) {
    const content = [header, ...rows].join("\r\n");
    const replacement = decide({ csv: { content, replace: true } });
    expect(replacement).toMatchObject({ clear: false, accepted: [] });
    expect(replacement).toHaveProperty("error", "Malformed record in CSV");
    await expect(run(content)).rejects.toThrow("CSV");
    expect(await t.query(internal.tracks.list)).toStrictEqual(before);
  }
});

test.for([
  { end: [], titles: ["First"] },
  { end: [csvRow({ 1: "Plain" })], titles: ["First", "Plain"] },
  { end: [csvRow({ 1: '"Quoted | ""value"""' })], titles: ["First", 'Quoted | "value"'] },
])("an unclosed append reports the lost row and recovers $titles", async ({ end, titles }) => {
  const t = convexTest(schema, modules);
  const csvContent = [HEADER, csvRow({ 1: "First" }), '2|"open', ...end].join("\r\n");
  const result = await t.mutation(internal.import_tracks.parseAndImportCsv, { csvContent });
  expect(result).toMatchObject({
    hasErrors: true,
    importedCount: titles.length,
    deletedCount: 0,
    skippedCount: 1,
    message: "Import completed with some errors",
  });
  const stored = await t.query(internal.tracks.list);
  expect(stored.map((track) => track.title)).toStrictEqual(titles);
  expect(parseCsvTracks(csvContent).map((track) => track.title)).toStrictEqual(titles);
});
