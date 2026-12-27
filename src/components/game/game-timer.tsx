"use client";
import { useEffect, useState } from "react";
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

export const GameTimer = ({
  startedAt,
  totalSeconds,
  lowTimeThreshold = 10,
  showProgress = true,
  variant = "betting",
  className,
}: GameTimerProps): React.ReactNode => {
  // Keep the clock stable across React's repeated reads of a single render.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), TIMER_TICK_MS);
    return () => clearInterval(interval);
  }, []);
  const timeRemaining = totalSeconds - (now - startedAt) / 1000;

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
