"use client";

import { SessionProvider } from "convex-helpers/react/sessions";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { type Locale, useTranslations } from "next-intl";
import { catchError } from "next/error";
import Link from "next/link";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/toast";
import { SessionNotice, sessionKey, useSessionStorage } from "@/components/landing/session-storage";

import { ConnectionBanner } from "@/components/ui/network-status";
import { LocaleActionProvider } from "@/i18n/locale-action";

// oxlint-disable-next-line typescript/no-non-null-assertion
const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

const sessionOptions = { ssrFriendly: true, storageKey: sessionKey, useStorage: useSessionStorage };

// This outer boundary must work even when the browser cannot instantiate Wasm.
function StartupFailure({ retry }: { retry: () => void }) {
  const t = useTranslations();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6">
      <h1>{t("error.somethingWrong")}</h1>
      <button className="underline" onClick={() => retry()} type="button">
        {t("common.tryAgain")}
      </button>
      <Link className="underline" href="/">
        {t("common.returnHome")}
      </Link>
    </main>
  );
}

const StartupBoundary = catchError((_, { retry }) => <StartupFailure retry={retry} />);

export function Providers({
  children,
  changeLocaleAction,
}: {
  children: ReactNode;
  changeLocaleAction: (locale: Locale) => Promise<void>;
}): ReactNode {
  return (
    <StartupBoundary>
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
    </StartupBoundary>
  );
}
