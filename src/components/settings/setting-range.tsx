"use client";

import { Field, FieldLabel } from "@ui-sdk/react/field";
import { useTranslations } from "next-intl";

import { Slider } from "@/components/ui/slider";
import type { LobbySettings } from "@/components/settings/lobby-settings";

export interface SettingRangeProps {
  label: string;
  maxRange: number;
  maxValue: number;
  minRange: number;
  minValue: number;
  onMaxChange: <K extends keyof LobbySettings>(key: K, value: LobbySettings[K]) => void;
  onMaxCommit: <K extends keyof LobbySettings>(key: K, value: LobbySettings[K]) => void;
  onMinChange: <K extends keyof LobbySettings>(key: K, value: LobbySettings[K]) => void;
  onMinCommit: <K extends keyof LobbySettings>(key: K, value: LobbySettings[K]) => void;
}

function getRangeValues(value: number | readonly number[]): [number, number] {
  if (typeof value === "number" || value.length !== 2) {
    throw new TypeError("Year range requires two slider values");
  }

  return [value[0], value[1]];
}

export function SettingRange({
  label,
  minValue,
  maxValue,
  minRange,
  maxRange,
  onMinChange,
  onMaxChange,
  onMinCommit,
  onMaxCommit,
}: SettingRangeProps): React.ReactNode {
  const t = useTranslations("settings");
  return (
    <Field className="space-y-2">
      <div className="flex justify-between text-sm">
        <FieldLabel className="cursor-pointer select-none font-medium leading-none">
          {t(label)}
        </FieldLabel>
        <span className="text-muted-foreground">
          {t("yearRangeValue", { max: maxValue, min: minValue })}
        </span>
      </div>
      <div className="flex items-center gap-4">
        <Slider
          className="h-2 w-full cursor-pointer"
          max={maxRange}
          min={minRange}
          onValueChange={(val) => {
            const [min, max] = getRangeValues(val);
            onMinChange("minYear", min);
            onMaxChange("maxYear", max);
          }}
          onValueCommit={(val) => {
            const [min, max] = getRangeValues(val);
            onMinCommit("minYear", min);
            onMaxCommit("maxYear", max);
          }}
          step={1}
          thumbLabels={[t("minimumYear"), t("maximumYear")]}
          value={[minValue, maxValue]}
        />
      </div>
    </Field>
  );
}
