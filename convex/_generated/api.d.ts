/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as bets from "../bets.js";
import type * as catalog_admin from "../catalog_admin.js";
import type * as games from "../games.js";
import type * as host_disconnect from "../host_disconnect.js";
import type * as import_tracks from "../import_tracks.js";
import type * as lib_attendance from "../lib/attendance.js";
import type * as lib_demo_catalog from "../lib/demo_catalog.js";
import type * as lib_game_context from "../lib/game_context.js";
import type * as lib_game_moves from "../lib/game_moves.js";
import type * as lib_lobby_settings from "../lib/lobby_settings.js";
import type * as lib_playback_resolver from "../lib/playback_resolver.js";
import type * as lib_provider_http from "../lib/provider_http.js";
import type * as lib_providers from "../lib/providers.js";
import type * as lib_rules_engine from "../lib/rules_engine.js";
import type * as lib_sessions from "../lib/sessions.js";
import type * as lib_spotify from "../lib/spotify.js";
import type * as lib_spotify_fetcher from "../lib/spotify_fetcher.js";
import type * as lib_timeline_entry from "../lib/timeline_entry.js";
import type * as lib_track_selection from "../lib/track_selection.js";
import type * as lib_track_validation from "../lib/track_validation.js";
import type * as lobbies from "../lobbies.js";
import type * as players from "../players.js";
import type * as presence from "../presence.js";
import type * as rounds from "../rounds.js";
import type * as seed from "../seed.js";
import type * as test_factories_games from "../test/factories/games.js";
import type * as test_factories_index from "../test/factories/index.js";
import type * as test_factories_lobbies from "../test/factories/lobbies.js";
import type * as test_factories_players from "../test/factories/players.js";
import type * as test_factories_round_bets from "../test/factories/round_bets.js";
import type * as test_factories_rounds from "../test/factories/rounds.js";
import type * as test_factories_shared from "../test/factories/shared.js";
import type * as test_factories_tracks from "../test/factories/tracks.js";
import type * as test_factories_types from "../test/factories/types.js";
import type * as tracks from "../tracks.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  bets: typeof bets;
  catalog_admin: typeof catalog_admin;
  games: typeof games;
  host_disconnect: typeof host_disconnect;
  import_tracks: typeof import_tracks;
  "lib/attendance": typeof lib_attendance;
  "lib/demo_catalog": typeof lib_demo_catalog;
  "lib/game_context": typeof lib_game_context;
  "lib/game_moves": typeof lib_game_moves;
  "lib/lobby_settings": typeof lib_lobby_settings;
  "lib/playback_resolver": typeof lib_playback_resolver;
  "lib/provider_http": typeof lib_provider_http;
  "lib/providers": typeof lib_providers;
  "lib/rules_engine": typeof lib_rules_engine;
  "lib/sessions": typeof lib_sessions;
  "lib/spotify": typeof lib_spotify;
  "lib/spotify_fetcher": typeof lib_spotify_fetcher;
  "lib/timeline_entry": typeof lib_timeline_entry;
  "lib/track_selection": typeof lib_track_selection;
  "lib/track_validation": typeof lib_track_validation;
  lobbies: typeof lobbies;
  players: typeof players;
  presence: typeof presence;
  rounds: typeof rounds;
  seed: typeof seed;
  "test/factories/games": typeof test_factories_games;
  "test/factories/index": typeof test_factories_index;
  "test/factories/lobbies": typeof test_factories_lobbies;
  "test/factories/players": typeof test_factories_players;
  "test/factories/round_bets": typeof test_factories_round_bets;
  "test/factories/rounds": typeof test_factories_rounds;
  "test/factories/shared": typeof test_factories_shared;
  "test/factories/tracks": typeof test_factories_tracks;
  "test/factories/types": typeof test_factories_types;
  tracks: typeof tracks;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  presence: import("@convex-dev/presence/_generated/component.js").ComponentApi<"presence">;
};
