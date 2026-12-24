import { cleanup, render, screen } from "@testing-library/react";
import type { GenericId } from "convex/values";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import messages from "../../../messages/en.json";
import { GameResults } from "./game-results";

// oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion
const mockLobbyId = "lobby123" as GenericId<"lobbies">;

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex/react"), () => ({
  // oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
  useMutation: vi.fn<() => () => void>(() => vi.fn<() => void>()),
  // oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
  useQuery: vi.fn<() => unknown>(() => results),
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex-helpers/react/sessions"), () => ({
  SessionProvider: ({ children }: { children: React.ReactNode }) => children,
  // oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
  useSessionMutation: vi.fn<() => () => void>(() => vi.fn<() => void>()),
  // oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
  useSessionQuery: vi.fn<() => null>(() => null),
}));

let results: unknown = null;

function renderResults() {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <GameResults code="ABC123" lobbyId={mockLobbyId} />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  results = null;
  cleanup();
  vi.restoreAllMocks();
});

describe("GameResults", () => {
  it("shows empty state when no results found", () => {
    renderResults();

    // oxlint-disable-next-line typescript/no-unsafe-call
    expect(screen.getByText("No game results found")).toBeInTheDocument();
  });

  it("keeps first place reserved when the recorded winner leaves", () => {
    results = {
      game: { currentRoundNumber: 7, winnerPlayerId: "departed" },
      players: [{ _id: "present", displayName: "Sam", timeline: [], timelineSize: 0 }],
      rounds: [],
    };
    renderResults();
    expect(screen.queryByText(messages.gameOver.winnerLeft)).not.toBeNull();
    expect(screen.queryByText(messages.gameOver.winner)).toBeNull();
    expect(screen.getAllByText("Sam")).toHaveLength(1);
  });
});
