import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { ComponentProps } from "react";

import { useRoomActions } from "../../../components/lobby/use-room-actions";
import { LobbyPageContent } from "./lobby-page-content";

const leaveLobbyMock = vi.fn<() => void>();
// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
const getQueryMock = vi.fn<() => unknown>(() => undefined);

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex/react"), () => ({
  useQuery: () => getQueryMock(),
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
const sessionIdMock = vi.fn<() => string[]>(() => ["session-123"]);

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex-helpers/react/sessions"), () => ({
  useSessionId: () => sessionIdMock(),
  useSessionMutation: () => leaveLobbyMock,
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("@/i18n/routing"), async (importOriginal) => ({
  ...(await importOriginal()),
  Link: ({ children, href, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({
    push: vi.fn<(url: string) => void>(),
    prefetch: vi.fn<(url: string) => void>(),
  }),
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

describe("LobbyPageContent", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows an invalid-code message when code is empty", () => {
    render(<LobbyPageContent code="" />);
    expect(screen.getByRole("link", { name: "t:lobby.returnHome" }).getAttribute("href")).toBe("/");

    // oxlint-disable-next-line typescript/no-unsafe-call
    expect(screen.getByText("t:lobby.invalidLobbyCode")).toBeInTheDocument();
  });

  it("shows a loading skeleton while queries are pending", () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
    getQueryMock.mockReturnValue(undefined);
    const { container } = render(<LobbyPageContent code="ABC234" />);

    // oxlint-disable-next-line typescript/no-unsafe-call
    expect(screen.getByText("t:lobby.title")).toBeInTheDocument();
    expect(container.querySelector("[class*=animate]")).not.toBeNull();
  });

  it("offers a home link when the lobby is missing and player queries are skipped", () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
    getQueryMock.mockReturnValueOnce(null).mockReturnValue(undefined);
    render(<LobbyPageContent code="ABC234" />);

    expect(screen.getByRole("link", { name: "t:lobby.returnHome" }).getAttribute("href")).toBe("/");
  });
});

it("ignores old callbacks after switching rooms, returning and unmounting", () => {
  const { result, rerender, unmount } = renderHook(
    (id: string) =>
      useRoomActions({
        id,
        code: "ABC234",
        viewer: "Rin",
        players: [],
        pending: false,
        missing: false,
      }),
    { initialProps: "first" },
  );
  const { send } = result.current;
  let token = 0;
  act(() => {
    token = send({ event: "copy" })?.token ?? 0;
  });
  expect(token).toBeGreaterThan(0);
  rerender("second");
  rerender("first");
  act(() => {
    const retry = send({ event: "copy" });
    expect(send({ token, ok: true })?.success).toBe("");
    expect(send({ token: retry?.token, ok: true })?.success).toBe("common.copied");
    const leave = send({ event: "leave" });
    expect(send({ token: leave?.token, ok: false })?.error).toBe("lobby.failedToLeave");
  });
  unmount();
  expect(send({ token, ok: true })).toBeUndefined();
});
