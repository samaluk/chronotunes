"use client";

import { useSessionMutation } from "convex-helpers/react/sessions";
import { useTranslations } from "next-intl";
import { toast } from "@/components/ui/toast-queue";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { runSafely } from "@/lib/run-safely";

export function useResumeRound(lobbyId: Id<"lobbies">) {
  const resume = useSessionMutation(api.lobbies.resumeRound);
  const t = useTranslations("game");
  return (roundId: Id<"rounds">, phase: "placing" | "betting") =>
    runSafely(
      async () => {
        const changed = await resume({ lobbyId, roundId, phase });
        if (!changed) toast.info(t("stillWaiting"));
      },
      () => toast.error(t("failedResume")),
    );
}
