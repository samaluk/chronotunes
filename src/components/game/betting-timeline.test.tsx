import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { expect, test } from "vite-plus/test";
import spanish from "../../../messages/es.json";
import messages from "../../../messages/en.json";
import { controls, useView } from "../blood/view";

function Timeline({
  loaded,
  live,
  locked = true,
}: {
  loaded: boolean;
  live?: boolean;
  locked?: boolean;
}) {
  const renderView = useView();
  const input = {
    round: "round-a",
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
    live,
    bets: ["Sol", "Kai"].map((name, i) => ({
      playerId: name.toLowerCase(),
      playerDisplayName: name,
      proposedIndex: 0,
      lockedIn: i === 1 && locked,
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

test("an optimistic selection expires with its round or a different server preview", () => {
  const input = {
    round: "round-b",
    me: { _id: "sol", displayName: "Sol", isHost: false, coins: 2 },
    turn: "lee",
    players: [],
    timeline: [],
    known: [],
    bets: [],
    busy: "",
    notice: false,
    loaded: true,
  };
  const preview = (round: string, server: number | null) =>
    controls({ betting: { input: { ...input, optimistic: { index: 0, round, server } } } });
  expect(preview("round-b", null).selected).toBe(0);
  expect(preview("round-a", null).selected).toBeNull();
  expect(preview("round-b", 1).selected).toBeNull();
});

for (const [locale, copy] of [
  ["en", messages],
  ["es", spanish],
] as const) {
  for (const locked of [false, true]) {
    test(`${locale} hides other players' ${locked ? "locks" : "previews"} when live bets are off`, () => {
      const panel = (live: boolean) => (
        <NextIntlClientProvider locale={locale} messages={copy}>
          <Timeline loaded live={live} locked={locked} />
        </NextIntlClientProvider>
      );
      const { container, rerender } = render(panel(false));
      expect(container.innerHTML).not.toContain("Kai");
      expect(screen.getByTitle("Sol").closest("button")?.disabled).toBe(locked);
      expect(screen.getByText(copy.common.newSong).closest("button")?.disabled).toBe(true);
      const name = locked ? copy.betting.slotTaken : copy.betting.confirmBet;
      expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(locked);
      rerender(panel(true));
      expect(screen.getByTitle("Kai").closest("button")?.disabled).toBe(locked);
    });
  }
}
