import { expect, test } from "vite-plus/test";
import { decide } from "../../../engine/bridge/wasm";

function level(volume?: number, muted?: boolean, event = "", next?: number) {
  return decide({ level: { input: { volume, muted, event, next, cls: "" } } });
}

const source = { game: "glass", round: "one", video: "a" };
function player() {
  let state: unknown = null;
  return (input: object, event?: string, token?: number) => {
    const result = decide({
      playback: {
        input: { source, cls: "", compact: false, ...input },
        state,
        action: event && { event, token },
      },
    });
    if (!result || typeof result !== "object" || !("state" in result))
      throw new Error("Missing playback state");
    state = result.state;
    return result;
  };
}
test("controls and player agree on defaults, independent preferences and bounds", () => {
  const step = player();
  expect(decide({ compact: {} })).toBe("(max-width: 767px)");
  for (const [volume, muted, expected, silent] of [
    [undefined, undefined, 80, false],
    [0, false, 0, false],
    [undefined, true, 80, true],
    [42.5, undefined, 42.5, false],
    [125, false, 100, false],
    [-3, true, 0, true],
  ] as const) {
    expect(level(volume, muted)).toMatchObject({
      volume: expected,
      muted: silent,
      writeVolume: false,
      writeMuted: false,
    });
    expect(step({ volume, muted })).toMatchObject({
      volume: silent ? 0 : expected / 100,
      muted: silent,
    });
  }
  expect(level(36, false, "toggle")).toMatchObject({
    muted: true,
    volume: 36,
    writeVolume: false,
    writeMuted: true,
  });
  expect(level(36, false, "change", 0)).toMatchObject({
    muted: true,
    volume: 0,
    writeVolume: true,
    writeMuted: true,
  });
  expect(level(0, true, "commit", 42)).toMatchObject({
    muted: false,
    volume: 42,
    writeVolume: true,
    writeMuted: true,
  });
});

test("compact activation survives a new source, stale callbacks and failures do not", () => {
  const step = player();
  const mobile = { compact: true };
  expect(step(mobile)).toMatchObject({ token: 1, muted: true, playing: false, volume: 0 });
  expect(step(mobile, "enable", 1)).toMatchObject({ playing: true, muted: false, volume: 0.8 });
  expect(step(mobile, "playing", 1)).toMatchObject({ state: { status: "playing" } });
  expect(step(mobile, "ready", 1)).toMatchObject({ state: { status: "playing" } });
  expect(step(mobile, "error", 1)).toMatchObject({ playing: false });
  for (const event of ["ready", "playing", "enable"])
    expect(step(mobile, event, 1)).toMatchObject({ playing: false, state: { status: "error" } });
  expect(step({ ...mobile, source: { ...source, video: "b" } }, "error", 1)).toMatchObject({
    token: 2,
    playing: true,
    state: { status: "loading" },
  });
  expect(step(mobile, "playing", 1)).toMatchObject({ token: 3, state: { status: "loading" } });
  expect(step(mobile, "error", 2)).toMatchObject({ playing: true });
  expect(step({ source: { ...source, round: "two" } }, "error", 3)).toMatchObject({
    token: 4,
    playing: true,
  });
  expect(step({ source: { ...source, game: "next" } }, "playing", 4)).toMatchObject({
    token: 5,
    state: { status: "loading" },
  });
});
