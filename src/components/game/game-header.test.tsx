import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { GameHeader } from "./game-header";
import type { GameContextValue } from "./game-context";

/* oxlint-disable typescript/no-unsafe-call -- jest-dom matchers are typed at runtime */

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
const stateMock = vi.fn<() => { state: Partial<GameContextValue["state"]> }>(() => ({
  state: { phase: "placing" },
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("./game-context"), () => ({
  useGame: () => stateMock(),
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("next-intl"), () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params === undefined ? `t:${key}` : `t:${key}:${JSON.stringify(params)}`,
}));

afterEach(() => {
  cleanup();
});

describe("GameHeader", () => {
  it("renders round header content", () => {
    render(<GameHeader />);

    // The header shows the phase label and round number for the placing phase.
    expect(screen.getByText("t:phase.placing")).toBeInTheDocument();
    expect(screen.getByText(/t:game.round/)).toBeInTheDocument();
  });
});

it("persists mute changes and restores the volume control", () => {
  render(<GameHeader />);
  fireEvent.click(screen.getByRole("button", { name: "t:player.mute" }));
  expect(localStorage.getItem("chronotunes-muted")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "t:player.unmute" }));
  expect(localStorage.getItem("chronotunes-muted")).toBe("false");
});
