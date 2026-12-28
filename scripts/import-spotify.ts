#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import process from "node:process";
import { validate } from "convex-helpers/validators";
import { v } from "convex/values";
import { decide } from "#blood/wasm";

import type { SpotifyImportReport } from "../convex/catalog_admin";
import type { PlaybackResolutionIssue } from "../convex/lib/playback_resolver";
import type { CatalogDerivationIssue } from "../convex/lib/spotify";

export type { CatalogDerivationIssue, PlaybackResolutionIssue, SpotifyImportReport };

export interface CliOptions {
  apiKey?: string;
  clientId?: string;
  clientSecret?: string;
  conflictingApiKeyFlags?: boolean;
  deployment?: string;
  dryRun: boolean;
  help: boolean;
  playlistInput?: string;
  replace: boolean;
  token?: string;
  tokenPassedViaCli?: boolean;
}

const index = v.union(v.null(), v.number());
const invocation = v.object({
  apiKey: index,
  token: index,
  clientId: index,
  clientSecret: index,
  deployment: index,
  playlist: index,
  dryRun: v.boolean(),
  replace: v.boolean(),
  help: v.boolean(),
  conflict: v.boolean(),
  write: v.boolean(),
  warnings: v.array(v.string()),
});

function parseInvocation(args: string[]) {
  const flags = decide({ cliFlags: {} });
  if (!validate(v.array(v.string()), flags)) throw new Error("Invalid CLI configuration");
  const values: string[] = [];
  const tokens = args.map((arg) => {
    const option = arg.startsWith("-");
    const split = option ? arg.indexOf("=") : -1;
    const name = split === -1 ? arg : arg.slice(0, split);
    const value = arg.slice(split + 1);
    const flag = option ? (flags.find((known) => known === name) ?? "?") : "";
    const handle = values.indexOf(value);
    if (handle === -1) values.push(value);
    return {
      flag,
      inline: split !== -1,
      value: value.trim() ? (handle === -1 ? values.length - 1 : handle) : null,
    };
  });
  const plan = decide({ invocation: { args: tokens } });
  if (!validate(invocation, plan)) throw new Error("Invalid import arguments");
  const read = (key: number | null) => (key === null ? undefined : values[key]);
  const options: CliOptions = {
    apiKey: read(plan.apiKey),
    clientId: read(plan.clientId),
    clientSecret: read(plan.clientSecret),
    conflictingApiKeyFlags: plan.conflict || undefined,
    deployment: read(plan.deployment),
    dryRun: plan.dryRun,
    help: plan.help,
    playlistInput: read(plan.playlist),
    replace: plan.replace,
    token: read(plan.token),
    tokenPassedViaCli: plan.token !== null || undefined,
  };
  return { options, write: plan.write, warnings: plan.warnings };
}

export function parseArgs(args: string[]): CliOptions {
  return parseInvocation(args).options;
}

export function formatUsage(): string {
  return `
ChronoTunes Spotify Playlist Importer
Derives a validated catalog from a public Spotify playlist and resolves YouTube playback.

Usage:
  pnpm import:spotify <playlist-url-or-id> [options]
  node --experimental-strip-types scripts/import-spotify.ts <playlist-url-or-id> [options]

Arguments:
  <playlist-url-or-id>    Public Spotify playlist URL, Spotify URI, or bare ID.

Options:
  --replace               Atomically replace existing tracks in the catalog
  --dry-run               Validation and resolution report only (no database write)
  --api-key <key>         YouTube Data API v3 key (prefer YOUTUBE_API_KEY env)
  --token <token>         Spotify access token (prefer SPOTIFY_TOKEN env)
  --client-id <id>        Spotify Client ID (or SPOTIFY_CLIENT_ID env)
  --client-secret <sec>   Spotify Client Secret (or SPOTIFY_CLIENT_SECRET env)
  --deployment <target>   Convex deployment (default: "local" or CONVEX_DEPLOYMENT)
  -h, --help              Show this help message

Examples:
  pnpm import:spotify CloudCountFable0000123 --dry-run
  pnpm import:spotify https://open.spotify.com/playlist/CloudCountFable0000123 --replace
`.trim();
}

