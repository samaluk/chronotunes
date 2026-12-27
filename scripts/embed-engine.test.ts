import { expect, test } from "vite-plus/test";

import { ENGINE_SOURCE_HASH } from "../engine/bridge/engine_wasm";
import { engineSourceHash } from "./embed-engine";

test("the committed engine was built from the committed rules", () => {
  expect(ENGINE_SOURCE_HASH, "run `vp run engine:build`").toBe(engineSourceHash());
});
