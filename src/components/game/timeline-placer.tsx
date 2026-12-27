"use client";

import { useSessionMutation } from "convex-helpers/react/sessions";
import { Check, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useState } from "react";

import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { runWithLoading } from "@/lib/run-safely";
import { sortTimelineByYear } from "@/lib/timeline";

import type { RevealedTrack, TrackInfo } from "./betting-types";
import { getPlacementPositionLabel } from "./placement-position-label";
import { TimelinePlacementView } from "./timeline-placement-view";

export interface TimelinePlacerProps {
  currentTrack: TrackInfo | null;
  existingPreviewIndex: number | null;
  lobbyId: Id<"lobbies">;
  player: Omit<Doc<"players">, "sessionId">;
  revealedTracks: RevealedTrack[];
  roundId: Id<"rounds">;
}

export function TimelinePlacer({
  lobbyId,
  player,
  currentTrack,
  existingPreviewIndex,
  revealedTracks,
  roundId,
}: TimelinePlacerProps): React.ReactNode {
  const t = useTranslations("placing");

  const [pending, setPending] = useState<{ index: number } | null>(null);
  const selectedIndex = pending?.index ?? existingPreviewIndex ?? 0;
  const [isSubmitting, setIsSubmitting] = useState(false);

  const setPlacementPreview = useSessionMutation(api.rounds.setPlacementPreview);
  const submitPlacement = useSessionMutation(api.rounds.submitPlacement);

  const sortedTimeline = sortTimelineByYear(player.timeline);
  const maxPosition = sortedTimeline.length;

  const preview = async (index: number): Promise<void> => {
    const request = { index };
    setPending(request);
    try {
      await setPlacementPreview({ lobbyId, proposedIndex: index, roundId });
    } catch (error) {
      console.error("Failed to update placement preview:", error);
    }
    // Earlier responses must not replace a more recent local selection.
    setPending((latest) => (latest === request ? null : latest));
  };

  const handleSlotClick = (index: number): void => {
    if (!isSubmitting && index !== selectedIndex) {
      void preview(index);
    }
  };

  const handleSubmit = async (): Promise<void> => {
    await runWithLoading(
      setIsSubmitting,
      () => submitPlacement({ expectedIndex: selectedIndex, lobbyId, roundId }),
      (error: unknown) => {
        console.error("Failed to submit placement:", error);
      },
    );
  };

  const moveSelection = (direction: "up" | "down"): void => {
    const step = direction === "up" ? -1 : 1;
    handleSlotClick(Math.max(0, Math.min(maxPosition, selectedIndex + step)));
  };

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveSelection("up");
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveSelection("down");
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      void handleSubmit();
    }
  };

  const onKeyDown = useEffectEvent(handleKeyDown);

  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      onKeyDown(event);
    };

    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  useEffect(() => {
    if (existingPreviewIndex !== null) {
      return;
    }
    const previewDefault = async (): Promise<void> => {
      await setPlacementPreview({ initializeOnly: true, lobbyId, proposedIndex: 0, roundId });
    };

    previewDefault().catch((error: unknown) => {
      console.error("Failed to update placement preview:", error);
    });
  }, [existingPreviewIndex, lobbyId, roundId, setPlacementPreview]);

  if (!currentTrack) {
    return (
      <div className="flex flex-col items-center justify-center py-8">
        <div className="h-8 w-8 animate-spin rounded-full border-primary border-b-2" />
        <p className="mt-4 text-muted-foreground">{t("loadingTrack")}</p>
      </div>
    );
  }

  const getPositionLabel = (index: number): string =>
    getPlacementPositionLabel(t, sortedTimeline, index);

  return (
    <div className="w-full space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-muted-foreground text-sm">{t("placeTheSong")}</h3>
      </div>

      <TimelinePlacementView
        badgeLabel={t("yourPickWithName", { name: player.displayName })}
        isDisabled={isSubmitting}
        onSlotClick={handleSlotClick}
        revealedTracks={revealedTracks}
        selectedIndex={selectedIndex}
        timeline={player.timeline}
      />

      <div className="flex items-center justify-between border-t pt-4">
        <p className="font-medium text-foreground text-sm">{getPositionLabel(selectedIndex)}</p>
        <div className="text-right">
          <p className="hidden text-muted-foreground text-xs sm:block">{t("useArrowsToMove")}</p>
          <p className="hidden text-muted-foreground text-xs sm:block">
            {t("pressEnterToConfirm")}
          </p>
          <p className="text-muted-foreground text-xs sm:hidden">{t("tapButtonsToMove")}</p>
          <p className="text-muted-foreground text-xs sm:hidden">{t("tapConfirmToPlace")}</p>
        </div>
      </div>

      <Button className="w-full" disabled={isSubmitting} onClick={handleSubmit} size="lg">
        {isSubmitting ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {t("submitting")}
          </>
        ) : (
          <>
            <Check className="mr-2 h-4 w-4" />
            {t("confirmPlacement")}
          </>
        )}
      </Button>
    </div>
  );
}
