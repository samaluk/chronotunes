"use client";

import { useSessionId, useSessionMutation } from "convex-helpers/react/sessions";
import { useQuery } from "convex/react";
import { useTranslations } from "next-intl";
import { toast } from "@/components/ui/toast-queue";

import { lobbyCode } from "../../../engine/bridge/entry";
import { api } from "@/convex/_generated/api";
import { useRouter } from "@/i18n/routing";
import { useRoomPresence } from "./use-room-presence";

/** Session guard, leave mutation, clipboard action, and room queries. */
export function useLobbyRoom(raw: string) {
  const code = lobbyCode(raw);
  const t = useTranslations("lobby");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const [sessionId] = useSessionId();
  const leaveLobby = useSessionMutation(api.lobbies.leave);

  const handleCopyCode = (): void => {
    void navigator.clipboard.writeText(code);
    toast.success(tCommon("copied"), { description: t("copiedToClipboard") });
  };

  const handleLeaveLobby = async (): Promise<void> => {
    if (!sessionId) {
      return;
    }
    try {
      router.prefetch("/");
      await leaveLobby({ code });
      toast.success(t("leftLobby"));
      router.push("/");
    } catch (error) {
      const message = error instanceof Error ? error.message : t("failedToLeave");
      toast.error(message);
    }
  };

  const lobby = useQuery(api.lobbies.get, code ? { code } : "skip");
  const players = useQuery(api.players.list, lobby?._id ? { lobbyId: lobby._id } : "skip");
  const me = useQuery(
    api.players.getMe,
    lobby?._id && sessionId ? { lobbyId: lobby._id, sessionId } : "skip",
  );

  const start = useSessionMutation(api.games.start);
  const startText = useTranslations("startGame");
  const handleStart = async () => {
    if (!lobby) return;
    try {
      await start({ lobbyId: lobby._id });
      toast.success(startText("gameStarted"));
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : startText("failedToStart"));
    }
  };
  useRoomPresence(me?.lobbyId);
  return {
    code,
    handleStart,
    handleCopyCode,
    handleLeaveLobby,
    lobby,
    me,
    players,
  };
}
