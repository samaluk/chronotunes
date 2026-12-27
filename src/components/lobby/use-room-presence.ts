"use client";

import { useSessionMutation } from "convex-helpers/react/sessions";
import { useEffect } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export function useRoomPresence(roomId: Id<"lobbies"> | undefined) {
  const heartbeat = useSessionMutation(api.presence.sendHeartbeat);
  useEffect(() => {
    if (!roomId) return;
    const connection = crypto.randomUUID();
    const beat = async () => {
      try {
        await heartbeat({ roomId, connection });
      } catch {
        // The Convex connection retries on the next heartbeat.
      }
    };
    void beat();
    const timer = window.setInterval(() => void beat(), 15_000);
    return () => window.clearInterval(timer);
  }, [roomId, heartbeat]);
}
