import { expect, test } from "@playwright/test";
import { installConvexFixture } from "./convex.fixture";

for (const [locale, language, choice, target, toggle, failure, success] of [
  [
    "en",
    "Select Language",
    "Español",
    "es",
    "Toggle theme",
    "Could not change the language. Please try again.",
    "Idioma actualizado.",
  ],
  [
    "es",
    "Seleccionar idioma",
    "English",
    "en",
    "Cambiar tema",
    "No se pudo cambiar el idioma. Inténtalo de nuevo.",
    "Language updated.",
  ],
] as const) {
  for (const [width, system, next] of [
    [320, "dark", "light"],
    [1280, "light", "dark"],
  ] as const) {
    test.describe(`${locale} at ${width}px`, () => {
      test.beforeEach(async ({ page, context, baseURL }) => {
        await installConvexFixture(page);
        await context.addCookies([{ name: "locale", value: locale, url: baseURL }]);
        await page.setViewportSize({ width, height: 740 });
        await page.emulateMedia({ colorScheme: system });
        await page.goto("/");
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.locator("#displayName").filter({ visible: true })).toBeEnabled();
      });

      test("toggles the effective theme and respects the saved choice", async ({ page }) => {
        const html = page.locator("html");
        const button = page.getByRole("button", { name: toggle });
        await expect(html).toContainClass(system);
        await expect(button).toBeInViewport({ ratio: 1 });
        await button.click();
        await expect(html).toContainClass(next);
        await page.reload();
        await expect(html).toContainClass(next);
        await button.press("Enter");
        await expect(html).toContainClass(system);
      });

      test("exposes and dismisses the language options from the keyboard", async ({ page }) => {
        const trigger = page.getByRole("button", { name: language });
        const option = page.getByRole("button", { name: choice, exact: true });
        await trigger.press("Enter");
        await expect(trigger).toHaveAttribute("aria-expanded", "true");
        await expect(option).toHaveAttribute("aria-pressed", "false");
        await expect(option).toBeInViewport({ ratio: 1 });
        await page.keyboard.press("Tab");
        await expect(page.getByRole("button", { name: "English", exact: true })).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(option).toHaveCount(0);
        await expect(trigger).toHaveAttribute("aria-expanded", "false");
        await expect(trigger).toBeFocused();
      });

      test("queues a single language change while offline and recovers", async ({
        page,
        context,
      }) => {
        const status = page
          .getByRole("status")
          .filter({ hasText: locale === "en" ? "Offline." : "Sin conexión." });
        const trigger = page.getByRole("button", { name: language });
        await context.setOffline(true);
        await expect(status).toBeVisible();
        await trigger.click();
        await page.getByRole("button", { name: choice, exact: true }).click();
        await expect(trigger).toBeDisabled();
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await context.setOffline(false);
        await expect(page.locator("html")).toHaveAttribute("lang", target);
        await expect(
          page.getByRole("status").filter({ hasText: /Offline\.|Sin conexión\./ }),
        ).toHaveCount(0);
      });

      test("sends one action, explains failure and keeps the draft on retry", async ({ page }) => {
        const trigger = page.getByRole("button", { name: language });
        const option = page.getByRole("button", { name: choice, exact: true });
        const draft = page.locator("#displayName").filter({ visible: true });
        await draft.fill("Luna");
        let requests = 0;
        let unavailable = true;
        await page.route("**/*", async (route) => {
          if (route.request().headers()["next-action"]) {
            requests++;
            if (unavailable) {
              await route.fulfill({ status: 503, contentType: "text/plain", body: "Unavailable" });
              return;
            }
          }
          await route.continue();
        });
        await trigger.click();
        await option.evaluate((node: HTMLButtonElement) => {
          node.click();
          node.click();
        });
        await expect(trigger).toBeEnabled();
        await expect(page.getByRole("alert").filter({ hasText: failure })).toBeInViewport({
          ratio: 1,
        });
        await expect(trigger).toBeFocused();
        expect(requests).toBe(1);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(draft).toHaveValue("Luna");
        unavailable = false;
        await trigger.press("Enter");
        await option.press("Enter");
        await expect(page.locator("html")).toHaveAttribute("lang", target);
        await expect(page.getByRole("status").filter({ hasText: success })).toBeAttached();
        await expect(draft).toHaveValue("Luna");
        expect(requests).toBe(2);
      });
    });
  }
}

for (const [locale, retry, home] of [
  ["en", "Try Again", "Return Home"],
  ["es", "Intentar de nuevo", "Volver al inicio"],
] as const) {
  test(`recovers in ${locale} when WebAssembly is initially unavailable`, async ({
    page,
    context,
    baseURL,
  }) => {
    await installConvexFixture(page);
    await context.addCookies([{ name: "locale", value: locale, url: baseURL }]);
    await page.addInitScript(() => {
      if (sessionStorage.getItem("restored")) return;
      const original = WebAssembly.Module;
      Object.defineProperty(WebAssembly, "Module", { value: undefined, configurable: true });
      window.addEventListener("restore-wasm", () => {
        sessionStorage.setItem("restored", "true");
        Object.defineProperty(WebAssembly, "Module", { value: original });
      });
    });
    await page.goto("/missing-page");
    await expect(page.getByRole("button", { name: retry })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("restore-wasm")));
    await page.getByRole("button", { name: retry }).click();
    await expect(page.getByText("404", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: home }).click();
    await expect(page.locator("#displayName").filter({ visible: true })).toBeEnabled();
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
  });
}
