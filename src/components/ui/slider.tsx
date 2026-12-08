"use client";

import {
  SliderControl,
  SliderIndicator,
  Slider as SliderRoot,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  thumbLabels,
  ...props
}: ComponentProps<typeof SliderRoot> & { thumbLabels?: readonly string[] }) {
  const values = value ?? defaultValue;
  const thumbCount = typeof values === "object" ? values.length : 1;

  return (
    <SliderRoot
      className="data-horizontal:w-full data-vertical:h-full"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      thumbAlignment="edge"
      {...props}
    >
      <SliderControl
        className={cn(
          "relative flex w-full touch-none select-none items-center rounded-lg bg-secondary data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col data-disabled:opacity-50 data-horizontal:h-2",
          className,
        )}
      >
        <SliderTrack className="relative grow select-none rounded-full bg-muted data-horizontal:h-1.5 data-horizontal:w-full data-vertical:h-full data-vertical:w-1.5">
          <SliderIndicator className="select-none rounded-full bg-primary data-horizontal:h-full data-vertical:w-full" />
          {Array.from({ length: thumbCount }, (_, index) => (
            <SliderThumb
              aria-label={thumbLabels?.[index]}
              className="block size-4 shrink-0 select-none rounded-full border border-primary bg-white shadow-sm ring-ring/50 transition-[color,box-shadow] hover:ring-4 has-[:focus-visible]:ring-4 data-disabled:pointer-events-none data-disabled:opacity-50"
              index={index}
              key={index}
            />
          ))}
        </SliderTrack>
      </SliderControl>
    </SliderRoot>
  );
}

export { Slider };
