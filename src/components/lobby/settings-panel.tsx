"use client";
import { useSessionId } from "convex-helpers/react/sessions";
import { useMutation } from "convex/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "@/components/ui/toast-queue";
import { useView, view, record } from "@/components/blood/view";
import type { LobbySettings } from "@/components/settings/lobby-settings";
import { api } from "@/convex/_generated/api";
import { runSafely } from "@/lib/run-safely";

export interface SettingsPanelProps {
  code: string;
  currentSettings: LobbySettings;
  isHost: boolean;
}

export function SettingsPanel({
  code,
  currentSettings: current,
  isHost: host,
}: SettingsPanelProps) {
  const t = useTranslations("settings");
  const [sessionId] = useSessionId();
  const renderView = useView();
  const update = useMutation(api.lobbies.updateSettings);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState({ current, patch: {} });
  if (draft.current !== current) setDraft({ current, patch: {} });
  const tree = view({ options: { input: { current, patch: draft.patch, host, expanded } } });
  return renderView(tree, (event, _index, value) => {
    if (event === "expand") {
      setExpanded(!expanded);
      return;
    }
    const patch: unknown = JSON.parse(value);
    if (!sessionId || !record(patch)) return;
    setDraft({ current, patch });
    if (event === "commit")
      void runSafely(
        () => update({ code, sessionId, settings: patch }),
        (error: unknown) => {
          toast.error(error instanceof Error ? error.message : t("failedToSave"));
          setDraft({ current, patch: {} });
        },
      );
  });
}
