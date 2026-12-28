import { describe, expect, it } from "vite-plus/test";

import {
  executeCli,
  extractJsonFromOutput,
  formatReport,
  formatUsage,
  parseArgs,
  type SpotifyImportReport,
} from "./import-spotify";

describe("import-spotify CLI argument parser", () => {
  it("parses positional playlist input", () => {
    const options = parseArgs(["37i9dQZF1DXcBWIGoYBM5M"]);
    expect(options.playlistInput).toBe("37i9dQZF1DXcBWIGoYBM5M");
    expect(options.replace).toBe(false);
    expect(options.dryRun).toBe(false);
  });

  it("parses boolean flags --replace and --dry-run", () => {
    const options = parseArgs(["https://open.spotify.com/playlist/test", "--replace", "--dry-run"]);
    expect(options.playlistInput).toBe("https://open.spotify.com/playlist/test");
    expect(options.replace).toBe(true);
    expect(options.dryRun).toBe(true);
  });

  it("parses string options with space and equals delimiters and tracks token CLI flag", () => {
    const options = parseArgs([
      "test-id",
      "--api-key",
      "yt-key-1",
      "--token=sp-token-1",
      "--client-id",
      "cid",
      "--client-secret=csec",
      "--deployment",
      "prod",
    ]);

    expect(options.playlistInput).toBe("test-id");
    expect(options.apiKey).toBe("yt-key-1");
    expect(options.token).toBe("sp-token-1");
    expect(options.tokenPassedViaCli).toBe(true);
    expect(options.clientId).toBe("cid");
    expect(options.clientSecret).toBe("csec");
    expect(options.deployment).toBe("prod");
  });

  it("detects conflicting api key flags", () => {
    const options = parseArgs(["test-id", "--api-key=key1", "--youtube-api-key=key2"]);
    expect(options.conflictingApiKeyFlags).toBe(true);
    expect(options.apiKey).toBe("key2");
  });

  it("parses -h and --help", () => {
    expect(parseArgs(["-h"]).help).toBe(true);
    expect(parseArgs(["--help"]).help).toBe(true);
  });
});

describe("import-spotify CLI utilities", () => {
  it("formats usage text with examples", () => {
    const usage = formatUsage();
    expect(usage).toContain("ChronoTunes Spotify Playlist Importer");
    expect(usage).toContain("--replace");
    expect(usage).toContain("--dry-run");
  });

  it("extracts JSON correctly from stdout output", () => {
    const stdout = `Connecting to Convex...
[LOG] Fetching playlist...
{"dryRun":true,"playlistId":"abc","totalExamined":10,"validCount":10,"duplicates":[],"malformed":[],"unavailable":[],"unresolvedTracks":[]}
Process completed.`;

    const extracted = extractJsonFromOutput(stdout);
    expect(extracted).toStrictEqual({
      dryRun: true,
      duplicates: [],
      malformed: [],
      playlistId: "abc",
      totalExamined: 10,
      unavailable: [],
      unresolvedTracks: [],
      validCount: 10,
    });
  });

  it("returns null when stdout contains invalid or no JSON", () => {
    expect(extractJsonFromOutput("No JSON here")).toBeNull();
    expect(extractJsonFromOutput("{not valid json")).toBeNull();
  });

  it("formats summary report clearly for dry run", () => {
    const report: SpotifyImportReport = {
      dryRun: true,
      duplicateCount: 1,
      duplicates: [
        {
          artist: "Artist 1",
          details: "Duplicate Spotify track ID: 123",
          index: 2,
          reason: "duplicate_id",
          title: "Song 1",
        },
      ],
      fetchSource: "api",
      importedCount: 0,
      malformed: [
        {
          details: "Release date could not be parsed",
          index: 3,
          reason: "missing_release_year",
          title: "Malformed Song",
        },
      ],
      malformedCount: 1,
      playlistId: "test-playlist-id",
      playlistName: "Top Hits",
      replaceResult: null,
      resolvedCount: 5,
      totalExamined: 7,
      unavailable: [],
      unavailableCount: 0,
      unresolvedCount: 1,
      unresolvedTracks: [
        {
          details: "No video found",
          reason: "no_video_found",
          track: {
            artist: "Artist 2",
            spotifyTrackId: "sp-2",
            spotifyUrl: "https://open.spotify.com/track/sp-2",
            title: "Unresolved Song",
            year: 2000,
          },
        },
      ],
      validCount: 5,
    };

    const formatted = formatReport(report);
    expect(formatted).toContain("Top Hits (test-playlist-id)");
    expect(formatted).toContain("Spotify Web API");
    expect(formatted).toContain("DRY RUN (no catalog modification)");
    expect(formatted).toContain("Valid tracks derived:      5");
    expect(formatted).toContain("Duplicates skipped:        1");
    expect(formatted).toContain("Malformed tracks:          1");
    expect(formatted).toContain("Playable tracks resolved:  5");
    expect(formatted).toContain("Unresolved tracks:         1");
    expect(formatted).toContain("DRY RUN: Validation complete. Database was not modified.");
  });

  it("warns when valid track count approaches batch limit", () => {
    const report: SpotifyImportReport = {
      dryRun: true,
      duplicateCount: 0,
      duplicates: [],
      fetchSource: "api",
      importedCount: 0,
      malformed: [],
      malformedCount: 0,
      playlistId: "large-playlist",
      replaceResult: null,
      resolvedCount: 1850,
      totalExamined: 1900,
      unavailable: [],
      unavailableCount: 0,
      unresolvedCount: 50,
      unresolvedTracks: [],
      validCount: 1850,
    };

    const formatted = formatReport(report);
    expect(formatted).toContain(
      "WARNING: Valid tracks (1850) approach the 2000-track single-batch limit.",
    );
  });
});

