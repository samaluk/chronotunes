# Security policy

Please report vulnerabilities privately to
[samaluk@miuandes.cl](mailto:samaluk@miuandes.cl). Include the affected area,
steps to reproduce, impact and a minimal example when practical. Omit real
credentials, personal data, session cookies and live room URLs. We will
acknowledge reports as soon as practical and coordinate a fix or mitigation.
There is no guaranteed response or disclosure timeline.

## Network and session security

The server defaults to loopback HTTP. For [multi-device games](README.md#play-across-devices),
expose a LAN address only on a trusted network. HTTP sends session cookies
in clear text. For HTTPS, keep the listener private behind a TLS proxy and
set the exact public origin. This marks cookies `Secure`. The server checks
the host and requires a matching origin on writes. These checks do not
authenticate players or restrict which devices can reach an exposed port.

A random HttpOnly, SameSite=Lax cookie identifies a browser session. SQLite
records a hash for seat ownership. Anyone with the session cookie can return
as that player. A lobby code invites players and does not grant host control.
Keep cookies, per-tab keys, control tokens and the SQLite file private.
Cookies are shared across ports on the same host. Use a dedicated browser
profile if you run other local services you do not trust.

Boards hide the mystery metadata and private bets, but the browser receives
a video ID for playback. Someone inspecting network traffic could identify
the track. The game relies on fair play.

## Data and external services

Use separate SQLite files for standard and sample games. Back up the database
before replacing playlists or retiring standings. These operations are
available from the local CLI. No catalog import credentials are needed to
serve a game. Supply provider credentials only to the import command, keep
them out of the repository and revoke any credentials that leak.

Sample mode uses fictional songs and a local playback double. Standard play
loads the YouTube IFrame Player SDK. Standard imports can contact metadata
providers even during a dry run.
