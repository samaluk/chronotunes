import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { useState } from "react";
import { useView } from "../blood/view";
import { roomStep, type RoomState } from "./room-actions";

/* oxlint-disable typescript/no-unsafe-call -- jest-dom matchers are typed at runtime */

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

function Room({ host }: { host: boolean }) {
  const renderView = useView();
  const [state, setState] = useState<RoomState>(null);
  const input = {
    id: "room",
    held: "chronotunes:room:me",
    code: "ABC234",
    status: "lobby",
    viewer: "me",
    settings: baseSettings,
    pending: false,
    missing: false,
    players: [{ _id: "me", displayName: "Bea", isHost: host }],
  };
  return renderView(roomStep(input, state).tree, (event) =>
    setState(roomStep(input, state, { event }).state),
  );
}

afterEach(() => {
  cleanup();
});

describe("SettingsPanel", () => {
  it("shows the read-only summary to non-hosts", () => {
    render(<Room host={false} />);

    expect(screen.getByText("t:settings.title")).toBeInTheDocument();
    expect(screen.getByText("t:settings.yearRange")).toBeInTheDocument();
  });

  it("shows editing controls for hosts", () => {
    const { container } = render(<Room host />);

    fireEvent.click(screen.getByRole("button", { name: "t:settings.title" }));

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
