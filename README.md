# ChronoTunes

Place a mystery song on your timeline. If you miss, the other players can win
the card by betting on the right slot. The first timeline to reach the target
wins. See [how to play](GAME_INSTRUCTIONS.md) for scoring and ties.

ChronoTunes runs a native [Blood](https://github.com/anomalyco/blood) server
with SQLite and server-sent events. It renders the game with
[blood-web](https://github.com/anomalyco/blood-web). Spanish is the default
language. Choose **English** in the header to switch.

## Try a game locally

Install [mise](https://mise.jdx.dev/) and review [the toolchain](mise.toml).
On Debian and Ubuntu, bootstrap installs Git, Python 3 and the native build
packages. Other platforms need Git, Python 3.11+, Clang and LLD.

```sh
mise trust
mise bootstrap --only packages,tools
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

## Cloud Run with Turso

**Security limitation** — ChronoTunes uses Blood's `tls.Unaudited` for HTTPS
requests to Turso through [blood-libsql](https://github.com/samaluk/blood-libsql)
and for [catalog imports](#manage-playlists).
[Blood advises against production use](https://github.com/anomalyco/blood/tree/v0.0.28/pkg/tls)
of its pre-alpha, unaudited TLS stack. Use this recipe only for staging
with disposable data and a dedicated, revocable database token.

With `TURSO_DATABASE_URL` unset, the CLI uses local SQLite as above. When set,
it selects the same remote database for `serve`, `import`, `rooms` and `retire`,
even with `--db`. A failed connection stops the operation. No local data is
copied. Use a new, empty database per mode. `libsql://` selects HTTPS.
Non-loopback URLs require `TURSO_AUTH_TOKEN`. Plain HTTP is restricted to
loopback. Keep tokens out of images, logs and source control.

The server reads `PORT`, `BIND` and `PUBLIC_ORIGIN`. The corresponding flags
take precedence. The Linux amd64 image listens on `0.0.0.0` and defaults to
port 8080 until Cloud Run supplies `PORT`. Its filesystem is ephemeral.
Rooms and playlists live in Turso. Tab ownership and SSE connections live in
one process. Keep all traffic on one revision and avoid rolling out during a
game. Cloud Run can briefly overlap instances during replacement. A reconnect
uses the existing session cookie and obtains a fresh control token.

### Verify locally

On x86-64 Linux install Docker, curl, xz-utils, coreutils and iproute2 alongside
the [local prerequisites](#try-a-game-locally). These checks use disposable
databases and fictional songs. The second command verifies the SHA-256 of
`sqld` 0.24.32 and starts it on a random loopback port. It imports a playlist,
restarts mid-bet, checks the secret song and bonus, then restarts again to
verify the winner.

```sh
blood/scripts/native
blood/scripts/with-sqld python3 -B blood/tests/protocol.py --sqld
docker build --platform linux/amd64 -t chronotunes .
blood/scripts/with-sqld sh -c '
  docker run --rm --network host -e BIND=127.0.0.1 -e PORT=38990 \
    -e TURSO_DATABASE_URL=http://127.0.0.1:$BLOOD_LIBSQL_PORT \
    chronotunes serve --sample'
```

Open [the sample game](http://127.0.0.1:38990/) on the Docker host. Stop
with Ctrl+C. Host networking here requires Linux. Never point tests at a
shared database. Before using `import --replace` or `retire`, verify the
database URL and mode. These commands replace playlists or discard standings.

### Deploy a separate staging instance

Use an authenticated Google Cloud CLI with a billing-enabled project, the Run,
Artifact Registry and Secret Manager APIs enabled, and a Docker repository
named `games` in the selected region. The deployer needs permission to push
images, deploy services, set public access and act as the runtime service
account. Create a runtime service account named `chronotunes`. Grant it
Secret Manager Secret Accessor on the secret `chronotunes-turso` containing
the database's read/write token as version 1. No Convex, Vercel or music
provider credentials are required for the built-in Demo.

The following example makes the game public. Replace the project and Turso
URL first. It uses Cloud Run's deterministic service URL as the sole browser
origin. For a mapped domain set `PUBLIC_ORIGIN` to its exact HTTPS origin.

```sh
PROJECT=your-project-id
REGION=us-central1
NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
PUBLIC_ORIGIN="https://chronotunes-$NUMBER.$REGION.run.app"
TURSO_DATABASE_URL=libsql://your-database.turso.io
IMAGE="$REGION-docker.pkg.dev/$PROJECT/games/chronotunes:$(git rev-parse --short HEAD)"
gcloud auth configure-docker "$REGION-docker.pkg.dev"
docker build --platform linux/amd64 -t "$IMAGE" .
docker push "$IMAGE"
gcloud run deploy chronotunes --project="$PROJECT" --region="$REGION" \
  --image="$IMAGE" --service-account="chronotunes@$PROJECT.iam.gserviceaccount.com" \
  --min-instances=0 --max-instances=1 --concurrency=80 --timeout=3600 \
  --port=8080 --allow-unauthenticated \
  --startup-probe=httpGet.path=/health,httpGet.port=8080,periodSeconds=5,failureThreshold=6 \
  --set-env-vars="PUBLIC_ORIGIN=$PUBLIC_ORIGIN,TURSO_DATABASE_URL=$TURSO_DATABASE_URL" \
  --set-secrets=TURSO_AUTH_TOKEN=chronotunes-turso:1
curl -i "$PUBLIC_ORIGIN/health"
```

Expect HTTP 204 after database initialization. The probe checks the listener.
Open the configured origin and create a room to verify database writes.

## Manage playlists

The host selects an installed playlist in **Edit settings**. Only the local
CLI can install or replace one. The importer stores metadata and playback
references. It never downloads audio.

Spotify and YouTube requests share the [Turso TLS limitation](#cloud-run-with-turso),
even during a dry run with local SQLite. Use `--sample` with a local file
to avoid provider requests.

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
