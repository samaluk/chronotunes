import { expect, test } from "vite-plus/test";
import { decide } from "../engine/bridge/wasm";
import { storedNumbers } from "../engine/bridge/slots";

const card = { trackId: "sky", year: 1980, earnedAtRoundNumber: 0, earnedBy: "initial" };
const timeline = [card];
const slots = [0, 1, -1, 0.5, 2, 2 ** 53, 1e25];
test("bet selection uses the stored balance and slot even in legacy games", () => {
  for (const coins of [
    0,
    0.99,
    1,
    1.2,
    3.14,
    Number.MAX_SAFE_INTEGER,
    2 ** 53,
    1e25,
    -2,
    NaN,
    Infinity,
  ]) {
    const me = { _id: "river", displayName: "River", isHost: false, coins };
    for (const proposedIndex of slots) {
      const saved = storedNumbers({ coins: [coins], slots: [proposedIndex] });
      const input = {
        round: "one",
        timeline,
        known: [],
        turn: "sky",
        me,
        players: [me],
        loaded: true,
        busy: "",
        notice: false,
        placement: 1,
        bets: [
          {
            playerId: me._id,
            playerDisplayName: me.displayName,
            proposedIndex,
            lockedIn: false,
            declinedToBet: false,
          },
        ],
      };
      expect(decide({ betting: { input } })).toMatchObject({
        server: saved.slots[0],
        selected: saved.coins[0] >= 1 && proposedIndex === 0 ? 0 : null,
      });
    }
  }
});

test("invalid placements are neither missing nor eligible for confirmation", () => {
  for (const preview of slots) {
    const input = {
      preview,
      timeline,
      known: [],
      name: "River",
      spectator: false,
      loaded: true,
      submitting: false,
    };
    expect(decide({ placing: { input } })).toMatchObject({
      initialize: null,
      selected: preview === 0 || preview === 1 ? preview : null,
    });
  }
});

test("a promoted host only inherits the turn if the former host was placing", () => {
  for (const count of [4, 5, 6]) {
    const ids = Array.from({ length: count }, (_, i) => String(i));
    const order = [ids[1], ids[0], ...ids.slice(2).reverse()];
    const run = (turn: string, guestOnline: boolean, seed: number) => {
      const seats = ids.map((id, i) => ({
        id,
        host: i === 0,
        online: i >= 2 || (i === 1 && guestOnline),
      }));
      const input = {
        turn,
        order,
        seats,
        seed,
        room: "a",
        host: "0",
        phase: "placing",
        now: 50000,
        deadline: 40000,
        status: "in_game",
        transfer: true,
        candidates: seats.map(({ id, online }) => ({
          id,
          entries: [{ roomId: "a", online, lastDisconnected: online ? 0 : 1000 }],
        })),
      };
      return decide({ presence: { input } });
    };
    const successors = new Set();
    for (let seed = 1; seed <= 18; seed++) {
      const guest = run("1", false, seed);
      if (!guest || typeof guest !== "object" || !("successor" in guest))
        throw new Error("Missing promotion");
      successors.add(guest.successor);
      expect(guest).toMatchObject({ turn: order[2] });
      expect(run("0", false, seed)).toMatchObject({ turn: guest.successor });
      expect(run("1", true, seed)).toMatchObject({ turn: null });
    }
    expect(successors.size).toBeGreaterThan(1);
  }
});
