import { validate } from "convex-helpers/validators";
import { type Infer, v } from "convex/values";
import { decide } from "../../engine/bridge/wasm";
import { ProviderError, providerRequest } from "./provider_http";
import { providers } from "./providers";
import { parseSpotifyPlaylistId, type RawSpotifyPlaylistItem } from "./spotify";

export interface SpotifyAuthCredentials {
  clientId?: string;
  clientSecret?: string;
  token?: string;
}

export interface PageOptions {
  fetchFn?: typeof fetch;
  maxTracks?: number;
  requireComplete?: boolean;
}

export interface FetchSpotifyPlaylistOptions extends PageOptions {
  credentials?: SpotifyAuthCredentials;
}

export interface SpotifyPlaylistFetchResult {
  items: RawSpotifyPlaylistItem[];
  playlistId: string;
  playlistName?: string;
  source: "api" | "embed";
}

const text = v.optional(v.string());
const flag = v.optional(v.boolean());
const track = v.object({
  album: v.optional(v.object({ name: text, release_date: text })),
  artists: v.optional(v.array(v.object({ name: v.string() }))),
  duration_ms: v.optional(v.number()),
  id: text,
  is_local: flag,
  is_playable: flag,
  name: text,
  type: text,
});
const page = v.object({
  state: v.object({
    id: v.string(),
    limit: v.number(),
    embed: v.boolean(),
    strict: v.boolean(),
    offset: v.number(),
    total: v.union(v.null(), v.number()),
    name: v.union(v.null(), v.string()),
  }),
  items: v.array(v.object({ is_local: flag, track: v.union(v.null(), track) })),
  url: v.union(v.null(), v.string()),
});

export async function getSpotifyClientCredentialsToken(
  clientId: string,
  clientSecret: string,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  let credentials: string;
  try {
    credentials = btoa(`${clientId.trim()}:${clientSecret.trim()}`);
  } catch {
    throw new ProviderError("token");
  }
  const data = await providerRequest(fetchFn, "token", "https://accounts.spotify.com/api/token", {
    body: "grant_type=client_credentials",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    method: "POST",
  });
  if (
    typeof data === "object" &&
    data &&
    "access_token" in data &&
    typeof data.access_token === "string" &&
    data.access_token.trim()
  )
    return data.access_token;
  throw new ProviderError("token");
}

function readPage(task: unknown) {
  const result = decide(task);
  if (!validate(page, result)) throw new ProviderError("api");
  return result;
}

function nextPage({ state, url }: Infer<typeof page>) {
  if (url === null) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ProviderError("api");
  }
  const instruction = decide({
    advance: {
      state,
      url: {
        origin: parsed.origin,
        path: parsed.pathname,
        offsets: parsed.searchParams.getAll("offset"),
        userinfo: Boolean(parsed.username || parsed.password),
        fragment: Boolean(parsed.hash),
      },
    },
  });
  if (instruction === "stop") return null;
  if (instruction !== "continue") throw new ProviderError("api");
  return parsed.href;
}

async function fetchPages(
  playlistId: string,
  source: "api" | "embed",
  headers: HeadersInit,
  { fetchFn = fetch, maxTracks, requireComplete = false }: PageOptions,
): Promise<SpotifyPlaylistFetchResult> {
  let { state, url } = readPage({
    begin: { id: playlistId, embed: source === "embed", cap: maxTracks, strict: requireComplete },
  });
  const items: RawSpotifyPlaylistItem[] = [];
  while (url !== null) {
    const raw = await providerRequest(fetchFn, source, url, { headers }, playlistId);
    const reply = readPage({ page: { state, raw } });
    url = nextPage(reply);
    state = reply.state;
    items.push(...reply.items);
  }
  return { items, playlistId, playlistName: state.name ?? undefined, source };
}

export async function fetchPlaylistFromWebApi(
  playlistId: string,
  token: string,
  options: PageOptions = {},
): Promise<SpotifyPlaylistFetchResult> {
  return await fetchPages(playlistId, "api", { Authorization: `Bearer ${token.trim()}` }, options);
}

export async function fetchPlaylistFromEmbed(
  playlistId: string,
  options: PageOptions = {},
): Promise<SpotifyPlaylistFetchResult> {
  return await fetchPages(
    playlistId,
    "embed",
    { "User-Agent": "Mozilla/5.0 (compatible; ChronoTunes/1.0)" },
    options,
  );
}

export async function fetchSpotifyPlaylist(
  input: string,
  options: FetchSpotifyPlaylistOptions = {},
): Promise<SpotifyPlaylistFetchResult> {
  let playlistId: string;
  try {
    playlistId = parseSpotifyPlaylistId(input);
  } catch {
    throw new ProviderError("api");
  }
  const { token = "", clientId = "", clientSecret = "" } = options.credentials ?? {};
  const { playlist } = providers({
    token: Boolean(token.trim()),
    client: Boolean(clientId.trim()),
    secret: Boolean(clientSecret.trim()),
  });
  if (playlist === "embed") return await fetchPlaylistFromEmbed(playlistId, options);
  const bearer =
    playlist === "token"
      ? token.trim()
      : await getSpotifyClientCredentialsToken(clientId, clientSecret, options.fetchFn);
  return await fetchPlaylistFromWebApi(playlistId, bearer, options);
}
