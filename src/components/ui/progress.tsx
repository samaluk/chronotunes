"use client";

import { ProgressIndicator, Progress as ProgressRoot, ProgressTrack } from "@ui-sdk/react/progress";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

function Progress({
  className,
  children,
  value,
  ...props
}: Omit<ComponentProps<typeof ProgressRoot>, "children"> & {
  children?: ReactNode;
}) {
  return (
    <ProgressRoot value={value} className={cn("flex flex-wrap gap-3", className)} {...props}>
      {children}
      <ProgressTrack className="relative flex h-1.5 w-full items-center overflow-x-hidden rounded-full bg-muted">
        <ProgressIndicator className="h-full bg-primary transition-[width]" />
      </ProgressTrack>
    </ProgressRoot>
  );
}

export { Progress };
