"use client";

import { useTheme } from "next-themes";
import { useView, view } from "@/components/blood/view";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const render = useView();
  return render(view({ theme: { effective: resolvedTheme ?? "" } }), (target) => setTheme(target));
}
