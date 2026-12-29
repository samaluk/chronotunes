import { ConvexHttpClient } from "convex/browser";
import { validate } from "convex-helpers/validators";
import { vSessionId } from "convex-helpers/server/sessions";
import { api } from "../convex/_generated/api.js";
import { expect, type BrowserContext, type Page } from "@playwright/test";

// The separate, disposable Convex instance has four fictional tracks, all with
// youtubeVideoId "unavailable". Never let a fixture connect to another backend.
const app = "http://127.0.0.1:37856";
const backend = "ws://127.0.0.1:37853";
export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

type Hold = (path: string, reject: () => void, forward: () => void) => boolean;

export async function profile(
  context: BrowserContext,
  errors: string[],
  onHeartbeat?: () => void,
  hold?: Hold,
) {
  const presence = Promise.withResolvers<string>();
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
      if (hold && typeof frame === "string") {
        const message: unknown = JSON.parse(frame);
        if (
          typeof message === "object" &&
          message !== null &&
          "type" in message &&
          message.type === "Mutation" &&
          "udfPath" in message &&
          typeof message.udfPath === "string" &&
          "requestId" in message &&
          typeof message.requestId === "number" &&
          hold(
            message.udfPath,
            () => {
              socket.send(
                JSON.stringify({
                  type: "MutationResponse",
                  requestId: message.requestId,
                  success: false,
                  result: "Denied",
                  logLines: [],
                }),
              );
            },
            () => server.send(frame),
          )
        )
          return;
      }
      server.send(frame);
    });
    server.onMessage((frame) => {
      socket.send(frame);
      if (typeof frame === "string" && frame.includes('"sessionToken"')) {
        const message: unknown = JSON.parse(frame);
        if (
          typeof message === "object" &&
          message &&
          "result" in message &&
          typeof message.result === "object" &&
          message.result &&
          "sessionToken" in message.result &&
          typeof message.result.sessionToken === "string"
        )
          presence.resolve(message.result.sessionToken);
      }
    });
  });
  return { page, present: presence.promise, app };
}

export async function seat(
  context: BrowserContext,
  name: string,
  errors: string[],
  onHeartbeat?: () => void,
  hold?: Hold,
) {
  const { page, present } = await profile(context, errors, onHeartbeat, hold);
  await page.goto(app);
  await expect(button(page, "Create Game")).toBeEnabled();
  await page.getByLabel("Display Name").fill(name);
  return { page, present, name };
}

export async function join(page: Page, code: string) {
  await button(page, "Join Game").click();
  await page.getByRole("textbox", { name: "Lobby Code" }).pressSequentially(code.toLowerCase());
  await button(page, "Join Game").click();
  await page.waitForURL(`**/lobby/${code}`);
}

export async function roomSession(host: Page, code: string) {
  const client = new ConvexHttpClient("http://127.0.0.1:37853");
  const raw = await host.evaluate(() => localStorage.getItem("chronotunes-session-id"));
  const sessionId: unknown = raw && JSON.parse(raw);
  const lobby = await client.query(api.lobbies.get, { code });
  if (!lobby || !validate(vSessionId, sessionId)) throw new Error("Missing host");
  return { client, sessionId, lobby };
}

export async function roomSnapshot(page: Page, code: string) {
  const { client, sessionId, lobby } = await roomSession(page, code);
  const me = await client.query(api.players.getMe, { lobbyId: lobby._id, sessionId });
  if (!me) throw new Error("Missing seat");
  return { room: lobby._id, seat: me._id, host: me.isHost, settings: lobby.settings };
}

// Use the public transfer mutation to select the desired role after a random deal.
export async function makeGuestHost(host: Page, code: string, name?: string) {
  const { client, sessionId, lobby } = await roomSession(host, code);
  const players = await client.query(api.players.list, { lobbyId: lobby._id });
  const guest = players.find((p) => !p.isHost && (!name || p.displayName === name));
  if (!guest) throw new Error("Missing guest");
  await client.mutation(api.lobbies.transferHost, { code, sessionId, newHostPlayerId: guest._id });
}
