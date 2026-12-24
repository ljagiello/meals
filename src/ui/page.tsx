import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * One screen. `tabs` = one of the three tab pages, so its content ends above the tabs.
 * On a laptop it is one narrow column in the middle. `wide` = it puts its parts side by side there, with <Columns> or <Beside>.
 */
export function Page({
  children,
  tabs = false,
  wide = false,
}: {
  children: ReactNode;
  tabs?: boolean;
  wide?: boolean;
}) {
  return (
    <main
      className="page"
      data-tabs={tabs || undefined}
      data-wide={wide || undefined}
    >
      {children}
    </main>
  );
}

/**
 * On a laptop each part gets a column of its own: one shop, one place at home, one day. `rows` = the parts are single rows.
 * `longEnd` = the last part is the longest and may take two columns.
 */
export const Columns = ({
  children,
  rows = false,
  longEnd = false,
}: {
  children: ReactNode;
  rows?: boolean;
  longEnd?: boolean;
}) => (
  <div
    className="columns"
    data-rows={rows || undefined}
    data-long-end={longEnd || undefined}
  >
    {children}
  </div>
);

/**
 * On a laptop two columns: `head` and `first` on the left, `second` on the right. `end` is the <End> of the page: at the bottom of the
 * phone, below the head on a laptop.
 */
export const Beside = ({
  head,
  first,
  second,
  end,
}: {
  head: ReactNode;
  first: ReactNode;
  second: ReactNode;
  end?: ReactNode;
}) => (
  <div className="beside">
    <div>{head}</div>
    <div>{first}</div>
    <div data-second>{second}</div>
    {end}
  </div>
);

/**
 * The top line of every page that is not a tab: "Back" on the left, at most one more thing on the right.
 * `inTopLine` = a laptop has this page in the line at the top, so there is nothing to go back to.
 */
export function BackBar({
  href,
  label = "Back",
  inTopLine = false,
  children,
}: {
  href: Route;
  label?: string;
  inTopLine?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={inTopLine && !children ? "bar wide:hidden" : "bar"}>
      <Link className={inTopLine ? "link wide:hidden" : "link"} href={href}>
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
