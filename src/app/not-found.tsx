"use client";

import { useView, view } from "@/components/blood/view";

export default function NotFoundPage() {
  const render = useView();
  return render(view({ recovery: { missing: true, inset: false } }));
}
