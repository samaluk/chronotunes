"use client";
import { useView, view } from "@/components/blood/view";
export function LobbyLoadingScreen() {
  const renderView = useView();
  return renderView(
    view({ lobby: { input: { pending: true, missing: false, players: [], code: "pending" } } }),
  );
}
