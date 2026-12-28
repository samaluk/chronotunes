import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import ErrorPage from "./error";

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("next-intl"), () => ({
  useTranslations: () => (key: string) => `translated:${key}`,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ErrorPage", () => {
  it("renders translated error UI", () => {
    render(<ErrorPage error={new Error("boom")} retry={() => {}} />);

    // oxlint-disable-next-line typescript/no-unsafe-call
    expect(screen.getByText("translated:error.somethingWrong")).toBeInTheDocument();
    // oxlint-disable-next-line typescript/no-unsafe-call
    expect(screen.getByRole("button", { name: "translated:common.tryAgain" })).toBeInTheDocument();
  });

  it("calls retry when Try Again is clicked", () => {
    const retry = vi.fn<() => void>();
    render(<ErrorPage error={new Error("boom")} retry={retry} />);

    fireEvent.click(screen.getByRole("button", { name: "translated:common.tryAgain" }));

    expect(retry).toHaveBeenCalledOnce();
  });
});
