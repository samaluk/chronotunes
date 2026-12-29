# Domain glossary

- **Lobby** — a room with a six-character code, a host, settings and seats.
  It can run several games in sequence.
- **Seat** — one player's place in a lobby, tied to a browser session. Several
  tabs may share the seat. Only its first live connection controls it.
- **Host** — the seat responsible for settings, starting, resolving and
  advancing rounds. The host can transfer that role.
- **Turn player** — the player placing the mystery song this round. The host
  and turn player may be different people.
- **Timeline** — a player's face-up cards ordered by release year. A **slot**
  is a possible insertion point, including either end.
- **Preview** — a tentative placement or bet. Confirming a bet commits a coin.
  Passing withdraws an unlocked preview.
- **Board** — the information one seat may see. A room contains private data
  that the board omits until the reveal.
- **Catalog** — a named collection of track metadata and playback references.
  Players select a catalog under **Playlist**. No recordings are stored.
- **Demo** — the built-in catalog. Standard games use an independently selected
  set of references. Sample games use fictional tracks.
- **Catalog importer** — the local command that validates a file or retrieves
  playlist metadata. A preview leaves the database unchanged. A replacement
  installs the playable tracks in one transaction.
