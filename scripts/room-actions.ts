import { expect, test, type Page } from "@playwright/test";
import en from "../messages/en.json" with { type: "json" };
import es from "../messages/es.json" with { type: "json" };
import { button, join, makeGuestHost, profile, roomSnapshot, seat } from "./room-browser";

async function compose(page: Page, ...parts: string[]) {
  const session = await page.context().newCDPSession(page);
  for (const text of parts)
    await session.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  await session.send("Input.insertText", { text: parts[parts.length - 1] });
  await session.detach();
}

test("validates a single committed composition and replaces only the selected slots", async ({
  context,
}) => {
  const errors: string[] = [];
  const { page } = await seat(context, "雲🌙", errors);
  await button(page, "Join Game").click();
  const code = page.getByRole("textbox", { name: "Lobby Code" });
  await code.focus();
  const invalid = page.getByText(/Invalid lobby code/);
  await compose(page, "Ａ", "ＡＢＣ２３４");
  await expect(invalid).toHaveCount(1);
  await expect(code).toHaveValue("");
  await compose(page, "१२३४५६");
  await expect(code).toHaveValue("");
  await compose(page, "abc2345");
  await expect(code).toHaveValue("");
  await code.pressSequentially("ab23");
  await code.evaluate((input: HTMLInputElement) => input.setSelectionRange(1, 3));
  await compose(page, "ｂ", "b", "bC23");
  await expect(code).toHaveValue("abC233");
  await expect(page.getByLabel("Display Name")).toHaveValue("雲🌙");
  await page.goto(new URL("/lobby/ＡBC234", page.url()).href);
  await page.getByRole("link", { name: "Return Home" }).click();
  await expect(page.getByLabel("Display Name")).toBeVisible();
  expect(errors).toStrictEqual([]);
});

async function create(page: Page) {
  await button(page, "Create Game").click();
  await page.waitForURL("**/lobby/*");
  await expect(button(page, "Game Settings")).toBeVisible();
  return page.locator("header code").innerText();
}

test("keeps the code and keyboard actions in the viewport in both languages", async ({
  context,
}) => {
  const errors: string[] = [];
  const { page } = await seat(context, "Luz", errors);
  await create(page);
  await button(page, "Game Settings").click();
  for (const [copy, language, leave] of [
    ["Copy Code", "Select Language", "Leave"],
    ["Copiar código", "Seleccionar idioma", "Salir"],
  ]) {
    for (const width of [360, 320]) {
      await page.setViewportSize({ width, height: 740 });
      await button(page, copy).focus();
      for (const label of [copy, language, leave]) {
        const control = button(page, label);
        await expect(control).toBeFocused();
        await expect(control).toBeInViewport({ ratio: 1 });
        await page.keyboard.press("Tab");
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    if (language === "Select Language") {
      await button(page, language).click();
      await button(page, "Español").click();
    }
  }
  expect(errors).toStrictEqual([]);
});

test("reports only the latest clipboard write and offers manual copying on failure", async ({
  context,
}) => {
  const errors: string[] = [];
  const { page } = await seat(context, "Sol", errors);
  const code = await create(page);
  const copy = button(page, "Copy Code");
  const copied = page.getByText("Copied!", { exact: true });
  const writes = await page.evaluateHandle(() => {
    const attempts: PromiseWithResolvers<void>[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () => {
          const attempt = Promise.withResolvers<void>();
          attempts.push(attempt);
          return attempt.promise;
        },
      },
    });
    return attempts;
  });
  await copy.press("Enter");
  expect(await copied.count()).toBe(0);
  await copy.click();
  await writes.evaluate((attempts) => attempts[0].resolve());
  expect(await copied.count()).toBe(0);
  await writes.evaluate((attempts) => attempts[1].reject(new Error("Denied")));
  const manual = page.getByRole("textbox", { name: "Lobby Code" });
  await expect(manual).toHaveValue(code);
  await manual.focus();
  expect(
    await manual.evaluate((input: HTMLInputElement) =>
      input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0),
    ),
  ).toBe(code);
  await copy.click();
  await writes.evaluate((attempts) => attempts[2].resolve());
  await expect(copied).toHaveCount(1);
  await expect(manual).toHaveCount(0);
  await copy.click();
  await button(page, "Leave").click();
  await expect(page.getByLabel("Display Name")).toBeVisible();
  await writes.evaluate((attempts) => attempts[3].reject(new Error("Late")));
  await expect(page.getByText(/copy manually/i)).toHaveCount(0);
  expect(errors).toStrictEqual([]);
});

test("blocks duplicate leave and start requests and keeps later settings editable", async ({
  context,
  browser,
}) => {
  const errors: string[] = [];
  const requests = new Map<string, Array<() => void>>();
  for (const path of ["games:start", "lobbies:leave", "lobbies:updateSettings"])
    requests.set(path, []);
  const { page } = await seat(context, "Vega", errors, undefined, (path, reject) =>
    Boolean(requests.get(path)?.push(reject)),
  );
  const code = await create(page);
  await using second = await browser.newContext({ serviceWorkers: "block" });
  const { page: guest } = await seat(second, "Rae", errors);
  await join(guest, code);
  await expect(button(page, "Start Game")).toBeEnabled();
  for (const [label, path, failure] of [
    ["Start Game", "games:start", "Failed to start game"],
    ["Leave", "lobbies:leave", "Failed to leave lobby"],
  ]) {
    const action = button(page, label);
    await action.evaluate((node: HTMLButtonElement) => {
      node.click();
      node.click();
    });
    await expect(action).toBeDisabled();
    const pending = requests.get(path);
    expect(pending).toHaveLength(1);
    pending?.[0]();
    await expect(page.getByText(failure)).toBeVisible();
    await expect(action).toBeEnabled();
  }
  await button(page, "Game Settings").click();
  const slider = page.getByRole("slider").first();
  await slider.press("ArrowRight");
  await slider.press("ArrowRight");
  await expect(slider).toHaveValue("12");
  const updates = requests.get("lobbies:updateSettings");
  expect(updates).toHaveLength(2);
  updates?.[0]();
  await expect(slider).toHaveValue("12");
  updates?.[1]();
  await expect(page.getByText("Failed to save settings")).toHaveCount(1);
  await expect(slider).toHaveValue("10");
  expect(errors).toStrictEqual([]);
});

