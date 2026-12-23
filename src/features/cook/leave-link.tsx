"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { useWhileShown } from "@/features/recipes/use-while-shown";

/**
 * A way out of cooking. Without a signal it stays here and says so, because everything on this page still works. Next would
 * wait instead, and take the page away in the middle of a later step, once the signal is back.
 */
export function LeaveLink({
  href,
  className = "link",
  onLeaving,
  children,
}: {
  href: Route;
  className?: "link" | "main";
  /** true = on the way out, false = stayed after all. */
  onLeaving?: (isLeaving: boolean) => void;
  children: ReactNode;
}) {
  const isOffline = useOffline();
  const here = usePathname() as Route;
  const { replace } = useRouter();
  const [isTapped, setTapped] = useWhileShown(false);
  const isLeaving = useRef(false);
  // Left for good. Next keeps the page alive, and it may be shown again.
  useLayoutEffect(
    () => () => {
      isLeaving.current = false;
    },
    [],
  );
  useEffect(() => {
    if (!isOffline || !isLeaving.current) return;
    // Nobody knew yet that the signal was gone. The way back to this page takes the place of the one that waits.
    isLeaving.current = false;
    onLeaving?.(false);
    replace(here);
  }, [isOffline, here, replace, onLeaving]);
  useEffect(() => {
    if (!isOffline) return;
    return () => setTapped(false);
  }, [isOffline, setTapped]);
  return (
    <Link
      className={className}
      href={href}
      onNavigate={(event) => {
        setTapped(true);
        if (isOffline) return event.preventDefault();
        isLeaving.current = true;
        onLeaving?.(true);
      }}
    >
      {isTapped && isOffline ? "No signal" : children}
    </Link>
  );
}
