"use client";

import { useEffect } from "react";
import { useView, view } from "@/components/blood/view";

interface ErrorPageProps {
  error: Error & { digest?: string };
  retry: () => void;
}

export default function ErrorPage({ error, retry }: ErrorPageProps): React.ReactNode {
  const render = useView();

  useEffect(() => {
    console.error("Unhandled error:", error);
  }, [error]);

  return render(view({ recovery: { missing: false, inset: false } }), () => retry());
}
