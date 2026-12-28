import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { LandingPageContent } from "./landing-page-content";

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex/react"), () => ({
  // oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
  useMutation: vi.fn<() => () => void>(() => vi.fn<() => void>()),
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("@/i18n/routing"), () => ({
  useRouter: () => ({
    push: vi.fn<(url: string) => void>(),
    prefetch: vi.fn<(url: string) => void>(),
  }),
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
const sessionIdMock = vi.fn<() => string[]>(() => ["session-123"]);

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex-helpers/react/sessions"), () => ({
  useSessionId: () => sessionIdMock(),
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("next-intl"), () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params === undefined ? `t:${key}` : `t:${key}:${JSON.stringify(params)}`,
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("@/components/ui/locale-switcher"), () => ({
  LocaleSwitcher: () => <div data-testid="locale-switcher" />,
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("@/components/ui/theme-toggle"), () => ({
  ThemeToggle: () => <div data-testid="theme-toggle" />,
}));

afterEach(() => {
  cleanup();
});

describe("LandingPageContent", () => {
  it("renders title, tagline, and create button", () => {
    render(<LandingPageContent />);

    // oxlint-disable-next-line typescript/no-unsafe-call
    expect(screen.getByText("t:landing.title")).toBeInTheDocument();
    // oxlint-disable-next-line typescript/no-unsafe-call
    expect(screen.getByText("t:landing.tagline")).toBeInTheDocument();
    // oxlint-disable-next-line typescript/no-unsafe-call
    expect(screen.getByRole("button", { name: "t:landing.createGame" })).toBeInTheDocument();
  });

  it("shows the join form when Join is clicked and cancels back", () => {
    render(<LandingPageContent />);

    fireEvent.click(screen.getByRole("button", { name: "t:landing.joinGame" }));
    expect(screen.getAllByRole("textbox").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "t:common.cancel" }));
    // oxlint-disable-next-line typescript/no-unsafe-call
    expect(screen.getByRole("button", { name: "t:landing.createGame" })).toBeInTheDocument();
  });
});

it("keeps the form usable after invalid input and an unsuccessful create", async () => {
  render(<LandingPageContent />);
  const create = screen.getByRole("button", { name: "t:landing.createGame" });
  fireEvent.click(create);
  expect(create.hasAttribute("disabled")).toBe(false);
  fireEvent.change(screen.getByLabelText("t:landing.displayNameLabel"), {
    target: { value: "Lin" },
  });
  fireEvent.click(create);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "t:landing.createGame" }).hasAttribute("disabled"),
    ).toBe(false),
  );
});

it("blocks compatibility characters before the code widget can convert them to ASCII", () => {
  render(<LandingPageContent />);
  fireEvent.click(screen.getByRole("button", { name: "t:landing.joinGame" }));
  const field = screen.getByRole("textbox", { name: "t:landing.lobbyCodeLabel" });
  const insert = (data: string) =>
    fireEvent(
      field,
      new InputEvent("beforeinput", {
        data,
        bubbles: true,
        cancelable: true,
        inputType: "insertText",
      }),
    );
  expect(insert("a")).toBe(true);
  expect(insert("ａ")).toBe(false);
  expect(insert("١")).toBe(false);
});
