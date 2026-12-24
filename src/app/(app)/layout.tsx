import { type ReactNode, Suspense } from "react";
import { Providers } from "@/app/providers";
import { TimerBell } from "@/features/cook/timer-bell";
import { loadHousehold } from "@/features/household/load-household";
import { OnOpen } from "@/features/household/on-open";
import { SendWaitingChanges } from "@/features/shopping/use-shopping";
import { HouseholdProvider } from "@/lib/household";
import { Tabs } from "@/ui/tabs";

async function SignedIn({ children }: { children: ReactNode }) {
  const { household, serverToday } = await loadHousehold();
  return (
    <HouseholdProvider household={household} serverToday={serverToday}>
      <OnOpen />
      <SendWaitingChanges />
      <TimerBell />
      <Tabs />
      {children}
    </HouseholdProvider>
  );
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Providers>
      <Suspense>
        <SignedIn>{children}</SignedIn>
      </Suspense>
    </Providers>
  );
}
