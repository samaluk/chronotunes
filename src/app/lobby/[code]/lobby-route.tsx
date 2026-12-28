"use client";

import { useParams } from "next/navigation";

import { LobbyPageContent } from "./lobby-page-content";

function routeSegment(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

export function LobbyRoute() {
  const params = useParams();
  const code = typeof params.code === "string" ? routeSegment(params.code) : "";

  return <LobbyPageContent code={code} />;
}
