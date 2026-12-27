import { expect, test } from "vite-plus/test";
import { decide } from "../../engine/bridge/wasm";

test("shared playback identifies the round until Blood reveals the track", () => {
  const track = {
    trackId: "catalog-key",
    artist: "Cloud Count",
    year: 1981,
    title: "Fiction",
    youtubeVideoId: "unavailable",
  };
  const read = (phase: string) => decide({ publicTrack: { phase, round: "round-key", track } });
  for (const phase of ["placing", "betting"]) {
    expect(read(phase)).toStrictEqual({ trackId: "round-key", youtubeVideoId: "unavailable" });
  }
  expect(read("resolved")).toStrictEqual(track);
});

test("only game-visible bet rows reach the public query", () => {
  const rows = [
    { lockedIn: false },
    { lockedIn: true, declinedToBet: true },
    { lockedIn: false, declinedToBet: true },
  ];
  const read = (phase: string, live: boolean) => decide({ publicBets: { phase, live, rows } });
  const closed = [
    { index: 1, declined: false },
    { index: 2, declined: true },
  ];
  expect(read("resolved", false)).toStrictEqual(closed);
  expect(read("resolved", true)).toStrictEqual([{ index: 0, declined: false }, ...closed]);
  expect(read("betting", false)).toStrictEqual(read("resolved", true));
});
