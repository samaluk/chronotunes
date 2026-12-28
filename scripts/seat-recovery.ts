import { expect, test, type Page } from "@playwright/test";
import { button, profile, seat } from "./room-browser";

const sessionKey = "chronotunes-session-id";
const disruptions = ["rotate", "remove", "invalid", "blocked"] as const;
type Disruption = (typeof disruptions)[number];
const saved = (page: Page) => page.evaluate(() => localStorage.getItem("chronotunes-display-name"));
const nameField = (page: Page) => page.locator("#displayName:visible");
const codeField = (page: Page) => page.locator("#joinCode:visible");

async function interrupt(page: Page, mode: Disruption) {
  await page.evaluate(
    ({ key, mode }) => {
      if (mode === "rotate") localStorage.setItem(key, JSON.stringify(crypto.randomUUID()));
      if (mode === "remove") localStorage.removeItem(key);
      if (mode === "invalid") localStorage.setItem(key, "{invalid");
      if (mode === "blocked") {
        const { getItem, setItem } = Object.getOwnPropertyDescriptors(Storage.prototype);
        Storage.prototype.getItem = function (item) {
          if (item === key) throw new DOMException("Read blocked");
          return getItem.value?.call(this, item) ?? null;
        };
        Storage.prototype.setItem = function (item, value) {
          if (item === key) sessionStorage.setItem("unexpected-write", "yes");
          setItem.value?.call(this, item, value);
        };
        window.addEventListener("enable-storage", () => {
          Object.defineProperties(Storage.prototype, { getItem, setItem });
        });
      }
    },
    { key: sessionKey, mode },
  );
}

async function recover(page: Page, mode: Disruption) {
  if (mode === "invalid") await button(page, "Start new session").click();
  if (mode === "blocked") {
    await button(page, "Try Again").waitFor();
    const attempted = await page.evaluate(() => sessionStorage.getItem("unexpected-write"));
    await page.evaluate(() => window.dispatchEvent(new Event("enable-storage")));
    await button(page, "Try Again").click();
    return attempted;
  }
  return null;
}

for (const mode of disruptions) {
  for (const join of [false, true]) {
    const label = join ? "Join Game" : "Create Game";
    test(`${label} verifies storage before submission and after a delayed result with ${mode}`, async ({
      context,
    }) => {
      const errors: string[] = [];
      const sent = Promise.withResolvers<() => void>();
      const requests: string[] = [];
      const { page } = await seat(context, "Vela", errors, undefined, (path, deny, forward) => {
        if (path !== "lobbies:create" && path !== "lobbies:join") return false;
        requests.push(path);
        if (requests.length > 1) return false;
        sent.resolve(join ? deny : forward);
        return true;
      });
      const action = button(page, label);
      if (join) {
        await action.click();
        await codeField(page).fill("000000");
      }
      await interrupt(page, mode);
      await action.click();
      expect(await recover(page, mode)).toBeNull();
      await expect(nameField(page)).toBeEnabled();
      await expect(action).toBeEnabled();
      expect(requests).toHaveLength(0);
      await action.click();
      const release = await sent.promise;
      await expect(nameField(page)).toBeDisabled();
      await interrupt(page, mode);
      release();
      expect(await recover(page, mode)).toBeNull();
      await expect(nameField(page)).toBeEnabled();
      await expect(action).toBeEnabled();
      await expect(nameField(page)).toHaveValue("Vela");
      expect(await saved(page)).toBeNull();
      await expect(page.getByText(/Game created!|Failed to join game|Joined game!/)).toHaveCount(0);
      await action.click();
      if (join)
        await expect(
          page
            .getByRole("region", { name: "Notifications" })
            .getByText("No lobby matches that code."),
        ).toBeVisible();
      else await expect(button(page, "Game Settings")).toBeVisible();
      expect(requests).toHaveLength(2);
      expect(errors).toStrictEqual([]);
    });
  }
}

