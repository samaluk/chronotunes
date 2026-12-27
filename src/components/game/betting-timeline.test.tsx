import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { expect, test } from "vite-plus/test";
import messages from "../../../messages/en.json";
import { controls, useView } from "../blood/view";

function Timeline({ loaded }: { loaded: boolean }) {
  const renderView = useView();
  const input = {
    me: { _id: "sol", displayName: "Sol", isHost: false, coins: 2 },
    players: [],
    turn: "lee",
    placement: 2,
    timeline: [1990, 1994].map((year, i) => ({
      trackId: String(year),
      year,
      earnedAtRoundNumber: i,
      earnedBy: "placement",
    })),
    known: [],
    busy: "",
    notice: false,
    loaded,
    bets: ["Sol", "Kai"].map((name, i) => ({
      playerId: name.toLowerCase(),
      playerDisplayName: name,
      proposedIndex: 0,
      lockedIn: i === 1,
      declinedToBet: false,
    })),
  };
  return renderView(controls({ betting: { input } }).tree);
}

function show(loaded: boolean) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Timeline loaded={loaded} />
    </NextIntlClientProvider>,
  );
}

test("renders a slot on either side of each timeline entry", () => {
  show(true);
  expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(3);
  expect(screen.getAllByText(messages.common.knownTrack)).toHaveLength(2);
});
test("offers no slots before the round loads", () => {
  show(false);
  expect(screen.queryByRole("button")).toBeNull();
});
test("shows both coins and blocks the locked and turn slots", () => {
  show(true);
  for (const name of ["Kai", "Sol"])
    expect(screen.getByTitle(name).closest("button")?.disabled).toBe(true);
  expect(screen.getByText(messages.common.newSong).closest("button")?.disabled).toBe(true);
  expect(screen.getByText(messages.betting.openSlot).closest("button")?.disabled).toBe(false);
});
