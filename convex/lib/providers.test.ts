import { expect, test } from "vite-plus/test";
import { decide } from "../../engine/bridge/wasm";

test("provider plans use credential availability and never send partial credentials", () => {
  const plan = (token: boolean, client: boolean, secret: boolean, video: boolean) =>
    decide({ providers: { token, client, secret, video } });
  expect(plan(true, true, true, false)).toStrictEqual({
    playlist: "token",
    playback: "unavailable",
  });
  expect(plan(false, true, true, true)).toStrictEqual({ playlist: "client", playback: "youtube" });
  expect(plan(false, true, false, false)).toStrictEqual({
    playlist: "embed",
    playback: "unavailable",
  });
});
