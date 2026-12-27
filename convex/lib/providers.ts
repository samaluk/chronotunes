import { validate } from "convex-helpers/validators";
import { v } from "convex/values";
import { decide } from "../../engine/bridge/wasm";

const plan = v.object({
  playlist: v.union(v.literal("token"), v.literal("client"), v.literal("embed")),
  playback: v.union(v.literal("youtube"), v.literal("unavailable")),
});

export function providers(available: {
  token?: boolean;
  client?: boolean;
  secret?: boolean;
  video?: boolean;
}) {
  const result = decide({
    providers: { token: false, client: false, secret: false, video: false, ...available },
  });
  if (!validate(plan, result)) throw new Error("Invalid provider plan");
  return result;
}
