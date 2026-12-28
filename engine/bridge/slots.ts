import { validate } from "convex-helpers/validators";
import { v } from "convex/values";
import { decide } from "./wasm";

const numbers = v.object({
  target: v.number(),
  starting: v.number(),
  slots: v.array(v.number()),
  coins: v.array(v.number()),
});

export function storedNumbers(input: {
  target?: number;
  starting?: number;
  coins: number[];
  slots: number[];
}) {
  const result = decide({ stored: { input } });
  if (
    !validate(numbers, result) ||
    result.coins.length !== input.coins.length ||
    result.slots.length !== input.slots.length
  )
    throw new Error("Invalid stored numbers");
  return result;
}

export const storedSlot = (index: number) => storedNumbers({ slots: [index], coins: [] }).slots[0];
