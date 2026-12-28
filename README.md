# ChronoTunes

ChronoTunes is a browser-based multiplayer music timeline game. Players listen to a
track and place it in chronological order on their timeline while other players can
bet on the result. It is an independent project inspired by the format of music
timeline party games.

ChronoTunes is not affiliated with, endorsed by, or sponsored by Hitster or its
publisher. Hitster is a trademark of its respective owner. Spotify and YouTube are
separate services and trademarks of their respective owners; ChronoTunes does not
include or redistribute their audio. Playback uses links to publicly available
YouTube videos.

## Getting started

```bash
mise install
hk install --global --mise
pnpm install
pitchfork start --group dev
```

The global hk hooks are a no-op outside repositories with an `hk.pkl` file. The mise launcher
makes Git use the hk version pinned by each repository's `mise.toml`; see the
[hk mise integration guide](https://hk.jdx.dev/mise_integration.html#make-tools-available-to-git).

Activate mise in your shell so the repository's pinned versions are on PATH. If the
`vp` CLI is missing, prefix the Vite+ commands with `pnpm exec` after installing dependencies.

The hook configuration requires hk v2. When upgrading an existing checkout, run `mise install`
followed by `hk install --global --mise` to replace existing hooks that may still point directly
to hk v1. Installing a new version alone does not rewrite an already-installed launcher.

Pre-commit stages formatter and linter fixes while preserving unstaged edits. Manual `hk fix`
runs leave fixes unstaged for review; add `--stage` to stage them explicitly.

Open `http://localhost:3000` in your browser.

Pitchfork starts Convex first, then launches Next.js after Convex has pushed the
functions. A fresh checkout uses a local Convex deployment. If your checkout is
linked to Convex Cloud, run `vp exec convex deployment select local` before starting
the local stack. Seed the demo catalog after the backend is ready:

```bash
vp run convex:seed
```

Stop both daemons with `pitchfork stop --group dev`.

## Checks and tests

See [the pre-submit commands](docs/agents/commands.md#before-submitting-must-pass).

The project uses pnpm. Pull-request automation runs on GitHub-hosted Ubuntu runners.

## Catalog and deployment

A catalog is factual track metadata—title, artist, year, and optional identifiers—plus
references to external playback services. Audio files are not bundled. The repository
contains only a small independently selected demo catalog for local play; the
production Convex catalog is maintained separately and is not a promise of a hosted
service.

### Importing a catalog from a Spotify playlist

Operators can import and validate a game catalog from any public Spotify playlist URL, URI, or identifier:

```bash
# Validate tracks and inspect diagnostics without database changes
vp run import:spotify https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M --dry-run

# Atomically replace the catalog with validated tracks:
vp run import:spotify 37i9dQZF1DXcBWIGoYBM5M --replace
```

#### Accepted inputs

- Web URLs: `https://open.spotify.com/playlist/{id}` or regional variants (e.g. `https://open.spotify.com/intl-es/playlist/{id}?si=...`)
- Spotify URIs: `spotify:playlist:{id}`
- Bare IDs: alphanumeric Spotify playlist identifier (e.g. `37i9dQZF1DXcBWIGoYBM5M`)

#### Credentials & environment variables

- `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`: Spotify Developer credentials for accessing the Spotify Web API. Recommended for retrieving complete track metadata including album release dates and full pagination. Can also be passed via `--client-id` and `--client-secret`.
- `SPOTIFY_TOKEN`: A pre-obtained Spotify bearer token (optional alternative, `--token`).
- `YOUTUBE_API_KEY`: Google YouTube Data API v3 key used by the external playback resolver to find YouTube video IDs. Can also be passed via `--api-key`.
- `CONVEX_DEPLOYMENT`: Target Convex deployment (`local`, `dev`, or `prod`, defaults to `local`).

#### Diagnostic reporting & safety

- Missing, duplicate, unavailable, and malformed tracks produce categorized reports rather than corrupting the catalog.
- Catalog replacement is performed via internal Convex administrative functions (`catalog_admin:replaceCatalog` and `catalog_admin:importSpotifyPlaylist`) that cannot be triggered through the public application API.
- All tracks are validated before database mutations; if any batch item violates catalog invariants, the operation aborts without modifying the existing catalog.
- A nonempty API replacement requires a matching total or an explicit terminal `next: null`. A preview can show rows without this evidence. Conflicting `--deployment` values stop the CLI before it launches Convex.
- Any linked game blocks clearing the catalog, including paused rounds and finished standings. Players can use Play Again or have everyone leave the room.

#### Retiring abandoned standings

An operator can reset one abandoned **finished** game. This permanently removes its standings, rounds and bets and resets the players’ timelines and coins just like Play Again. The room code, settings, host, seats and sessions survive. There is no automatic cleanup.

In the Convex dashboard, confirm the deployment and room code. Read the lobby’s `_id` and `activeGameId`, then verify the corresponding game points back to that lobby. Only proceed if those standings can be discarded. The following example targets local development. Substitute the verified IDs and explicitly select the intended deployment.

```bash
vp exec convex run games:retireAbandoned '{"lobbyId":"LOBBY_ID","expectedGameId":"GAME_ID"}' --deployment local
```

The internal mutation rechecks both links and both finished statuses in the reset transaction. The game must have ended at least 24 hours ago and every seat must have a recorded disconnect at least 24 hours old. A live tab, a recent return, missing presence history or a changed game blocks the reset. If blocked, leave the records intact. Retry catalog replacement separately once all linked games have been released.

#### Service limitations

- **Spotify Web API rate limits**: Requests are subject to Spotify API rate limits (HTTP 429).
- **Market & regional availability**: Tracks unavailable or restricted in certain regions (`is_playable: false`) or local audio files are excluded to maintain game consistency.
- **Public embed fallback**: When unauthenticated, the importer falls back to Spotify's public embed page, which does not provide album release dates and is limited in track count. Supplying Spotify API credentials is recommended.
- **YouTube Data API quota**: YouTube search operations consume quota units (100 units per search query) against the Google Cloud project's daily quota limit.

Earlier private development used catalogs derived from public Hitster Spotify playlists
and matched to YouTube results with project tooling. Those historical commits remain
in Git history and are documented honestly for provenance; they are not the source of
the distributed demo catalog.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks, and pull-request guidance.
Please read [SECURITY.md](SECURITY.md) before reporting a vulnerability.

## License

The source code is available under the [MIT License](LICENSE). Third-party services,
trademarks, and externally hosted media remain subject to their own terms.
