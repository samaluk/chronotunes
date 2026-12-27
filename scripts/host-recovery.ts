import { chromium, expect, type Browser, type Page } from "@playwright/test";

// The separate, disposable Convex instance has four fictional tracks, all with
// youtubeVideoId "unavailable". Never let a fixture connect to another backend.
const app = "http://127.0.0.1:37856";
const backend = "ws://127.0.0.1:37853";
export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

export async function seat(browser: Browser, name: string, errors: string[]) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await context.addCookies([{ name: "locale", value: "en", url: app }]);
  page.on("pageerror", (error) => errors.push(error.message));
  await context.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin === app) await route.continue();
    else await route.abort();
  });
  await context.routeWebSocket("**/*", (socket) => {
    if (new URL(socket.url()).origin === backend) socket.connectToServer();
    else {
      errors.push("Unexpected socket");
      void socket.close();
    }
  });
  await page.goto(app);
  await expect(button(page, "Create Game")).toBeEnabled();
  await page.getByLabel("Display Name").fill(name);
  return page;
}

export async function join(page: Page, code: string) {
  await button(page, "Join Game").click();
  await page.getByRole("textbox", { name: "Lobby Code" }).pressSequentially(code.toLowerCase());
  await button(page, "Join Game").click();
  await page.waitForURL(`**/lobby/${code}`);
}

// Run against the real component clock. Only the wait for the new host is
// longer than a normal action, covering presence expiry and the grace period.
async function verifyRecovery() {
  const browser = await chromium.launch();
  const errors: string[] = [];
  try {
    const host = await seat(browser, "Sol", errors);
    const guest = await seat(browser, "Kai", errors);
    await button(host, "Create Game").click();
    await host.waitForURL("**/lobby/*");
    const code = new URL(host.url()).pathname.split("/").at(-1);
    if (!code) throw new Error("No lobby code");
    await join(guest, code);
    await expect(button(host, "Start Game")).toBeEnabled();
    await expect(guest.getByText("Waiting for host to start the game...")).toBeVisible();
    const original = host.context();
    const url = host.url();
    await host.close();
    await expect(button(guest, "Start Game")).toBeEnabled({ timeout: 105000 });
    const rejoined = await original.newPage();
    rejoined.on("pageerror", (error) => errors.push(error.message));
    await rejoined.goto(url);
    await expect(rejoined.getByText("Waiting for host to start the game...")).toBeVisible();
    await expect(button(rejoined, "Start Game")).toHaveCount(0);
    await button(guest, "Start Game").click();
    await expect(rejoined.getByText("Video unavailable")).toBeVisible();
    await expect(guest.getByText("Video unavailable")).toBeVisible();
    expect(errors).toStrictEqual([]);
  } finally {
    await browser.close();
  }
}
if (import.meta.main) await verifyRecovery();
