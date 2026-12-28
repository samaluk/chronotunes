import { absences, type attendance, type charges } from "./attendance";
import type { MutationCtx } from "../_generated/server";
import { validate } from "convex-helpers/validators";
import { ConvexError, type Infer, v } from "convex/values";
import { timelineEntry } from "./timeline_entry";
import { decide } from "../../engine/bridge/wasm";

export const lobbySettingsValidator = v.object({
  allowBetRetraction: v.boolean(),
  allowGuessTitleArtist: v.boolean(),
  bettingWindowSeconds: v.number(),
  maxYear: v.number(),
  minYear: v.number(),
  showLiveBets: v.boolean(),
  startingCoins: v.number(),
  targetTimelineSize: v.number(),
  turnSeconds: v.number(),
});

export type LobbySettings = Infer<typeof lobbySettingsValidator>;

export function resolveLobbySettings(changes: Partial<LobbySettings> = {}): LobbySettings {
  const result = decide({ settings: { changes } });
  if (!validate(lobbySettingsValidator, result)) throw new Error("Invalid settings response");
  return result;
}

export const DEFAULT_SETTINGS = resolveLobbySettings();

const codePlan = v.object({
  code: v.string(),
  attempt: v.number(),
  lookup: v.boolean(),
  error: v.string(),
});

export async function generateLobbyCode(ctx: MutationCtx): Promise<string> {
  async function step(previous?: {
    code: string;
    attempt: number;
    occupied: boolean;
  }): Promise<string> {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const result = decide({ code: { seed, previous } });
    if (!validate(codePlan, result)) throw new Error("Invalid lobby code plan");
    const { attempt, code, error, lookup } = result;
    if (error) throw new ConvexError(error);
    if (!lookup) return code;
    const existing = await ctx.db
      .query("lobbies")
      .withIndex("by_code", (q) => q.eq("code", code))
      .first();
    return await step({ attempt, code, occupied: Boolean(existing) });
  }
  return await step();
}

export const handover = v.object({
  deadline: v.union(v.number(), v.null()),
  transition: v.union(
    v.null(),
    v.object({
      before: v.union(v.literal("active"), v.literal("paused")),
      after: v.union(v.literal("active"), v.literal("paused")),
    }),
  ),
});

const plan = v.object({
  absences,
  lobby: v.union(
    v.object({ status: v.literal("lobby"), settings: lobbySettingsValidator }),
    v.null(),
  ),
  seat: v.union(
    v.object({
      displayName: v.string(),
      isHost: v.boolean(),
      coins: v.number(),
      timeline: v.array(timelineEntry),
      timelineSize: v.literal(0),
    }),
    v.null(),
  ),
  promotion: v.union(handover, v.null()),
  error: v.string(),
  close: v.boolean(),
  archive: v.boolean(),
  reserved: v.array(v.id("tracks")),
  turn: v.union(v.id("players"), v.null()),
  replay: v.union(
    v.null(),
    v.object({
      phase: v.literal("placing"),
      refunds: v.array(v.object({ playerId: v.id("players"), delta: v.number() })),
    }),
  ),
  successor: v.union(v.id("players"), v.null()),
  reset: v.union(
    v.object({
      status: v.literal("lobby"),
      discard: v.union(v.id("games"), v.null()),
      seat: v.object({
        coins: v.number(),
        timeline: v.array(timelineEntry),
        timelineSize: v.literal(0),
      }),
    }),
    v.null(),
  ),
  settings: v.union(lobbySettingsValidator, v.null()),
});

export interface RoomInput {
  action:
    | "create"
    | "prepareJoin"
    | "join"
    | "leave"
    | "resume"
    | "recover"
    | "transfer"
    | "settings"
    | "reset"
    | "retire"
    | "start"
    | "skip"
    | "next"
    | "resolve";
  deadline?: number;
  host?: boolean;
  status?: string;
  name?: string;
  member?: boolean;
  same?: boolean;
  target?: boolean;
  remaining?: Awaited<ReturnType<typeof attendance>>["seats"];
  phase?: string;
  departure?: {
    turn: string;
    order: string[];
    phase: string;
    archived: boolean;
    round: string;
    leaving?: string;
    timeline?: Infer<typeof timelineEntry>[];
    wagers?: ReturnType<typeof charges>;
  };
  current?: LobbySettings;
  changes?: Partial<LobbySettings>;
  game?: string;
  expected?: string;
  retirement?: {
    lobby: string;
    gameLobby?: string;
    status?: string;
    endedAt?: number;
    now: number;
    seats: {
      createdAt: number;
      heartbeat?: { roomId: string; online: boolean; lastDisconnected: number };
    }[];
  };
}

export function roomPlan(input: RoomInput): Infer<typeof plan> {
  const result = decide({ room: { input: { host: false, status: "", ...input } } });
  if (!validate(plan, result)) throw new Error("Invalid room response");
  if (result.error) throw new ConvexError(result.error);
  return result;
}