test("offers localized manual copy when clipboard access is unavailable or throws", async ({
  context,
}) => {
  const errors: string[] = [];
  const { page } = await seat(context, "Mar", errors);
  const code = await create(page);
  await button(page, "Select Language").click();
  await button(page, "Español").click();
  const copy = button(page, "Copiar código");
  for (const missing of [true, false]) {
    await page.evaluate(
      (disabled) =>
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: disabled
            ? undefined
            : {
                writeText() {
                  throw new Error("Blocked");
                },
              },
        }),
      missing,
    );
    await copy.press("Enter");
    await expect(page.getByRole("textbox", { name: "Código de sala" })).toHaveValue(code);
    await expect(page.getByText(/manualmente/)).toBeVisible();
    expect(await page.getByText("¡Copiado!").count()).toBe(0);
    await page.reload();
  }
  expect(errors).toStrictEqual([]);
});

test("drops a held host edit when another player takes over", async ({ context, browser }) => {
  const errors: string[] = [];
  const pending = Promise.withResolvers<() => void>();
  const { page } = await seat(context, "Tali", errors, undefined, (path, reject) => {
    if (path !== "lobbies:updateSettings") return false;
    pending.resolve(reject);
    return true;
  });
  const code = await create(page);
  await using second = await browser.newContext({ serviceWorkers: "block" });
  const { page: guest } = await seat(second, "Vale", errors);
  await join(guest, code);
  await expect(button(page, "Start Game")).toBeEnabled();
  await button(page, "Game Settings").click();
  await page.getByRole("slider").first().press("ArrowRight");
  const deny = await pending.promise;
  await makeGuestHost(page, code);
  await expect(button(guest, "Start Game")).toBeEnabled();
  await expect(button(page, "Start Game")).toHaveCount(0);
  deny();
  await button(guest, "Game Settings").click();
  await guest.getByRole("slider").first().press("ArrowRight");
  await expect(page.getByText("11 cards")).toBeVisible();
  expect(await page.getByText("Failed to save settings").count()).toBe(0);
  await makeGuestHost(guest, code);
  await button(page, "Game Settings").click();
  await expect(page.getByRole("slider").first()).toHaveValue("11");
  expect(errors).toStrictEqual([]);
});

test("keeps the session, seat and saved settings across both language changes", async ({
  context,
}) => {
  const errors: string[] = [];
  const { page } = await seat(context, "Río", errors);
  const code = await create(page);
  await button(page, "Game Settings").click();
  const slider = page.getByRole("slider").first();
  await slider.press("ArrowRight");
  await expect
    .poll(async () => (await roomSnapshot(page, code)).settings.targetTimelineSize)
    .toBe(11);
  const before = await roomSnapshot(page, code);
  const storage = () => page.evaluate(() => localStorage.getItem("chronotunes-session-id"));
  const session = await storage();
  expect(Boolean(session)).toBe(true);
  for (const [label, choice, locale] of [
    ["Select Language", "Español", "es"],
    ["Seleccionar idioma", "English", "en"],
  ]) {
    await button(page, label).press("Enter");
    await button(page, choice).press("Enter");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator("header code")).toHaveText(code);
    await expect(slider).toHaveValue("11");
    expect((await storage()) === session).toBe(true);
    expect(await roomSnapshot(page, code)).toStrictEqual(before);
  }
  expect(errors).toStrictEqual([]);
});

for (const [locale, copy] of [
  ["es", es],
  ["en", en],
] as const) {
  test(`a fresh profile can create and leave after Wasm startup retry in ${locale}`, async ({
    context,
  }) => {
    const errors: string[] = [];
    const { page, app } = await profile(context, errors);
    await context.addCookies([{ name: "locale", value: locale, url: app }]);
    await page.addInitScript(() => {
      if (sessionStorage.getItem("restored")) return;
      const original = WebAssembly.Module;
      WebAssembly.Module = new Proxy(original, {
        construct() {
          throw new Error("Wasm temporarily unavailable");
        },
      });
      window.addEventListener("restore-wasm", () => {
        sessionStorage.setItem("restored", "true");
        WebAssembly.Module = original;
      });
    });
    await page.goto(app);
    const retry = button(page, copy.common.tryAgain);
    await expect(retry).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("restore-wasm")));
    await retry.click();
    const createGame = button(page, copy.landing.createGame);
    await expect(createGame).toBeEnabled();
    expect(await page.evaluate(() => Boolean(localStorage.getItem("chronotunes-session-id")))).toBe(
      true,
    );
    await page.getByLabel(copy.landing.displayNameLabel).fill("Cloud");
    await createGame.click();
    await page.waitForURL("**/lobby/*");
    await button(page, copy.lobby.leave).click();
    await page.waitForURL(app + "/");
    await expect(createGame).toBeEnabled();
    expect(errors).toStrictEqual([]);
  });
}
