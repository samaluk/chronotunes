"use client";
import { useSyncExternalStore } from "react";
import {
  getDisplayName,
  getEmptyDisplayName,
  subscribeToDisplayName,
} from "@/components/landing/display-name-store";
import { useLobbyActions } from "@/components/landing/use-lobby-actions";
import { LocaleSwitcher } from "@/components/ui/locale-switcher";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { useView } from "@/components/blood/view";

export function LandingPageContent() {
  const stored = useSyncExternalStore(subscribeToDisplayName, getDisplayName, getEmptyDisplayName);
  const { tree, dispatch } = useLobbyActions(stored);
  const renderView = useView();
  return renderView(
    tree,
    (action, index, value) => {
      void dispatch(action, index, value);
    },
    { locale: <LocaleSwitcher />, theme: <ThemeToggle /> },
  );
}
