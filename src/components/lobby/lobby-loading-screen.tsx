"use client";
import { useView } from "@/components/blood/view";
import { roomStep } from "./room-actions";
export function LobbyLoadingScreen() {
  const renderView = useView();
  return renderView(
    roomStep({ pending: true, missing: false, players: [], code: "pending" }, null).tree,
  );
}
