import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { SettingsPanel } from "./settings-panel";

/* oxlint-disable typescript/no-unsafe-call -- jest-dom matchers are typed at runtime */

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex-helpers/react/sessions"), () => ({
  useSessionId: () => ["session-1"],
  useSessionMutation: () => vi.fn<() => void>(),
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex/react"), () => ({
  useMutation: () => vi.fn<() => void>(),
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("next-intl"), () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params === undefined ? `t:${key}` : `t:${key}:${JSON.stringify(params)}`,
}));

const baseSettings = {
  allowBetRetraction: true,
  allowGuessTitleArtist: true,
  bettingWindowSeconds: 15,
  maxYear: 2025,
  minYear: 1950,
  showLiveBets: true,
  startingCoins: 3,
  targetTimelineSize: 10,
  turnSeconds: 30,
};

afterEach(() => {
  cleanup();
});

describe("SettingsPanel", () => {
  it("shows the read-only summary to non-hosts", () => {
    render(<SettingsPanel code="ABC234" currentSettings={baseSettings} isHost={false} />);

    expect(screen.getByText("t:settings.title")).toBeInTheDocument();
    expect(screen.getByText("t:settings.yearRange")).toBeInTheDocument();
  });

  it("shows editing controls for hosts", () => {
    const { container } = render(
      <SettingsPanel code="ABC234" currentSettings={{ ...baseSettings }} isHost />,
    );

    fireEvent.click(screen.getByRole("button"));

    expect(screen.getAllByRole("slider")).toHaveLength(6);
    expect(screen.getByRole("slider", { name: "t:settings.minimumYear" }).getAttribute("min")).toBe(
      "1950",
    );
    expect(screen.getByRole("slider", { name: "t:settings.maximumYear" }).getAttribute("max")).toBe(
      "2025",
    );

    const sliderTracks = container.querySelectorAll('[data-slot="slider-track"]');
    expect(sliderTracks.length).toBeGreaterThan(0);
    for (const track of sliderTracks) {
      expect(track.parentElement).toHaveClass("rounded-lg", "bg-secondary");
    }
  });
});
