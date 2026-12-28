"use client";
import { GameView } from "@/components/game/game-view";
import { SettingsPanel } from "@/components/lobby/settings-panel";
import { useLobbyRoom } from "@/components/lobby/use-lobby-room";
import { LocaleSwitcher } from "@/components/ui/locale-switcher";
import { useView, view } from "@/components/blood/view";

export interface LobbyPageContentProps {
  code: string;
}

export function LobbyPageContent({ code: raw }: LobbyPageContentProps) {
  const renderView = useView();
  const { code, handleCopyCode, handleLeaveLobby, handleStart, lobby, me, players } =
    useLobbyRoom(raw);
  const tree = view({
    lobby: {
      input: {
        code,
        status: lobby?.status,
        viewer: me?._id,
        pending: lobby === undefined || players === undefined,
        missing: lobby === null || players === null,
        players:
          players?.map(({ _id, displayName, isHost }) => ({ _id, displayName, isHost })) ?? [],
      },
    },
  });
  return renderView(
    tree,
    (event) => {
      if (event === "copy") handleCopyCode();
      if (event === "leave") void handleLeaveLobby();
      if (event === "start") void handleStart();
    },
    {
      locale: <LocaleSwitcher />,
      settings: lobby && (
        <SettingsPanel code={code} currentSettings={lobby.settings} isHost={me?.isHost ?? false} />
      ),
      game: lobby && <GameView code={code} lobbyId={lobby._id} />,
    },
  );
}
