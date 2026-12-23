import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Eater } from "@/lib/household";

/** A name on the left, its number on the right. */
export function Fact({
  name,
  note,
  children,
}: {
  name: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="row">
      <span className="what">{name}</span>
      {note ? <span className="note">{note}</span> : null}
      <span>{children}</span>
    </div>
  );
}

/** One person at a time. The names are addresses, so each page can be opened again. */
export function People({
  eaters,
  current,
  hrefFor,
}: {
  eaters: Eater[];
  current: string;
  hrefFor: (person: string) => Route;
}) {
  return (
    <nav className="flex flex-wrap gap-x-[26px]" aria-label="Person">
      {eaters.map(({ id, name }) =>
        id === current ? (
          <Link
            key={id}
            className="link font-bold text-ink"
            href={hrefFor(id)}
            aria-current="page"
            scroll={false}
          >
            {name}
          </Link>
        ) : (
          <Link
            key={id}
            className="link font-normal"
            href={hrefFor(id)}
            scroll={false}
          >
            {name}
          </Link>
        ),
      )}
    </nav>
  );
}
