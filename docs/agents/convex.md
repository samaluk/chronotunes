# Convex backend

## Function organization

- Mutations and queries live in `convex/*.ts`.
- Pure logic lives in `convex/lib/*.ts`.
- Game rules live in `engine/rules`. Mutations check the session, then call `convex/lib/game_moves.ts`.
  Never decide in TypeScript whether a move is legal or who scores. Time and randomness stay in Convex.
- Use `convex-helpers` sessionWrapper for auth.

```typescript
import { mutation } from "./_generated/server";
import { v } from "convex/values";

export const create = mutation({
  args: { displayName: v.string() },
  handler: async (ctx, args) => {
    // Implementation
  },
});
```

## Error handling

- Throw `ConvexError` with user-friendly messages in Convex functions.
- Use React error boundaries for unexpected errors.
- Handle known UI error states (loading, not found, unauthorized).

```typescript
import { ConvexError } from "convex/values";

if (!lobby) {
  throw new ConvexError("Lobby not found");
}
```

## Query patterns

Use decoupled queries instead of fetching everything in one query.

```typescript
const lobby = useQuery(api.lobbies.get, { code });
const players = useQuery(api.players.list, lobby ? { lobbyId: lobby._id } : "skip");
const me = useQuery(api.players.getMe, lobby ? { lobbyId: lobby._id } : "skip");
```

## Real-time state

All game state lives in Convex. Do not use client-side state libraries.

## Host recovery

The presence component uses a private identity per room and session, shared by
that player's tabs. A normal guest heartbeat reads at most one host presence
row. A host without a deadline needs no additional lookup. A legacy host is
protected until the first heartbeat in that room. Only after the 30-second
grace period does recovery read the roster and check each member's presence.
There is no scheduled room scan. A stored transfer deadline marks a pause
owned by recovery. If the game was paused before the disconnect, Blood uses
the host's room-specific disconnect time for the grace period and leaves
the pause intact on reconnect or promotion.

Blood plans the handover. Convex commits it together with the change of host.
An unfinished placement moves to the successor on the same track with a fresh
preview. An unpaid decision becomes a decline. A locked bet still scores.
The optional `away` field on a displaced seat keeps it out of turn selection
and passes future bets until that player's authenticated heartbeat. Older
records need no migration. On the standings only the host changes until the
successor explicitly requests a rematch.

## Session management

Client session ID helper in `lib/session.ts`:

```typescript
export function getSessionId(): string {
  let id = localStorage.getItem("sessionId");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("sessionId", id);
  }
  return id;
}
```
