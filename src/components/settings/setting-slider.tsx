"use client";

import { Field, FieldLabel } from "@ui-sdk/react/field";
import { useTranslations } from "next-intl";

import { Slider } from "@/components/ui/slider";
import type { LobbySettings } from "@/components/settings/lobby-settings";

export interface SettingSliderProps {
  label: "targetTimelineSize" | "startingCoins" | "turnSeconds" | "bettingWindowSeconds";
  max: number;
  min: number;
  onChange: <K extends keyof LobbySettings>(key: K, value: LobbySettings[K]) => void;
  onCommit: <K extends keyof LobbySettings>(key: K, value: LobbySettings[K]) => void;
  step: number;
  unit: string;
  value: number;
}

export function SettingSlider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  onCommit,
  unit,
}: SettingSliderProps): React.ReactNode {
  const t = useTranslations("settings");
  const isDuration = label === "turnSeconds" || label === "bettingWindowSeconds";
  const fieldLabel = isDuration ? t(label, { count: value }) : t(label);
  const unitLabel = isDuration ? fieldLabel : `${value} ${unit}`;
  return (
    <Field className="space-y-2">
      <div className="flex justify-between text-sm">
        <FieldLabel className="cursor-pointer select-none whitespace-nowrap font-medium leading-none">
          {fieldLabel}
        </FieldLabel>
        <span className="whitespace-nowrap text-muted-foreground">{unitLabel}</span>
      </div>
      <Slider
        className="h-2 w-full cursor-pointer"
        max={max}
        min={min}
        onValueChange={(next) => onChange(label, typeof next === "number" ? next : next[0])}
        onValueCommit={(next) => onCommit(label, typeof next === "number" ? next : next[0])}
        step={step}
        value={[value]}
      />
    </Field>
  );
}