export function extractJsonFromOutput(output: string): unknown {
  const start = output.indexOf("{");
  if (start === -1) {
    return null;
  }
  const end = output.lastIndexOf("}");
  if (end === -1 || end < start) {
    return null;
  }
  try {
    return JSON.parse(output.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function formatReport(report: SpotifyImportReport): string {
  const text = decide({ report: { input: report } });
  if (typeof text !== "string") throw new Error("Invalid playlist report");
  return text;
}

function expectedReport(options: CliOptions, write: boolean) {
  const input = options.playlistInput?.trim() ?? "";
  const url = URL.parse(input);
  const raw = url?.host ? url.origin + url.pathname : input;
  return { raw, hostname: url?.hostname, path: url?.pathname, dry: options.dryRun, write };
}

export function isSpotifyImportReport(
  value: unknown,
  expected?: ReturnType<typeof expectedReport>,
): value is SpotifyImportReport {
  return (
    typeof value === "object" &&
    value !== null &&
    "replaceResult" in value &&
    decide({ readable: { input: value, expected } }) === true
  );
}

interface RunnerResult {
  error?: Error;
  status: number | null;
  stdout: string;
}
type Runner = (argv: string[]) => RunnerResult;

function invoke(run: Runner, argv: string[]) {
  try {
    return run(argv);
  } catch {
    return null;
  }
}

function command(options: CliOptions, write: boolean, env: Partial<NodeJS.ProcessEnv>) {
  const actionArgs = {
    dryRun: options.dryRun,
    playlistInput: options.playlistInput,
    replaceExisting: write,
    spotifyClientId: (options.clientId ?? env.SPOTIFY_CLIENT_ID)?.trim() || undefined,
    spotifyClientSecret: (options.clientSecret ?? env.SPOTIFY_CLIENT_SECRET)?.trim() || undefined,
    spotifyToken: (options.token ?? env.SPOTIFY_TOKEN)?.trim() || undefined,
    youtubeApiKey: (options.apiKey ?? env.YOUTUBE_API_KEY)?.trim() || undefined,
  };
  return [
    "exec",
    "convex",
    "run",
    "catalog_admin:importSpotifyPlaylist",
    JSON.stringify(actionArgs),
    "--deployment",
    options.deployment ?? env.CONVEX_DEPLOYMENT ?? "local",
  ];
}

export function executeCli(args: string[], run: Runner, env: Partial<NodeJS.ProcessEnv> = {}) {
  let plan: ReturnType<typeof parseInvocation>;
  try {
    plan = parseInvocation(args);
  } catch {
    return { code: 1, output: "Invalid import arguments. See --help.", warnings: [] };
  }
  const { options, write, warnings } = plan;
  if (options.help) return { code: 0, output: formatUsage(), warnings };
  const result = invoke(run, command(options, write, env));
  const ran = Boolean(result && !result.error);
  const success = ran && result?.status === 0;
  const parsed =
    success && typeof result?.stdout === "string" ? extractJsonFromOutput(result.stdout) : null;
  const valid = isSpotifyImportReport(parsed, expectedReport(options, write));
  const failure = decide({ cliFailure: { ran, success, valid } });
  if (!valid || failure !== "")
    return { code: 1, output: typeof failure === "string" ? failure : "Import failed", warnings };
  return { code: 0, output: formatReport(parsed), warnings };
}

export function runCli(): void {
  const { code, output, warnings } = executeCli(
    process.argv.slice(2),
    (argv) =>
      spawnSync("pnpm", argv, {
        encoding: "utf-8",
        maxBuffer: 10 * 1024 * 1024,
      }),
    process.env,
  );
  for (const warning of warnings) console.warn(warning);
  if (code) {
    console.error(output);
    process.exit(code);
  }
  console.log(output);
}

// Only run CLI automatically when invoked directly as a script
if (
  process.argv[1]?.endsWith("import-spotify.ts") ||
  process.argv[1]?.endsWith("import-spotify.js")
) {
  runCli();
}
