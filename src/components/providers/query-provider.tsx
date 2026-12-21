"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";

interface QueryProviderProps {
  children: React.ReactNode;
}

export function QueryProvider({ children }: QueryProviderProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Keep cached data fresh briefly so multi-branch updates stay timely
            staleTime: 30 * 1000,
            // Keep inactive data in memory for 30 minutes
            gcTime: 30 * 60 * 1000,
            // Refresh transactional views when returning to the tab
            refetchOnWindowFocus: true,
            // Retry transient failures once, never retry deterministic 4xx errors
            retry: (failureCount, error) => {
              const msg = error instanceof Error ? error.message : "";
              if (/\b(400|401|403|404|409)\b/.test(msg)) return false;
              return failureCount < 1;
            },
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      {process.env.NODE_ENV === "development" && (
        <ReactQueryDevtools initialIsOpen={false} />
      )}
    </QueryClientProvider>
  );
}
