"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { Toaster } from "react-hot-toast";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import type { Language } from "@/lib/i18n/language";
import { installSessionRefresh } from "@/lib/session-refresh";

if (typeof window !== "undefined") {
  installSessionRefresh();
}

export function AppProviders({
  language,
  children,
}: {
  language: Language;
  children: React.ReactNode;
}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            refetchOnWindowFocus: false,
            staleTime: 30 * 1000,
            // A till without a connection asks too, and then looks in its own list.
            networkMode: "always",
          },
          mutations: { networkMode: "always" },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider language={language}>{children}</LanguageProvider>
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            border: "1px solid #e2e8f0",
            background: "#ffffff",
            color: "#0f172a",
          },
        }}
      />
    </QueryClientProvider>
  );
}
