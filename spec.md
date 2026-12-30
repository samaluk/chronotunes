# ChronoTunes specification

ChronoTunes is a multiplayer music timeline game. Players share a lobby
and place one mystery song per round. [Game instructions](GAME_INSTRUCTIONS.md)
define scoring, equal years, guesses and rematches. [The glossary](CONTEXT.md)
defines the terms used here.

## Game and settings

A lobby has one host. New seats can join before the deal. Each seat receives
a starting card, including disconnected seats. The oldest card among online
players determines the first turn. The server draws from the selected catalog
without repeating a video and applies the inclusive year filter before drawing.

| Setting | Default | Allowed |
| --- | --- | --- |
| Target cards | 10 | 5–15 |
| Starting coins | 3 | 1–10 |
| Placement clock | 30 seconds | 15–120 seconds |
| Betting clock | 15 seconds | 5–60 seconds |
| Years | 1950–2025 | 1900–2030, minimum ≤ maximum |
| Title and artist guesses | On | On or off |
| Live bets | On | On or off |
| Clear bet previews | On | On or off |
| Playlist | Demo | Installed catalog |

The host can change these settings only in the lobby. Closing the settings
dialog discards drafts. The host can transfer control to a connected seat.

During **placement** the turn player's preview is public. Confirmation freezes
the timeline used for that round and opens **betting**. Locking a bet reserves
a unique slot and spends a coin. The host can resolve once all other seats
have locked or passed. The clocks never submit actions. **Results** stay on
screen until the host advances. Reaching the target or exhausting the catalog
leads to standings. A rematch preserves the seats, settings and lobby code.

## Room state and visibility

- The native server imports the game rules directly. It saves each move only
  if the stored room still matches the snapshot it read. A deal also checks
  the selected catalog. After a successful write the server publishes a board
  for each viewer. SQLite or Turso stores catalogs and rooms, including deals
  and the current phase. Live connections and per-tab rendering state stay
  in memory.
- A board exposes existing cards and the playback ID. It omits the mystery
  title, artist, year and guess results until resolution. Guesses retain their
  verdict and order, with no free text. With live bets off, a player sees
  only their own wagers and other players' pre-bet balances until the reveal.
- A browser session identifies at most one seat in each room. The first live
  connection controls that seat. A second tab waits until the owner closes
  or misses three consecutive browser probes. A returning tab waits behind
  any live connections that took over in its absence.
  Reconnecting to the same browser stream replaces the previous connection.
  A stale control token, action binding or phase guard cannot submit a move.
- Closing a connection keeps the seat. Explicit departure revokes it. The last
  departure deletes the room. A host who disconnects has 30 seconds to return
  in standard mode or 1.2 seconds in sample mode. After that delay a connected
  seat can take over. With nobody online the room waits.
- Recovery can reassign an unconfirmed placement and mark absent bettors as
  passed. It preserves the song, confirmed placement, submitted timeline and
  locked bets. Leaving a room is distinct from recovery.

## HTTP and server-sent events

One process serves the UI and API. By default it listens on
`127.0.0.1` and accepts HTTP requests for `127.0.0.1` or `localhost` on the
configured port. For [LAN or proxy play](README.md#play-across-devices),
`--bind` selects the listening IPv4 address and `--public-origin` replaces the
local origins with one exact HTTP or HTTPS origin. Only the connectivity
probe can omit the allowed host and port. POST requests require a matching `Origin` header.
GET requests can omit it. HTTPS origins enable `Secure` cookies.
The [protocol suite](blood/tests/protocol.py) exercises independent clients
with separate cookies.

| Request | Behavior |
| --- | --- |
| `GET /`, `GET /lobby/{code}` | Render the landing page, invite or returning seat |
| `POST /enter`, `POST /language` | Handle browser forms and preference changes |
| `GET /live/{code}/{tab}` | Stream blood-web DOM operations to one tab. New pages send `?presence=1` to opt into browser probes. |
| `POST /live/{code}/{tab}` | Submit an event bound to that tab's rendered controls |
| `GET /session` | Establish a session cookie for an API client |
| `POST /rooms`, `POST /rooms/{code}` | Create or join a lobby with a display name |
| `GET /rooms/{code}` | Read the viewer's snapshot without control authority |
| `GET /live/{code}` | Stream redacted snapshots and the owning connection's control token |
| `POST /live/{code}` | Submit an action with the control token and current guard |
| `GET /health` | Return HTTP 204 for a connectivity probe |
| `POST /health` | Renew a browser tab's presence using its session cookie and tab key |

## Browser and playback

Blood renders the live table on the server. The preferences island is compiled
from Blood to WebAssembly and handles language, theme and connectivity. English
and Spanish labels live in [the message catalogs](blood/messages/).

The only shipped browser scripts are the pinned
[blood-web runtime](https://github.com/anomalyco/blood-web/tree/49f7dca595840836a4edbdd2894113de9f5e3cd0),
[the IFrame adapter](blood/web/youtube.js) and [its sample double](blood/web/youtube.sample.js).
The adapter owns the hidden player outside the live table, starts playback,
handles blocked autoplay and errors, and restores mute and volume preferences.
Only sample mode serves the double at `/sdk.js`. Standard mode directs that
request to the YouTube IFrame Player SDK. Catalog administration is available
through the [local CLI](README.md#manage-playlists).
