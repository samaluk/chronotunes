import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en.json";
import { cleanup, render, screen } from "@testing-library/react";
import type { GenericId } from "convex/values";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { PlayersBar } from "./players-bar";

/* oxlint-disable typescript/no-unsafe-call -- jest-dom matchers are typed at runtime */

// oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion
const mockLobbyId = "lobby123" as GenericId<"lobbies">;

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
const playersQueryMock = vi.fn<() => unknown>(() => undefined);

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex/react"), () => ({
  useQuery: () => playersQueryMock(),
}));

/* oxlint-disable typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion */
const createRosterPlayer = (overrides: Record<string, unknown>) => ({
  _id: "p1" as GenericId<"players">,
  coins: 3,
  displayName: "P1",
  isHost: true,
  lobbyId: mockLobbyId,
  sessionId: "session-1",
  timeline: [],
  timelineSize: 0,
  ...overrides,
});

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex-helpers/react/sessions"), () => ({
  useSessionId: () => ["session-1"],
  useSessionMutation: () => vi.fn<() => void>(),
  useSessionQuery: () => null,
}));

afterEach(() => {
  cleanup();
});

describe("PlayersBar", () => {
  it("renders a skeleton while the roster loads", () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
    playersQueryMock.mockReturnValue(undefined);
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PlayersBar lobbyId={mockLobbyId} />
      </NextIntlClientProvider>,
    );

    expect(container.querySelector(".animate-pulse")).not.toBeNull();
  });

  it("renders the roster once players load", () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
    playersQueryMock.mockReturnValue([
      createRosterPlayer({ displayName: "Host", isHost: true, sessionId: "session-1" }),
      createRosterPlayer({
        _id: "p2",
        displayName: "Rival",
        isHost: false,
        sessionId: "session-2",
        timelineSize: 4,
      }),
    ]);

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PlayersBar lobbyId={mockLobbyId} />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("Host")).toBeInTheDocument();
    expect(screen.getByText("Rival")).toBeInTheDocument();
  });
});
