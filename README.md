# ChronoTunes

Place a mystery song on your timeline. If you miss, the other players can win
the card by betting on the right slot. The first timeline to reach the target
wins. See [how to play](GAME_INSTRUCTIONS.md) for scoring and ties.

ChronoTunes runs a native [Blood](https://github.com/anomalyco/blood) server
with SQLite and server-sent events. It renders the game with
[blood-web](https://github.com/anomalyco/blood-web). Spanish is the default
language. Choose **English** in the header to switch.

## Try a game locally

Install [mise](https://mise.jdx.dev/), Git, Python 3.11 or newer, Clang and
LLD. On Ubuntu, the host packages are `git python3 clang lld`. Review
[the pinned tools](mise.toml), then run these commands from the repository
root with mise on your path.

```sh
mise trust
mise install
blood/scripts/native
blood/build/chronotunes serve --sample
```

Open [127.0.0.1:38990](http://127.0.0.1:38990/), enter a name and create a
game. Open a private window or a second browser profile on the same machine
and join with the six-character code. Two tabs sharing a cookie use the same
seat. Start the game from the host window.

Sample mode uses eight fictional songs and simulates playback silently. It
needs no provider credentials. To play with the independent demo catalog and
the YouTube IFrame Player, stop the sample server with Ctrl+C and run
`blood/build/chronotunes serve`. Each browser handles its own audio.

| Mode | Default SQLite file | Playback |
| --- | --- | --- |
| `--sample` | `chronotunes-sample.db` | Local SDK double |
| Standard | `chronotunes.db` | YouTube |

Use `--port` to change the listening port and `--db` to choose a database.
Reuse the same mode and database to resume a game. Each database records its
mode. Keep the server's working directory at the repository root or inside
`blood/` so it can read the messages, web assets and built preferences module.

## Play across devices

By default the server listens on `127.0.0.1` and accepts only local HTTP
requests. On a trusted LAN, replace the example IP in both flags with the
server's IPv4 address. Everyone on the same network can then open the URL
printed by the server.

```sh
blood/build/chronotunes serve --bind 192.168.1.10 --port 3000 \
  --public-origin http://192.168.1.10:3000
```

On a LAN over plain HTTP, select the lobby code or invite link and copy it
manually. Both fields are reachable with Tab. HTTPS and loopback addresses
keep the **Copy Code** and **Share** buttons.

For HTTPS, keep the default loopback listener and terminate TLS at a reverse
proxy on the same machine. Forward requests to `http://127.0.0.1:38990`,
preserve the browser's `Host` and `Origin` headers and disable buffering for
server-sent events.

```sh
blood/build/chronotunes serve --public-origin https://chronotunes.example.com
```

Use the exact browser origin, including any non-default port and no path or
trailing slash. The server omits port 80 for HTTP and 443 for HTTPS, as
browsers do. The public origin replaces the local hostnames. HTTPS sets
`Secure` cookies.
Add `--sample` to either command for silent practice.

Git pushes do not deploy the app. The old Vercel URL and Convex data remain
separate until that deployment is retired. New SQLite databases start with
the demo catalog and do not import hosted rooms or playlists automatically.
[Issue #401](https://github.com/samaluk/chronotunes/issues/401) tracks
self-hosted deployment.

## Manage playlists

The host selects an installed playlist in **Edit settings**. Only the local
CLI can install or replace one. The importer stores metadata and playback
references. It never downloads audio.

### Preview and install a file

This example installs three fictional tracks for a two-player, one-round game.
The **Practice** playlist stays in the sample database after you remove the
temporary file.

```sh
songs=$(mktemp)
cat > "$songs" <<'TRACKS'
title|artist|year|youtubeVideoId
Dawn|North|1962|poolvideo00
Noon|East|1988|poolvideo01
Dusk|West|2017|poolvideo02
TRACKS
blood/build/chronotunes import --sample --name Practice --csv "$songs" --dry-run
blood/build/chronotunes import --sample --name Practice --csv "$songs" --replace
rm "$songs"
```

- Use `--csv` for a pipe-delimited file with a header, or `--json` for an array
  of objects with the same fields. Years must be in 1900–2030. A supplied
  `youtubeVideoId` must be an 11-character identifier.
- The default is a dry run. Review the counts before using `--replace`. A local
  file with invalid rows or unresolved playback references cannot replace a
  playlist. The limit is 2,000 tracks.
- For standard imports, `YOUTUBE_API_KEY` enables metadata searches for missing
  video IDs. Sample imports have no network access to providers.

### Spotify metadata

In standard mode, `--spotify` accepts a playlist URL, URI or ID. Use
`blood/build/chronotunes import --help` for options. A preview can read a public
embed without credentials, but it may lack release dates. Installation requires
authenticated, complete pagination and playable tracks.

Set `SPOTIFY_TOKEN` or supply both `SPOTIFY_CLIENT_ID` and
`SPOTIFY_CLIENT_SECRET`. Private playlists require a user token with
`playlist-read-private`. Set `YOUTUBE_API_KEY` to resolve playback IDs. A dry
run can consume provider quota. The default Spotify limit is 500 tracks.
A lower `--limit` can cap a preview but cannot authorize a partial replacement.

### When a playlist is in use

Run `blood/build/chronotunes rooms` with the same mode and database as the
server. Active games and final standings keep their playlist until a rematch
or until everyone leaves. Closing tabs preserves seats.

For abandoned standings, verify the room code and game key from `rooms` before
using `retire --room CODE --game KEY`. This discards the game and reopens its
lobby with the same host, seats and settings. The server must have observed
every seat, and the game must have been finished and continuously offline for
at least 24 hours. There is no automatic reset.

## Development

Read the [specification](spec.md), [contribution guide](CONTRIBUTING.md) and
[verification commands](docs/agents/commands.md). Report security issues
[privately](SECURITY.md).

## License and provenance

The project uses the [MIT License](LICENSE). The vendored browser runtime
retains its [upstream license](blood/web/blood-web.LICENSE). Service names,
trademarks and externally hosted media remain subject to their owners' terms.

ChronoTunes is independent of Hitster and its publisher. Earlier private
development used catalogs derived from public Hitster Spotify playlists.
Those historical commits remain in Git history. The distributed demo catalog
was selected independently.
