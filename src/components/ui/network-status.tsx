"use client";

import { useConvexConnectionState } from "convex/react";
import { useOffline } from "next/offline";
import { useSyncExternalStore } from "react";
import { useIsClient } from "usehooks-ts";
import { useView, view } from "@/components/blood/view";

export interface NetworkStatusProps {
  className?: string;
  showLabel?: boolean;
}

function subscribe(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

function ConnectionIndicator({
  className: extra = "",
  showLabel: label = true,
  banner = false,
}: NetworkStatusProps & { banner?: boolean }) {
  const render = useView();
  const { isWebSocketConnected: connected, hasEverConnected: previous } =
    useConvexConnectionState();
  const offline = useOffline();
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  const mounted = useIsClient();
  return render(
    view({
      connection: {
        input: { mounted, online, offline, connected, previous, banner, label, extra },
      },
    }),
  );
}

export function NetworkStatus(props: NetworkStatusProps) {
  return <ConnectionIndicator {...props} />;
}

export function ConnectionBanner() {
  return <ConnectionIndicator banner />;
}
