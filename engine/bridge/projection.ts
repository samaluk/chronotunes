import { validate } from "convex-helpers/validators";
import { v } from "convex/values";
import { decide } from "./wasm";

const projection = v.object({
  phase: v.union(v.literal("placing"), v.literal("betting"), v.literal("resolved")),
  mine: v.boolean(),
  turn: v.union(v.number(), v.null()),
  selected: v.union(v.number(), v.null()),
  reveal: v.boolean(),
  details: v.boolean(),
  finished: v.boolean(),
});

export function project(input: {
  phase?: "placing" | "betting" | "resolved";
  status?: string;
  turn?: string;
  viewer?: string;
  selected?: string;
  seats?: string[];
  host?: boolean;
}) {
  const result = decide({ project: { input } });
  if (!validate(projection, result)) throw new Error("Invalid viewer projection");
  return result;
}
