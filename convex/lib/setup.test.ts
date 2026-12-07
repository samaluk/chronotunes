import { describe, expect, test, expectTypeOf } from "vite-plus/test";

describe("setup verification", () => {
  test("vitest is configured correctly", () => {
    expect(1 + 1).toBe(2);
  });

  test("edge-runtime environment is available", () => {
    expectTypeOf(global).toBeObject();
  });
});
