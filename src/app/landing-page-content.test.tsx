import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { sessionKey, useSessionStorage } from "../components/landing/session-storage";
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
  localStorage.removeItem(sessionKey);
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

it("keeps the form usable after invalid input and unsuccessful entry requests", async () => {
  renderHook(useSessionStorage);
  localStorage.setItem(sessionKey, JSON.stringify(sessionIdMock()[0]));
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: sessionKey }));
  });
  render(<LandingPageContent />);
  const create = screen.getByRole("button", { name: "t:landing.createGame" });
  fireEvent.click(create);
  expect(create.hasAttribute("disabled")).toBe(false);
  fireEvent.change(screen.getByLabelText("t:landing.displayNameLabel"), {
    target: { value: "Lin" },
  });
  fireEvent.click(create);
  expect(create.hasAttribute("disabled")).toBe(true);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "t:landing.createGame" }).hasAttribute("disabled"),
    ).toBe(false),
  );
  const join = () => screen.getByRole("button", { name: "t:landing.joinGame" });
  fireEvent.click(join());
  fireEvent.input(screen.getByLabelText("t:landing.lobbyCodeLabel"), {
    target: { value: "ABC234" },
  });
  const submit = join();
  fireEvent.click(submit);
  expect(submit.hasAttribute("disabled")).toBe(true);
  await waitFor(() => expect(join().hasAttribute("disabled")).toBe(false));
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

it("waits for IME commit before validating the code and keeps the selection editable", () => {
  render(<LandingPageContent />);
  fireEvent.click(screen.getByRole("button", { name: "t:landing.joinGame" }));
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "t:landing.lobbyCodeLabel" });
  fireEvent.compositionStart(field);
  fireEvent.input(field, { target: { value: "ＡＢＣ２３４" }, isComposing: true });
  expect(field.value).toBe("ＡＢＣ２３４");
  fireEvent.compositionEnd(field, { data: "ＡＢＣ２３４" });
  expect(field.value).toBe("");
  fireEvent.compositionStart(field);
  fireEvent.input(field, { target: { value: "ab23" }, isComposing: true });
  fireEvent.compositionEnd(field, { data: "ab23" });
  field.setSelectionRange(1, 3);
  fireEvent.paste(field, { clipboardData: { getData: () => "BC2" } });
  expect(field.value).toBe("aBC23");
  fireEvent.input(field, { target: { value: "abc2345" } });
  expect(field.value).toBe("");
});
