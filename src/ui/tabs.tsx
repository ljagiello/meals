"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS: { href: Route; name: string }[] = [
  { href: "/", name: "Meals" },
  { href: "/shopping", name: "Shopping" },
  { href: "/home", name: "At home" },
];
/** On the phone they are rows below the meals. */
const MORE: { href: Route; name: string }[] = [
  { href: "/recipes", name: "Recipes" },
  { href: "/nutrition", name: "Nutrition" },
  { href: "/earlier", name: "Earlier meals" },
  { href: "/household", name: "Household" },
];
/** One dish, one day, one food. Not the pages below them: there something may not be saved yet, and they have their own way out. */
const DETAIL = /^\/(recipes|nutrition|home)\/(?!new$|photos$)[^/]+$/;

/** On the phone the three tabs at the bottom, only on their own pages. On a laptop one line at the top of every page that only shows. */
export function Tabs() {
  const path = usePathname();
  const isTab = TABS.some((tab) => tab.href === path);
  if (!isTab && !MORE.some(({ href }) => href === path) && !DETAIL.test(path))
    return null;
  return (
    <nav className={isTab ? "tabs" : "tabs not-wide:hidden"} aria-label="Main">
      {[...TABS, ...MORE].map(({ href, name }, i) => (
        <Link
          key={href}
          className={i < TABS.length ? undefined : "not-wide:hidden"}
          href={href}
          data-name={name}
          aria-current={
            href === path
              ? "page"
              : href !== "/" && path.startsWith(`${href}/`)
                ? "true"
                : undefined
          }
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
