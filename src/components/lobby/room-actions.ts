import { element, record, type Element } from "../blood/view";
import type { LobbySettings } from "../settings/lobby-settings";
import { decide } from "../../../engine/bridge/wasm";

export interface RoomSnapshot {
  id?: string;
  code: string;
  status?: string;
  viewer?: string;
  pending: boolean;
  held?: string;
  identifying?: boolean;
  missing: boolean;
  settings?: LobbySettings;
  players: { _id: string; displayName: string; isHost: boolean }[];
}

export interface RoomAction {
  committing?: boolean;
  event?: string;
  token?: number;
  ok?: boolean;
  patch?: Partial<LobbySettings>;
}

export type RoomState = Record<string, unknown> | null;

interface RoomReply {
  lock: string;
  reset: boolean;
  command: string;
  token: number;
  success: string;
  description: string;
  error: string;
  tree: Element;
  state: Record<string, unknown>;
}

function reply(value: unknown): value is RoomReply {
  return (
    record(value) &&
    element(value["tree"]) &&
    record(value["state"]) &&
    typeof value["reset"] === "boolean" &&
    typeof value["token"] === "number" &&
    ["lock", "command", "success", "description", "error"].every(
      (key) => typeof value[key] === "string",
    )
  );
}

export function roomStep(input: RoomSnapshot, state: RoomState, action?: RoomAction) {
  const field = action?.patch && Object.keys(action.patch).join(",");
  const result = decide({ lobby: { input, state, action: action && { ...action, field } } });
  if (!reply(result)) throw new Error("Invalid room response");
  return result;
}
