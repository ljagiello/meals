"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS: { href: Route; name: string }[] = [
  { href: "/", name: "Meals" },
  { href: "/shopping", name: "Shopping" },
  { href: "/home", name: "At home" },
];

/** Only on the three tab pages. Every other page has its own way back. */
export function Tabs() {
  const path = usePathname();
  if (!TABS.some((tab) => tab.href === path)) return null;
  return (
    <nav className="tabs" aria-label="Main">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.href === path ? "page" : undefined}
        >
          {tab.name}
        </Link>
      ))}
    </nav>
  );
}
