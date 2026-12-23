"use client";

import type { ReactNode } from "react";
import { LiveQueryProvider } from "@/lib/live-query";
import { ToastProvider } from "@/ui/toast";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <LiveQueryProvider>
      <ToastProvider>{children}</ToastProvider>
    </LiveQueryProvider>
  );
}
