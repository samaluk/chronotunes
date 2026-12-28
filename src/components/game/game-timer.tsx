"use client";
import { useEffect, useState } from "react";
import { useView, view } from "@/components/blood/view";
export interface GameTimerProps {
  className?: string;
  mine?: boolean;
  lowTimeThreshold?: number;
  showProgress?: boolean;
  startedAt?: number;
  submittedAt?: number;
  totalSeconds?: number;
  variant?: "betting" | "turn";
}

const TIMER_TICK_MS = 100;

export const GameTimer = ({
  startedAt,
  submittedAt,
  totalSeconds,
  lowTimeThreshold,
  mine,
  showProgress,
  variant,
  className,
}: GameTimerProps): React.ReactNode => {
  // Keep the clock stable across React's repeated reads of a single render.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), TIMER_TICK_MS);
    return () => clearInterval(interval);
  }, []);

  const renderView = useView();
  return renderView(
    view({
      clock: {
        input: {
          now,
          startedAt,
          submittedAt,
          total: totalSeconds,
          low: lowTimeThreshold,
          variant,
          mine,
          progress: showProgress,
          cls: className ?? "",
        },
      },
    }),
  );
};
