import { record, element, type Element } from "../blood/view";
import { decide } from "../../../engine/bridge/wasm";

export interface Entry {
  name: string;
  code: string;
  busy: boolean;
  joining: boolean;
  seat?: string | null;
}

function isEntry(value: unknown): value is Entry {
  return (
    record(value) &&
    typeof value["name"] === "string" &&
    typeof value["code"] === "string" &&
    typeof value["busy"] === "boolean" &&
    (value["seat"] == null || typeof value["seat"] === "string") &&
    typeof value["joining"] === "boolean"
  );
}

interface EntryResult {
  token: number;
  size: number;
  save: boolean;
  success: string;
  description: string;
  error: string;
  command: string;
  route: string;
  tree: Element;
  state: Entry;
}

function isResult(value: unknown): value is EntryResult {
  return (
    record(value) &&
    isEntry(value["state"]) &&
    element(value["tree"]) &&
    typeof value["save"] === "boolean" &&
    typeof value["size"] === "number" &&
    typeof value["token"] === "number" &&
    ["command", "route", "error", "success", "description"].every(
      (key) => typeof value[key] === "string",
    )
  );
}

export function entry(
  state: Entry,
  session: boolean,
  revision: number,
  event = "",
  value = "",
  token?: number,
  verified = true,
) {
  const result = decide({
    entry: { input: { state, session, revision, event, value, token, verified } },
  });
  if (!isResult(result)) throw new Error("Invalid entry response");
  return result;
}
