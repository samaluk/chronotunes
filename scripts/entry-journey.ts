import { expect, test, type Page } from "@playwright/test";
import { button, profile, seat } from "./room-browser";

const sessionKey = "chronotunes-session-id";

async function restrict(page: Page, mode: "read" | "write" | "discard") {
  await page.addInitScript(
    ({ key, denial }) => {
      const { getItem, setItem } = Object.getOwnPropertyDescriptors(Storage.prototype);
      Storage.prototype.getItem = function (item) {
        if (item === key && denial === "read") throw new DOMException("Read blocked");
        return getItem.value?.call(this, item) ?? null;
      };
      Storage.prototype.setItem = function (item, value) {
        if (item === key) {
          if (denial === "write") throw new DOMException("Write blocked");
          if (denial === "discard") return;
          sessionStorage.setItem("unexpected-write", "yes");
        }
        setItem.value?.call(this, item, value);
      };
      window.addEventListener("enable-storage", () => {
        Object.defineProperties(Storage.prototype, { getItem, setItem });
      });
    },
    { key: sessionKey, denial: mode },
  );
}

test("a read denial on a saved lobby link preserves the existing host seat", async ({
  context,
  browser,
}) => {
  const errors: string[] = [];
  const { page } = await seat(context, "Lin", errors);
  await button(page, "Create Game").click();
  await expect(button(page, "Game Settings")).toBeVisible();
  await using second = await browser.newContext({ serviceWorkers: "block" });
  const { page: guest } = await seat(second, "Mira", errors);
  await button(guest, "Join Game").click();
  await guest.getByLabel("Lobby Code").fill(await page.locator("header code").innerText());
  await button(guest, "Join Game").click();
  await expect(button(page, "Start Game")).toBeEnabled();
  const blocked = await context.newPage();
  await restrict(blocked, "read");
  await blocked.goto(page.url());
  await expect(blocked.locator("header code")).toBeVisible();
  const status = blocked.getByRole("status").filter({ hasText: /browser storage/i });
  await expect(status).toBeVisible();
  await blocked.reload();
  await expect(status).toBeVisible();
  expect(await blocked.evaluate(() => sessionStorage.getItem("unexpected-write"))).toBeNull();
  await blocked.evaluate(() => window.dispatchEvent(new Event("enable-storage")));
  await button(blocked, "Try Again").click();
  await expect(blocked.getByText(/open in another tab/)).toBeVisible();
  await expect(button(blocked, "Start Game")).toBeDisabled();
  await page.reload();
  await expect(button(blocked, "Start Game")).toBeEnabled();
  await expect(button(page, "Start Game")).toBeDisabled();
  await blocked.close();
  await expect(button(page, "Start Game")).toBeEnabled();
  await expect(guest.getByText("Waiting for host to start the game...")).toBeVisible();
  expect(errors).toStrictEqual([]);
});

for (const [mode, locale] of [
  ["read", "en"],
  ["write", "es"],
  ["write", "en"],
  ["read", "es"],
  ["discard", "en"],
] as const) {
  test(`a fresh profile recovers from ${mode} denial in ${locale} without losing its draft`, async ({
    context,
  }) => {
    const errors: string[] = [];
    const { page, app } = await profile(context, errors);
    await context.addCookies([{ name: "locale", value: locale, url: app }]);
    await restrict(page, mode);
    await page.goto(app);
    const create = button(page, locale === "en" ? "Create Game" : "Crear juego");
    const name = page.locator("#displayName").filter({ visible: true });
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: locale === "en" ? /browser storage/i : /almacenamiento/i }),
    ).toBeVisible();
    await name.fill("Ámbar");
    await expect(create).toBeDisabled();
    await page.evaluate(() => window.dispatchEvent(new Event("enable-storage")));
    await button(page, locale === "en" ? "Try Again" : "Intentar de nuevo").click();
    await expect(create).toBeEnabled();
    await expect(name).toHaveValue("Ámbar");
    await create.click();
    await expect(page.locator("header code")).toBeVisible();
    expect(errors).toStrictEqual([]);
  });
}

