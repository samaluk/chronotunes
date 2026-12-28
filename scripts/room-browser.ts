import { expect, type BrowserContext, type Page } from "@playwright/test";

// The separate, disposable Convex instance has four fictional tracks, all with
// youtubeVideoId "unavailable". Never let a fixture connect to another backend.
const app = "http://127.0.0.1:37856";
const backend = "ws://127.0.0.1:37853";
export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

export async function seat(
  context: BrowserContext,
  name: string,
  errors: string[],
  onHeartbeat?: () => void,
) {
  const presence = Promise.withResolvers<void>();
  const page = await context.newPage();
  context.setDefaultTimeout(10000);
  await context.addCookies([{ name: "locale", value: "en", url: app }]);
  page.on("pageerror", (error) => errors.push(error.message));
  await context.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin === app) await route.continue();
    else await route.abort();
  });
  await context.routeWebSocket("**/*", (socket) => {
    if (new URL(socket.url()).origin !== backend) {
      errors.push("Unexpected socket");
      void socket.close();
      return;
    }
    const server = socket.connectToServer();
    socket.onMessage((frame) => {
      if (typeof frame === "string" && frame.includes('"presence:sendHeartbeat"')) onHeartbeat?.();
      server.send(frame);
    });
    server.onMessage((frame) => {
      socket.send(frame);
      if (typeof frame === "string" && frame.includes('"sessionToken"')) presence.resolve();
    });
  });
  await page.goto(app);
  await expect(button(page, "Create Game")).toBeEnabled();
  await page.getByLabel("Display Name").fill(name);
  return { page, present: presence.promise };
}

export async function join(page: Page, code: string) {
  await button(page, "Join Game").click();
  await page.getByRole("textbox", { name: "Lobby Code" }).pressSequentially(code.toLowerCase());
  await button(page, "Join Game").click();
  await page.waitForURL(`**/lobby/${code}`);
}
