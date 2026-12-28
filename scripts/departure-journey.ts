import { expect, test } from "@playwright/test";
import { button, seat, join, makeGuestHost } from "./room-browser";

for (const asHost of [true, false]) {
  for (const phase of ["preview", "placed", "locked"]) {
    test(`last survivor of a ${asHost ? "host" : "guest"} exit during ${phase}`, async ({
      browser,
      context,
    }) => {
      const errors: string[] = [];
      await using other = await browser.newContext({ serviceWorkers: "block" });
      const host = await seat(context, "Sun", errors);
      const guest = await seat(other, "Rain", errors);
      await button(host.page, "Create Game").click();
      const code = await host.page.locator("header code").innerText();
      await join(guest.page, code);
      await Promise.all([host.present, guest.present]);
      await button(host.page, "Start Game").click();
      const pages = [host.page, guest.page];
      const turn = await Promise.any(
        pages.map(async (p) => {
          await button(p, "Confirm Placement").waitFor();
          return p;
        }),
      );
      const survivor = turn === host.page ? guest.page : host.page;
      await expect(button(turn, "Confirm Placement")).toBeEnabled();
      await turn.keyboard.press("ArrowDown");
      if ((turn === host.page) !== asHost) await makeGuestHost(host.page, code);
      if (phase !== "preview") await button(turn, "Confirm Placement").click();
      if (phase === "locked") {
        await button(survivor, "Open slot").click();
        await button(survivor, "Confirm Bet").click();
        await expect(survivor.getByText("Your bet is locked in!")).toBeVisible();
      }
      await button(turn, "Leave").click();
      await expect(turn.getByLabel("Display Name")).toBeVisible();
      await survivor.reload();
      await expect(survivor.getByText("Video unavailable")).toBeVisible();
      if (phase === "preview") await button(survivor, "Confirm Placement").click();
      else {
        await expect(survivor.getByText(/original timeline/)).toBeVisible();
        if (phase === "placed") {
          await button(survivor, "Open slot").click();
          await button(survivor, "Confirm Bet").click();
        }
        await expect(survivor.getByText("Your bet is locked in!")).toBeVisible();
      }
      await button(survivor, "Resolve Round").click();
      await expect(survivor.getByRole("dialog")).toContainText("Cloud Count");
      await button(survivor, "Start Next Round").click();
      await button(survivor, "Confirm Placement").click();
      await button(survivor, "Resolve Round").click();
      await button(survivor, "Start Next Round").click();
      await expect(survivor.getByText("Game Over!")).toBeVisible();
      await button(survivor, "Play Again").click();
      await expect(button(survivor, "Start Game")).toBeDisabled();
      await button(survivor, "Leave").click();
      await expect(survivor.getByLabel("Display Name")).toBeVisible();
      expect(errors).toStrictEqual([]);
    });
  }
}

test("a failed Leave can be retried while a paid bettor and a second guest finish the last song", async ({
  browser,
  context,
}) => {
  const errors: string[] = [];
  await using second = await browser.newContext({ serviceWorkers: "block" });
  await using third = await browser.newContext({ serviceWorkers: "block" });
  const request = Promise.withResolvers<() => void>();
  let leaves = 0;
  const seats = await Promise.all(
    [context, second, third].map((ctx, i) =>
      seat(ctx, ["Sky", "Earth", "Water"][i], errors, undefined, (path, deny) => {
        if (path !== "lobbies:leave") return false;
        leaves += 1;
        if (leaves !== 1) return false;
        request.resolve(deny);
        return true;
      }),
    ),
  );
  const pages = seats.map((s) => s.page);
  const [host] = pages;
  await button(host, "Create Game").click();
  const code = await host.locator("header code").innerText();
  await Promise.all(pages.slice(1).map((p) => join(p, code)));
  await Promise.all(seats.map((s) => s.present));
  await expect(host.getByText("3 players ready")).toBeVisible();
  await button(host, "Start Game").click();
  const turn = await Promise.any(
    pages.map(async (p) => {
      await button(p, "Confirm Placement").waitFor();
      return p;
    }),
  );
  const [bettor, other] = pages.filter((p) => p !== turn);
  await button(turn, "Confirm Placement").click();
  await button(bettor, "Open slot").click();
  await button(bettor, "Confirm Bet").click();
  await expect(bettor.getByText("Your bet is locked in!")).toBeVisible();
  const leave = button(turn, "Leave");
  await leave.click();
  const deny = await request.promise;
  await expect(leave).toBeDisabled();
  deny();
  await expect(
    turn.getByRole("region", { name: "Notifications" }).getByText("Failed to leave lobby"),
  ).toBeVisible();
  await leave.click();
  await expect(turn.getByLabel("Display Name")).toBeVisible();
  await bettor.reload();
  await expect(bettor.getByText("Your bet is locked in!")).toBeVisible();
  await button(other, "Don't bet").click();
  const owner = await Promise.any(
    [bettor, other].map(async (p) => {
      await button(p, "Resolve Round").waitFor();
      return p;
    }),
  );
  await button(owner, "Resolve Round").click();
  await expect(owner.getByRole("dialog")).toContainText("Cloud Count");
  await button(owner, "Start Next Round").click();
  await expect(owner.getByText("Game Over!")).toBeVisible();
  await button(owner, "Play Again").click();
  await expect(button(owner, "Start Game")).toBeEnabled();
  expect(leaves).toBe(2);
  expect(errors).toStrictEqual([]);
});