const playlist = "CloudCountFable0000123";
const marker = "private-runner-detail";
const success = {
  status: 0,
  stdout: JSON.stringify({
    dryRun: true,
    duplicateCount: 0,
    duplicates: [],
    fetchSource: "api",
    importedCount: 0,
    malformed: [],
    malformedCount: 0,
    playlistId: playlist,
    replaceResult: null,
    resolvedCount: 1,
    totalExamined: 1,
    unavailable: [],
    unavailableCount: 0,
    unresolvedCount: 0,
    unresolvedTracks: [],
    validCount: 1,
  }),
};
const flags = {
  "--api-key": "youtubeApiKey",
  "--youtube-api-key": "youtubeApiKey",
  "--spotify-token": "spotifyToken",
  "--token": "spotifyToken",
  "--client-id": "spotifyClientId",
  "--client-secret": "spotifyClientSecret",
  "--deployment": "deployment",
};

function exercise(args: string[]) {
  const calls: string[][] = [];
  const result = executeCli(args, (argv) => {
    calls.push(argv);
    return success;
  });
  return { calls, result };
}

for (const [flag, key] of Object.entries(flags)) {
  it(`rejects missing values for ${flag} before launching the runner`, () => {
    for (const args of [[flag, "--dry-run"], [flag], [flag, ""], [flag + "="], [flag + "=   "]]) {
      const { calls, result } = exercise([playlist, "--replace", ...args]);
      expect(calls).toHaveLength(0);
      expect(result.code).toBe(1);
    }
  });
  it(`retains equals in ${flag} and gives dry run precedence`, () => {
    const value = "opaque=with=equals";
    const { calls, result } = exercise([playlist, "--replace", flag + "=" + value, "--dry-run"]);
    const action: unknown = JSON.parse(calls[0][4]);
    expect(action).toMatchObject({ replaceExisting: false, dryRun: true });
    const actual = key === "deployment" ? { deployment: calls[0][6] } : action;
    expect(actual).toMatchObject({ [key]: value });
    expect(result.code).toBe(0);
    expect(JSON.stringify(result)).not.toContain(value);
  });
}

it("requires one playlist and unambiguous flags before replacement", () => {
  for (const args of [
    [],
    [playlist, "--dryrun"],
    [playlist, "another"],
    [playlist, "--dry-run=false"],
  ]) {
    const { calls, result } = exercise(["--replace", ...args]);
    expect(result.code).toBe(1);
    expect(calls).toHaveLength(0);
  }
  expect(exercise(["--help"]).calls).toHaveLength(0);
  for (const replace of [false, true]) {
    const { calls } = exercise(replace ? [playlist, "--replace"] : [playlist]);
    const action: unknown = JSON.parse(calls[0][4]);
    expect(action).toMatchObject({ replaceExisting: replace, dryRun: false });
  }
});

it("fails without echoing exceptions, failed process streams or malformed reports", () => {
  for (const run of [
    () => {
      throw new Error(marker);
    },
    () => ({ error: new Error(marker), status: null, stdout: marker }),
    () => ({ status: 4, stdout: marker, stderr: marker }),
    () => ({ status: 0, stdout: marker }),
    () => ({ status: 0, stdout: JSON.stringify({ playlistId: marker, replaceResult: null }) }),
  ]) {
    const result = executeCli([playlist, "--dry-run"], run);
    expect(result.code).toBe(1);
    expect(JSON.stringify(result)).not.toContain(marker);
  }
});

const receipt = { deletedCount: 2, importedCount: 1, trackIds: ["first"] };
const written = {
  dryRun: false,
  duplicateCount: 0,
  duplicates: [],
  fetchSource: "api",
  importedCount: 1,
  malformed: [],
  malformedCount: 0,
  playlistId: playlist,
  replaceResult: receipt,
  resolvedCount: 1,
  totalExamined: 1,
  unavailable: [],
  unavailableCount: 0,
  unresolvedCount: 0,
  unresolvedTracks: [],
  validCount: 1,
};
for (const input of [
  playlist,
  `spotify:playlist:${playlist}`,
  `https://open.spotify.com/playlist/${playlist}?si=${marker}`,
]) {
  it(`verifies request and receipt for ${input.split(":")[0]}`, () => {
    const check = (opts: string[], result: unknown) =>
      executeCli([input, ...opts], () => ({ status: 0, stdout: JSON.stringify(result) }));
    const valid = check(["--replace"], written);
    expect(valid.code).toBe(0);
    expect(valid.output).toContain("SUCCESS");
    for (const result of [
      check(["--replace", "--dry-run"], written),
      check([], written),
      check(["--replace"], { ...written, playlistId: "AnotherFable0000123" }),
      check(["--replace"], {
        ...written,
        importedCount: 2,
        replaceResult: { ...receipt, importedCount: 2, trackIds: ["first", "second"] },
      }),
      check(["--replace"], { ...written, importedCount: 0, replaceResult: null }),
    ]) {
      expect(result.code).toBe(1);
      expect(result.output).toContain("could not be verified");
      expect(result.output).not.toContain(marker);
    }
  });
}

it("rejects conflicting deployment targets before starting the runner", () => {
  for (const first of [["--deployment", "local"], ["--deployment=local"]]) {
    for (const second of [["--deployment", "prod"], ["--deployment=prod"]]) {
      const { calls, result } = exercise([playlist, ...first, "--replace", ...second]);
      expect(calls).toHaveLength(0);
      expect(result.code).toBe(1);
    }
    const repeat = exercise([playlist, ...first, "--deployment=local", "--dry-run"]);
    expect(repeat.calls).toHaveLength(1);
    expect(repeat.calls[0][6]).toBe("local");
    expect(repeat.result.code).toBe(0);
  }
});