test("a retry distinguishes a malformed session from inaccessible storage", async ({ context }) => {
  const errors: string[] = [];
  const { page, app } = await profile(context, errors);
  await context.addCookies([{ name: "locale", value: "es", url: app }]);
  await page.addInitScript((key) => localStorage.setItem(key, "{invalid"), sessionKey);
  await restrict(page, "read");
  await page.goto(app);
  await page.locator("#displayName").fill("Río");
  await expect(button(page, "Intentar de nuevo")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("enable-storage")));
  await button(page, "Intentar de nuevo").click();
  await expect(button(page, "Iniciar sesión nueva")).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key) === "{invalid", sessionKey)).toBe(
    true,
  );
  await button(page, "Iniciar sesión nueva").click();
  await expect(button(page, "Crear juego")).toBeEnabled();
  await expect(page.locator("#displayName")).toHaveValue("Río");
  await button(page, "Unirse al juego").click();
  await page.getByLabel("Código de sala").fill("000000");
  await button(page, "Unirse al juego").click();
  await expect(
    page.getByText("No hay ninguna sala con ese código.", { exact: true }),
  ).toBeVisible();
  expect(errors).toStrictEqual([]);
});

test("one create or join per browser task, with safe diagnostics and a real missing room", async ({
  context,
}) => {
  const errors: string[] = [];
  let received = Promise.withResolvers<() => void>();
  const requests: string[] = [];
  const { page } = await seat(context, "Nia", errors, undefined, (path, deny) => {
    if (!["lobbies:create", "lobbies:join"].includes(path)) return false;
    requests.push(path);
    received.resolve(deny);
    return requests.length <= 2;
  });
  for (const [label, error] of [
    ["Create Game", "Failed to create game"],
    ["Join Game", "Failed to join game"],
  ]) {
    const action = button(page, label);
    if (label === "Join Game") {
      await action.click();
      await page.getByLabel("Lobby Code").fill("000000");
    }
    await action.evaluate((node: HTMLButtonElement) => {
      node.click();
      node.click();
    });
    await expect(page.getByLabel("Display Name")).toBeDisabled();
    const deny = await received.promise;
    received = Promise.withResolvers<() => void>();
    deny();
    await expect(page.getByText(error, { exact: true })).toBeVisible();
  }
  await button(page, "Join Game").click();
  await expect(page.getByText("No lobby matches that code.", { exact: true })).toBeVisible();
  expect(requests).toStrictEqual(["lobbies:create", "lobbies:join", "lobbies:join"]);
  expect(await page.getByText(/Denied|CONVEX|Request ID|Server Error/).count()).toBe(0);
  expect(errors).toStrictEqual([]);
});

test("a paste retains the suffix and clicking Join during invalid composition reports one error", async ({
  context,
}) => {
  const errors: string[] = [];
  const sent = Promise.withResolvers<void>();
  let requests = 0;
  await context.grantPermissions(["clipboard-write", "clipboard-read"]);
  const { page } = await seat(context, "Vega", errors, undefined, () => {
    requests += 1;
    sent.resolve();
    return true;
  });
  await button(page, "Join Game").click();
  const code = page.getByRole("textbox", { name: "Lobby Code" });
  await code.pressSequentially("ABC234");
  await code.evaluate((input: HTMLInputElement) => input.setSelectionRange(1, 4));
  await page.evaluate(() => navigator.clipboard.writeText("XY"));
  await code.press("ControlOrMeta+v");
  await expect(code).toHaveValue("AXY34");
  expect(await code.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(3);
  await code.pressSequentially("Z");
  await expect(code).toHaveValue("AXYZ34");
  await code.evaluate((input: HTMLInputElement) => input.setSelectionRange(1, 4));
  await code.pressSequentially("bc2");
  await expect(code).toHaveValue("Abc234");
  expect(await code.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(4);
  await code.press("ControlOrMeta+a");
  const session = await context.newCDPSession(page);
  await session.send("Input.imeSetComposition", {
    text: "ＡＢＣ２３４",
    selectionStart: 6,
    selectionEnd: 6,
  });
  await button(page, "Join Game").click();
  await expect(code).toHaveValue("");
  expect(await page.getByText(/Invalid lobby code/).count()).toBe(1);
  expect(requests).toBe(0);
  await code.fill("ABC234");
  await button(page, "Join Game").click();
  await expect(code).toBeDisabled();
  await sent.promise;
  expect(requests).toBe(1);
  expect(errors).toStrictEqual([]);
});

for (const change of ["rotate", "remove", "no change"]) {
  test(`a delayed create checks its original session after ${change}`, async ({ context }) => {
    const errors: string[] = [];
    const pending = Promise.withResolvers<() => void>();
    let first = true;
    const { page } = await seat(context, "Previous", errors, undefined, (_path, _deny, forward) => {
      if (!first) return false;
      first = false;
      pending.resolve(forward);
      return true;
    });
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(button(other, "Create Game")).toBeEnabled();
    const create = button(page, "Create Game");
    await create.click();
    const release = await pending.promise;
    await expect(page.getByLabel("Display Name")).toBeDisabled();
    if (change === "no change") {
      release();
      await expect(button(page, "Game Settings")).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem("chronotunes-display-name"))).toBe(
        "Previous",
      );
      await expect(page.getByText("Game created!", { exact: true })).toHaveCount(1);
      expect(errors).toStrictEqual([]);
      return;
    }
    const changed = await page.evaluateHandle(
      (key) => ({
        done: new Promise<void>((resolve) => {
          window.addEventListener("storage", (event) => {
            if (event.key === key) resolve();
          });
        }),
      }),
      sessionKey,
    );
    await other.evaluate(
      ({ key, change }) => {
        if (change === "rotate") localStorage.setItem(key, JSON.stringify(crypto.randomUUID()));
        else localStorage.removeItem(key);
      },
      { key: sessionKey, change },
    );
    await changed.evaluate((handle) => handle.done);
    release();
    await expect(create).toBeEnabled();
    expect(await page.evaluate(() => localStorage.getItem("chronotunes-display-name"))).toBeNull();
    await page.getByLabel("Display Name").fill("Current");
    await create.click();
    await expect(button(page, "Game Settings")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("chronotunes-display-name"))).toBe(
      "Current",
    );
    await expect(page.getByText("Game created!", { exact: true })).toHaveCount(1);
    expect(errors).toStrictEqual([]);
  });
}

