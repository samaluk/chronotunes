"use client";
import { useState } from "react";
import { PlacementStatus } from "@/components/game/game-context";
import { GameView } from "@/components/game/game-view";
import { useLobbyRoom } from "@/components/lobby/use-lobby-room";
import { LocaleSwitcher } from "@/components/ui/locale-switcher";
import { useView } from "@/components/blood/view";

export interface LobbyPageContentProps {
  code: string;
}

export function LobbyPageContent({ code: raw }: LobbyPageContentProps) {
  const renderView = useView();
  const [committing, report] = useState(false);
  const { code, lobby, tree, dispatch } = useLobbyRoom(raw, committing);
  return renderView(tree, dispatch, {
    locale: <LocaleSwitcher />,
    game: lobby && (
      <PlacementStatus value={report}>
        <GameView code={code} lobbyId={lobby._id} />
      </PlacementStatus>
    ),
  });
}
