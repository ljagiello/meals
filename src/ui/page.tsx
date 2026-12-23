import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

/** One screen. `tabs` = one of the three tab pages, so its content ends above the tabs. */
export function Page({
  children,
  tabs = false,
}: {
  children: ReactNode;
  tabs?: boolean;
}) {
  return (
    <main className="page" data-tabs={tabs || undefined}>
      {children}
    </main>
  );
}

/** The top line of every page that is not a tab: "Back" on the left, at most one more thing on the right. */
export function BackBar({
  href,
  label = "Back",
  children,
}: {
  href: Route;
  label?: string;
  children?: ReactNode;
}) {
  return (
    <div className="bar">
      <Link className="link" href={href}>
        {label}
      </Link>
      {children}
    </div>
  );
}

/** A title above a group of rows. It starts where the names start. `note` is one small remark on the right. */
export function Heading({
  children,
  note,
}: {
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="heading">
      <h1>{children}</h1>
      {note ? <span className="small">{note}</span> : null}
    </div>
  );
}

/** The bottom of a page: its one main button, reachable without scrolling. */
export function End({ children }: { children: ReactNode }) {
  return <div className="end">{children}</div>;
}
