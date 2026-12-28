import { decide } from "../../engine/bridge/wasm";

export type Provider = "api" | "embed" | "token" | "youtube";

export class ProviderError extends Error {
  readonly failure;

  constructor(provider: Provider, playlist = "", status = 0, quota = false) {
    const input = { provider, playlist, status, quota };
    const text = decide({ providerError: { input } });
    super(typeof text === "string" ? text : "Provider request failed");
    this.failure = input;
  }
}

const embedScript = /id="__NEXT_DATA__"[^>]*>([\s\S]+?)<\/script>/;

export async function providerRequest(
  fetchFn: typeof fetch,
  provider: Provider,
  url: string,
  init: RequestInit,
  playlist = "",
): Promise<unknown> {
  try {
    const response = await fetchFn(url, { ...init, redirect: "error" });
    if (!response.ok) {
      const quota = provider === "youtube" && (await response.text()).includes("quotaExceeded");
      throw new ProviderError(provider, playlist, response.status, quota);
    }
    if (provider === "embed") {
      const script = embedScript.exec(await response.text())?.[1];
      if (!script) throw new ProviderError(provider, playlist);
      return JSON.parse(script);
    }
    return await response.json();
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError(provider, playlist);
  }
}
