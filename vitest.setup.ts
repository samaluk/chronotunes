import { cleanup } from "@testing-library/react";
import "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach } from "vite-plus/test";

if (!("getEntriesByType" in performance)) {
  Object.defineProperty(performance, "getEntriesByType", {
    value: (): PerformanceEntryList => [],
  });
}

afterEach(() => {
  cleanup();
});
