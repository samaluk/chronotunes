import { decide } from "./wasm";

export function lobbyCode(raw: string): string {
  const code = decide({ lobbyCode: { raw } });
  if (typeof code !== "string") throw new Error("Invalid room code response");
  return code;
}
