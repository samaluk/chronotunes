import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import messages from "../../../messages/en.json";
import { GameTimer, type GameTimerProps } from "./game-timer";

function renderClock(props: GameTimerProps) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <GameTimer {...props} />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("GameTimer", () => {
  it.each([
    { elapsed: 0, label: "0:15", progress: "100", expired: false },
    { elapsed: 6000, label: "0:09", progress: "60", expired: false },
    { elapsed: 15000, label: "0:00", progress: "0", expired: true },
    { elapsed: 35000, label: "-0:20", progress: "0", expired: true },
  ])(
    "measures betting from the confirmed placement after $elapsed ms",
    ({ elapsed, label, progress, expired }) => {
      const submittedAt = 1_800_000_035_000;
      vi.setSystemTime(submittedAt + elapsed);
      renderClock({ startedAt: submittedAt - 35_000, submittedAt, totalSeconds: 15 });
      expect(screen.getByText(label)).toBeDefined();
      expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(progress);
      expect(Boolean(screen.queryByText("Time's up"))).toBe(expired);
    },
  );

  it("shows the full configured window on the first tick without counting placement time", () => {
    vi.setSystemTime(100_100);
    renderClock({ startedAt: 65_000, submittedAt: 100_000, totalSeconds: 25 });
    expect(screen.getByText("0:25")).toBeDefined();
  });

  it("uses the configured window and round start for legacy rounds without a submission time", () => {
    vi.setSystemTime(100_000);
    renderClock({ startedAt: 96_000, totalSeconds: 25 });
    expect(screen.getByText("0:21")).toBeDefined();
  });

  it("keeps turn time independent of betting and respects the progress setting", () => {
    vi.setSystemTime(100_000);
    renderClock({
      startedAt: 65_000,
      submittedAt: 100_000,
      totalSeconds: 60,
      showProgress: false,
      variant: "turn",
    });
    expect(screen.getByText("0:25")).toBeDefined();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("hides the clock without a persisted start", () => {
    const { container } = renderClock({ totalSeconds: 15 });
    expect(container.textContent).toBe("");
  });
});
