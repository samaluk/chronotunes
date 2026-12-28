import { expect, it } from "vite-plus/test";
import { decide } from "../../../engine/bridge/wasm";

import { supportedLanguage, language as step } from "./language";

const closed = { open: false, pending: "", notice: "" };
const open = { ...closed, open: true };
const pending = { ...closed, pending: "es" };

function language(action: string, state = open, locale = "en") {
  return step(locale, "switch", state, action);
}

it("only requests a supported, different language from an open menu", () => {
  expect(language("en")).toMatchObject({ state: closed, write: "", focus: true });
  expect(language("fr")).toMatchObject({ state: open, write: "" });
  expect(language("es", closed)).toMatchObject({ state: closed, write: "" });
  expect(language("es")).toMatchObject({ state: pending, write: "es" });
  expect(supportedLanguage(null)).toBe(false);
  expect(supportedLanguage("fr")).toBe(false);
  expect(supportedLanguage("en")).toBe(true);
  expect(supportedLanguage("es")).toBe(true);
});

it("prevents overlapping writes and allows retry after failure", () => {
  for (const action of ["toggle", "dismiss", "es", "en"]) {
    expect(language(action, pending)).toMatchObject({ state: pending, write: "" });
  }
  expect(language("failed", pending)).toMatchObject({
    state: { ...closed, notice: "locale.failed" },
    focus: true,
  });
  expect(language("toggle", { ...closed, notice: "locale.failed" })).toMatchObject({ state: open });
  expect(language("saved", pending, "es")).toMatchObject({
    state: { ...closed, notice: "locale.saved" },
    focus: true,
  });
  expect(language("failed", closed, "es")).toMatchObject({ state: closed, focus: false });
});

it.each([
  ["dark", "light"],
  ["light", "dark"],
])("uses the effective %s theme", (effective, target) => {
  expect(decide({ theme: { effective } })).toMatchObject({ props: { click: target } });
});

it.each([
  [false, false, false, false, false, null],
  [true, true, false, true, true, null],
  [true, true, false, false, false, "network.connecting"],
  [true, true, false, false, true, "network.reconnecting"],
  [true, true, true, true, true, "network.offline"],
  [true, false, false, true, true, "network.offline"],
] as const)(
  "derives the connection notice from mounted=%s online=%s offline=%s connected=%s previous=%s",
  (mounted, online, offline, connected, previous, message) => {
    const tree = decide({
      connection: {
        input: {
          mounted,
          online,
          offline,
          connected,
          previous,
          banner: true,
          label: true,
          extra: "",
        },
      },
    });
    expect(tree).toMatchObject(
      message === null
        ? { tag: "-", body: "" }
        : {
            props: { role: "status" },
            children: [
              { props: { "aria-hidden": "true" } },
              { children: [{ tag: "@", body: message }] },
            ],
          },
    );
  },
);
