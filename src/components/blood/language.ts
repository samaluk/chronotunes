import { decide } from "../../../engine/bridge/wasm";
import { element, record } from "./view";

export function supportedLanguage(locale: unknown) {
  return typeof locale === "string" && decide({ supported: { locale } }) === true;
}

function effects(reply: Record<string, unknown>) {
  const { write, focus } = reply;
  if (typeof write !== "string" || typeof focus !== "boolean")
    throw new Error("Invalid language effects");
  return { write, focus };
}

export function language(locale: string, id: string, state: unknown, action: string) {
  const reply = decide({ language: { locale, id, state, action } });
  if (!record(reply) || !record(reply["state"]) || !element(reply["tree"]))
    throw new Error("Invalid language response");
  return { tree: reply["tree"], state: reply["state"], ...effects(reply) };
}
