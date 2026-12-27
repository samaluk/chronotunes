"use client";
import { useSyncExternalStore } from "react";
import { useView, view } from "@/components/blood/view";
export interface GameTimerProps {
  className?: string;
  lowTimeThreshold?: number;
  showProgress?: boolean;
  startedAt: number;
  totalSeconds: number;
  variant?: "betting" | "turn";
}

const TIMER_TICK_MS = 100;

const subscribeToTimerTicks = (onStoreChange: () => void): (() => void) => {
  const interval = setInterval(onStoreChange, TIMER_TICK_MS);
  return () => clearInterval(interval);
};

export const GameTimer = ({
  startedAt,
  totalSeconds,
  lowTimeThreshold = 10,
  showProgress = true,
  variant = "betting",
  className,
}: GameTimerProps): React.ReactNode => {
  const getTimeRemaining = (): number => {
    const elapsed = (Date.now() - startedAt) / 1000;
    return totalSeconds - elapsed;
  };

  const timeRemaining = useSyncExternalStore(subscribeToTimerTicks, getTimeRemaining, () => null);

  const renderView = useView();
  return renderView(
    view({
      clock: {
        input: {
          remaining: timeRemaining,
          total: totalSeconds,
          low: lowTimeThreshold,
          betting: variant === "betting",
          progress: showProgress,
          cls: className ?? "",
        },
      },
    }),
  );
};
