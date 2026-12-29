import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { locks } from "node:worker_threads";
import { getFunctionName } from "convex/server";
import type { ComponentProps } from "react";

import { useRoomActions } from "../../../components/lobby/use-room-actions";
import { LobbyPageContent } from "./lobby-page-content";

const mutation = vi.fn<() => void>();
const queries = new Map<string, unknown>();

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex/react"), () => ({
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) => queries.get(getFunctionName(ref)),
}));

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
const sessionIdMock = vi.fn<() => string[]>(() => ["session-123"]);

// oxlint-disable-next-line landmines/no-test-doubles -- TODO(landmines): remove grandfathered violation.
vi.mock(import("convex-helpers/react/sessions"), () => ({
  useSessionId: () => sessionIdMock(),
  useSessionMutation: () => mutation,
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
    queries.clear();
  });

  it("only heartbeats after acquiring the seat, even without Promise.withResolvers", async () => {
    queries.set("lobbies:get", { _id: "room", status: "waiting" });
    queries.set("players:list", []);
    queries.set("players:getMe", { _id: "seat", lobbyId: "room" });
    Object.defineProperty(navigator, "locks", { configurable: true, value: locks });
    const descriptors = Object.getOwnPropertyDescriptors(Promise);
    try {
      Reflect.deleteProperty(Promise, "withResolvers");
      const owner = render(<LobbyPageContent code="ABC234" />);
      const leave = () => screen.getByRole("button", { name: "t:lobby.leave" });
      await waitFor(() => expect(leave().hasAttribute("disabled")).toBe(false));
      const standby = render(<LobbyPageContent code="ABC234" />);
      expect(mutation).toHaveBeenCalledOnce();
      expect(mutation).toHaveBeenCalledWith(expect.objectContaining({ roomId: "room" }));
      owner.unmount();
      await waitFor(() => expect(leave().hasAttribute("disabled")).toBe(false));
      expect(mutation).toHaveBeenCalledTimes(2);
      standby.unmount();
    } finally {
      Object.defineProperties(Promise, descriptors);
      Reflect.deleteProperty(navigator, "locks");
    }
  });

  it("shows an invalid-code message when code is empty", () => {
    render(<LobbyPageContent code="" />);
    expect(screen.getByRole("link", { name: "t:lobby.returnHome" }).getAttribute("href")).toBe("/");

    // oxlint-disable-next-line typescript/no-unsafe-call
    expect(screen.getByText("t:lobby.invalidLobbyCode")).toBeInTheDocument();
  });

  it("shows a loading skeleton while queries are pending", () => {
    const { container } = render(<LobbyPageContent code="ABC234" />);

    // oxlint-disable-next-line typescript/no-unsafe-call
    expect(screen.getByText("t:lobby.title")).toBeInTheDocument();
    expect(container.querySelector("[class*=animate]")).not.toBeNull();
  });

  it("offers a home link when the lobby is missing and player queries are skipped", () => {
    queries.set("lobbies:get", null);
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
        held: `chronotunes:${id}:Rin`,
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