for (const es of [false, true]) {
  for (const active of [false, true]) {
    test(`reopen a delayed seat in ${es ? "Spanish" : "English"} during ${active ? "play" : "setup"}`, async ({
      browser,
      context,
    }) => {
      const errors: string[] = [];
      const { page: host } = await seat(context, "Paz", errors);
      const code = await createRoom(host);
      await expect(button(host, "Game Settings")).toBeVisible();
      await using guest = await browser.newContext({
        serviceWorkers: "block",
        viewport: { width: 320, height: 740 },
      });
      const pending = Promise.withResolvers<() => void>();
      let joins = 0;
      const { page, app } = await profile(guest, errors, undefined, (path, _deny, forward) => {
        if (path !== "lobbies:join") return false;
        joins += 1;
        if (joins > 1) return false;
        pending.resolve(forward);
        return true;
      });
      if (es) await guest.addCookies([{ name: "locale", value: "es", url: app }]);
      await page.goto(app + "/lobby/000000");
      const home = page.getByRole("link", { name: es ? "Volver al inicio" : "Return Home" });
      await home.click();
      const name = nameField(page);
      await expect(button(page, es ? "Crear juego" : "Create Game")).toBeEnabled();
      await name.fill("Luna");
      const join = button(page, es ? "Unirse al juego" : "Join Game");
      await join.click();
      await codeField(page).fill(code);
      await join.click();
      const release = await pending.promise;
      await page.goBack();
      await expect(home).toBeVisible();
      await page.goForward();
      await expect(name).toHaveValue("Luna");
      await name.fill("Edited");
      release();
      await expect(host.getByText("Luna", { exact: true })).toBeVisible();
      if (active) {
        await button(host, "Start Game").click();
        await expect(host.getByText("Video unavailable")).toBeVisible();
      }
      const open = button(page, es ? "Volver a la sala" : "Open existing seat");
      await expect(open).toHaveCount(0);
      await expect(name).toHaveValue("Edited");
      await join.click();
      await expect(open).toBeVisible();
      await expect(open).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      expect(await saved(page)).toBeNull();
      await codeField(page).focus();
      await page.keyboard.press("Tab");
      await expect(open).toBeFocused();
      await page.keyboard.press("Enter");
      await page.waitForURL("**/lobby/" + code);
      if (active)
        await expect(
          page.getByText(es ? "Video no disponible" : "Video unavailable"),
        ).toBeVisible();
      else
        await expect(
          page.getByText(es ? /Esperando a que el anfitrión/ : /Waiting for host/),
        ).toBeVisible();
      await expect(page.getByText(/Joined game!|Te has unido al juego/)).toHaveCount(0);
      await expect(page.getByText("Edited", { exact: true })).toHaveCount(0);
      expect(await saved(page)).toBeNull();
      expect(joins).toBe(2);
      expect(errors).toStrictEqual([]);
    });
  }
}

async function createRoom(page: Page) {
  await button(page, "Create Game").click();
  return page.locator("header code").innerText();
}

async function retryRoom(page: Page, code: string) {
  await nameField(page).fill("New draft");
  await button(page, "Join Game").click();
  await codeField(page).fill(code);
  await button(page, "Join Game").click();
}

for (const mode of disruptions) {
  test(`opening an existing seat rechecks storage after ${mode}`, async ({ context }) => {
    const errors: string[] = [];
    let joins = 0;
    const { page } = await seat(context, "Uma", errors, undefined, (path) => {
      if (path === "lobbies:join") joins += 1;
      return false;
    });
    const code = await createRoom(page);
    await expect(button(page, "Game Settings")).toBeVisible();
    await page.goto(new URL("/", page.url()).href);
    await expect(button(page, "Create Game")).toBeEnabled();
    await expect(nameField(page)).toHaveValue((await saved(page)) ?? "");
    await retryRoom(page, code);
    await expect(button(page, "Open existing seat")).toBeVisible();
    await interrupt(page, mode);
    await button(page, "Open existing seat").click();
    expect(await recover(page, mode)).toBeNull();
    await expect(nameField(page)).toBeEnabled();
    await expect(button(page, "Join Game")).toBeEnabled();
    await expect(button(page, "Open existing seat")).toHaveCount(0);
    await expect(nameField(page)).toHaveValue("New draft");
    expect(await saved(page)).toBe("Uma");
    expect(joins).toBe(1);
    expect(errors).toStrictEqual([]);
  });
}

test("switching codes clears the offer and another game's nonmember cannot reopen it", async ({
  browser,
  context,
}) => {
  const errors: string[] = [];
  const { page } = await seat(context, "Paz", errors);
  const first = await createRoom(page);
  await expect(button(page, "Game Settings")).toBeVisible();
  await using other = await browser.newContext({ serviceWorkers: "block" });
  const { page: host } = await seat(other, "Suri", errors);
  const second = await createRoom(host);
  await expect(button(host, "Game Settings")).toBeVisible();
  await using guest = await browser.newContext({ serviceWorkers: "block" });
  const { page: player } = await seat(guest, "Kai", errors);
  await button(player, "Join Game").click();
  await codeField(player).fill(second);
  await button(player, "Join Game").click();
  await button(host, "Start Game").click();
  await expect(player.getByText("Video unavailable")).toBeVisible();
  await page.goto(new URL("/", page.url()).href);
  await expect(button(page, "Create Game")).toBeEnabled();
  await expect(nameField(page)).toHaveValue((await saved(page)) ?? "");
  await retryRoom(page, first);
  await expect(button(page, "Open existing seat")).toBeVisible();
  await codeField(page).fill(second);
  await expect(button(page, "Open existing seat")).toHaveCount(0);
  await button(page, "Join Game").click();
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("This game has already started."),
  ).toBeVisible();
  await expect(button(page, "Open existing seat")).toHaveCount(0);
  await expect(nameField(page)).toHaveValue("New draft");
  expect(await saved(page)).toBe("Paz");
  expect(errors).toStrictEqual([]);
});

