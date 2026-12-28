"use client";

import { useLocale } from "next-intl";
import { startTransition, useId, useLayoutEffect, useRef, useState } from "react";
import { useView } from "@/components/blood/view";
import { language } from "@/components/blood/language";
import { useLocaleAction } from "@/i18n/locale-action";

function useLanguage() {
  const locale = useLocale();
  const id = useId();
  const change = useLocaleAction();
  const [current, setCurrent] = useState<ReturnType<typeof language> | null>(null);
  // A second activation can arrive before React commits the first one.
  const live = useRef(current?.state);
  const send = (action: string) => {
    const next = language(locale, id, live.current, action);
    live.current = next.state;
    setCurrent(next);
    return next.write;
  };
  useLayoutEffect(() => {
    if (current?.focus) document.getElementById(id)?.focus();
  }, [current, id]);
  const dispatch = (action: string) => {
    const write = send(action);
    if (!write) return;
    startTransition(async () => {
      try {
        await change(write);
        send("saved");
      } catch {
        send("failed");
      }
    });
  };
  return { tree: language(locale, id, current?.state, "").tree, dispatch };
}

export function LocaleSwitcher() {
  const render = useView();
  const { tree, dispatch } = useLanguage();
  return render(tree, dispatch);
}
