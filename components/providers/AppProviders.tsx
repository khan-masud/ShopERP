"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { Toaster } from "react-hot-toast";
import { installSessionRefresh } from "@/lib/session-refresh";

if (typeof window !== "undefined") {
  installSessionRefresh();
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            refetchOnWindowFocus: false,
            staleTime: 30 * 1000,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      {children}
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