test("a failed Join from a hidden page cannot interrupt a new attempt", async ({ context }) => {
  const errors: string[] = [];
  const first = Promise.withResolvers<() => void>();
  const second = Promise.withResolvers<() => void>();
  let joins = 0;
  const { page, app } = await profile(context, errors, undefined, (path, deny, forward) => {
    if (path !== "lobbies:join") return false;
    joins += 1;
    if (joins === 1) first.resolve(deny);
    else second.resolve(forward);
    return true;
  });
  await page.goto(app + "/lobby/000000");
  const home = page.getByRole("link", { name: "Return Home" });
  await home.click();
  await nameField(page).fill("Suri");
  const join = button(page, "Join Game");
  await join.click();
  await codeField(page).fill("000000");
  await join.click();
  const deny = await first.promise;
  await page.goBack();
  await expect(home).toBeVisible();
  await page.goForward();
  await nameField(page).fill("Corrected");
  await join.click();
  const release = await second.promise;
  deny();
  release();
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("No lobby matches that code."),
  ).toBeVisible();
  await expect(page.getByText("Failed to join game")).toHaveCount(0);
  await expect(nameField(page)).toHaveValue("Corrected");
  expect(joins).toBe(2);
  expect(errors).toStrictEqual([]);
});

test("a guest can recover the seat committed while reads were blocked", async ({
  browser,
  context,
}) => {
  const errors: string[] = [];
  const { page: host } = await seat(context, "Paz", errors);
  const code = await createRoom(host);
  await expect(button(host, "Game Settings")).toBeVisible();
  await using guest = await browser.newContext({ serviceWorkers: "block" });
  const pending = Promise.withResolvers<() => void>();
  let joins = 0;
  const { page } = await seat(guest, "Cielo", errors, undefined, (path, _deny, forward) => {
    if (path !== "lobbies:join") return false;
    joins += 1;
    if (joins > 1) return false;
    pending.resolve(forward);
    return true;
  });
  const join = button(page, "Join Game");
  await join.click();
  await codeField(page).fill(code);
  await join.click();
  const release = await pending.promise;
  await interrupt(page, "blocked");
  release();
  await expect(host.getByText("Cielo", { exact: true })).toBeVisible();
  expect(await recover(page, "blocked")).toBeNull();
  await expect(nameField(page)).toBeEnabled();
  await expect(page.getByText("Joined game!", { exact: true })).toHaveCount(0);
  await nameField(page).fill("Edited");
  await join.click();
  await button(page, "Open existing seat").click();
  await expect(page.getByText(/Waiting for host/)).toBeVisible();
  await expect(page.getByRole("paragraph").filter({ hasText: /Cielo\s*\(You\)/ })).toBeVisible();
  await expect(host.getByText("2 players ready")).toBeVisible();
  expect(joins).toBe(2);
  expect(await saved(page)).toBeNull();
  expect(errors).toStrictEqual([]);
});

for (const existing of [false, true]) {
  test(`repeated Enter during navigation to a ${existing ? "recovered" : "new"} seat`, async ({
    browser,
    context,
  }) => {
    const errors: string[] = [];
    const { page: host } = await seat(context, "Sun", errors);
    await button(host, "Create Game").click();
    await expect(button(host, "Game Settings")).toBeVisible();
    const code = await host.locator("header code").innerText();
    await using guest = await browser.newContext({ serviceWorkers: "block" });
    let joins = 0;
    const { page } = await seat(guest, "Rain", errors, undefined, (path) => {
      if (path === "lobbies:join") joins += 1;
      return false;
    });
    if (existing) {
      await button(page, "Join Game").click();
      await codeField(page).fill(code);
      await button(page, "Join Game").click();
      await expect(page.getByText(/Waiting for host/)).toBeVisible();
      await page.goto(new URL("/", page.url()).href);
      await expect(nameField(page)).toHaveValue("Rain");
    }
    const hold = Promise.withResolvers<void>();
    const requested = Promise.withResolvers<void>();
    await page.route("**/lobby/" + code + "*", async (route) => {
      requested.resolve();
      await hold.promise;
      await route.fallback();
    });
    await button(page, "Join Game").click();
    await codeField(page).fill(code);
    const join = button(page, "Join Game");
    if (existing) await join.click();
    const action = existing ? button(page, "Open existing seat") : join;
    await action.focus();
    await page.keyboard.press("Enter");
    try {
      await requested.promise;
      if (!existing)
        await expect(
          page
            .getByRole("region", { name: "Notifications" })
            .getByText("Joined game!", { exact: true }),
        ).toBeVisible();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await expect(nameField(page)).toBeDisabled();
      if (existing) await expect(action).toBeDisabled();
    } finally {
      hold.resolve();
    }
    await expect(page.getByText(/Waiting for host/)).toBeVisible();
    await page.goBack();
    await expect(join).toBeEnabled();
    await expect(codeField(page)).toHaveValue(code);
    expect(joins).toBe(existing ? 2 : 1);
    expect(errors).toStrictEqual([]);
  });
}