test("a restored landing page keeps its draft and ignores a creation from the hidden page", async ({
  context,
}) => {
  const errors: string[] = [];
  const pending = Promise.withResolvers<() => void>();
  let held = false;
  const { page, app } = await profile(context, errors, undefined, (path, _deny, forward) => {
    if (path !== "lobbies:create" || held) return false;
    held = true;
    pending.resolve(forward);
    return true;
  });
  await page.goto(app + "/lobby/000000");
  await page.getByRole("link", { name: "Return Home" }).click();
  const name = page.getByRole("textbox", { name: "Display Name" });
  await name.fill("Cal");
  await button(page, "Create Game").click();
  const release = await pending.promise;
  await expect(name).toBeDisabled();
  const origin = await page.evaluate(() => performance.timeOrigin);
  await page.goBack();
  await expect(page.getByRole("link", { name: "Return Home" })).toBeVisible();
  await page.goForward();
  await expect(name).toHaveValue("Cal");
  await expect(name).toBeEnabled();
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
  await name.fill("Cal Two");
  release();
  await button(page, "Create Game").click();
  await expect(button(page, "Game Settings")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("chronotunes-display-name"))).toBe(
    "Cal Two",
  );
  await expect(page.getByText("Game created!", { exact: true })).toHaveCount(1);
  expect(errors).toStrictEqual([]);
});

test("four fresh tabs establish exactly one stored session, even across reload", async ({
  context,
}) => {
  const errors: string[] = [];
  const { page, app } = await profile(context, errors);
  await context.addInitScript((key) => {
    const { setItem } = Object.getOwnPropertyDescriptors(Storage.prototype);
    Storage.prototype.setItem = function (item, value) {
      if (item === key) {
        const count = Number(sessionStorage.getItem("session-writes"));
        setItem.value?.call(sessionStorage, "session-writes", String(count + 1));
      }
      setItem.value?.call(this, item, value);
    };
  }, sessionKey);
  const pages = [
    page,
    ...(await Promise.all([context.newPage(), context.newPage(), context.newPage()])),
  ];
  await Promise.all(
    pages.map(async (tab) => {
      await tab.goto(app);
      await expect(button(tab, "Create Game")).toBeEnabled();
    }),
  );
  await page.reload();
  await expect(button(page, "Create Game")).toBeEnabled();
  await page.getByLabel("Display Name").fill("Lin");
  await button(page, "Create Game").click();
  await expect(button(page, "Game Settings")).toBeVisible();
  await Promise.all(
    pages.slice(1).map(async (tab) => {
      await tab.goto(page.url());
      await expect(button(tab, "Game Settings")).toBeVisible();
    }),
  );
  const counts = await Promise.all(
    pages.map((tab) => tab.evaluate(() => Number(sessionStorage.getItem("session-writes")))),
  );
  expect(counts.reduce((sum, n) => sum + n, 0)).toBe(1);
  expect(errors).toStrictEqual([]);
});
