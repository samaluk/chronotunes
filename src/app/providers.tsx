"use client";

import { SessionProvider } from "convex-helpers/react/sessions";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import type { Locale } from "next-intl";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/toast";
import { SessionNotice, sessionKey, useSessionStorage } from "@/components/landing/session-storage";

import { ConnectionBanner } from "@/components/ui/network-status";
import { LocaleActionProvider } from "@/i18n/locale-action";

// oxlint-disable-next-line typescript/no-non-null-assertion
const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

const sessionOptions = { ssrFriendly: true, storageKey: sessionKey, useStorage: useSessionStorage };

export function Providers({
  children,
  changeLocaleAction,
}: {
  children: ReactNode;
  changeLocaleAction: (locale: Locale) => Promise<void>;
}): ReactNode {
  return (
    <ConvexProvider client={convex}>
      <SessionProvider {...sessionOptions}>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          disableTransitionOnChange
          enableSystem
        >
          <LocaleActionProvider changeLocaleAction={changeLocaleAction}>
            <SessionNotice />
            {children}
          </LocaleActionProvider>
          <ConnectionBanner />
          <Toaster />
        </ThemeProvider>
      </SessionProvider>
    </ConvexProvider>
  );
}
