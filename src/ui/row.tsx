import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

type RowContent = {
  /** When or how much. Always present, also when empty, so the names line up. */
  left?: ReactNode;
  children: ReactNode;
  /** One small line below the name: what a dish is made of, which meals an item is for. */
  under?: ReactNode;
  /** One small remark on the right: "without Ewa", "all at home". */
  note?: ReactNode;
  /** What a tap does, as a green word on the right: "Buy", "Move". */
  action?: ReactNode;
  /** Bold name. For dinner. */
  strong?: boolean;
  /** Bold left column. For the first row of a day. */
  leftStrong?: boolean;
  dim?: boolean;
  /** false = one line in the middle, beside a photo. Otherwise a long name goes on in a second line and is never cut. */
  wrap?: boolean;
};
type RowProps = RowContent & {
  href?: Route;
  onClick?: () => void;
  "aria-label"?: string;
};

const Under = ({ children }: { children: ReactNode }) =>
  children ? <span className="under">{children}</span> : null;

const Content = ({
  left,
  leftStrong,
  children,
  under,
  note,
  action,
}: RowContent) => (
  <>
    <span className="left" data-strong={leftStrong || undefined}>
      {left}
    </span>
    <span className="what">
      {children}
      <Under>{under}</Under>
    </span>
    {note ? <span className="note">{note}</span> : null}
    {action ? <span className="do">{action}</span> : null}
  </>
);

/** The one row used on every screen. With `href` a link, with `onClick` a button, else plain text. */
export function Row({
  href,
  onClick,
  "aria-label": label,
  ...content
}: RowProps) {
  const shared = {
    className: "row",
    "data-strong": content.strong || undefined,
    "data-dim": content.dim || undefined,
    "data-wrap": content.wrap !== false || undefined,
  };
  if (href)
    return (
      <Link {...shared} href={href} aria-label={label}>
        <Content {...content} />
      </Link>
    );
  if (onClick)
    return (
      <button type="button" {...shared} onClick={onClick} aria-label={label}>
        <Content {...content} />
      </button>
    );
  return (
    <div {...shared}>
      <Content {...content} />
    </div>
  );
}

const Tick = () => (
  <span className="check">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  </span>
);

/** A row with a round check. `radio` = one of several (wrap them in <Choices>), `checkbox` = on or off. */
export function CheckRow({
  checked,
  onToggle,
  role = "checkbox",
  left,
  under,
  note,
  children,
  "aria-label": label,
}: {
  checked: boolean;
  onToggle: () => void;
  role?: "checkbox" | "radio";
  left?: ReactNode;
  under?: ReactNode;
  note?: ReactNode;
  children: ReactNode;
  "aria-label"?: string;
}) {
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: both roles support aria-checked; Biome cannot read the variable
    <button
      type="button"
      className="row"
      data-wrap
      role={role}
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
    >
      <span className="left">{left}</span>
      <span className="what">
        {children}
        <Under>{under}</Under>
      </span>
      {note ? <span className="note">{note}</span> : null}
      <Tick />
    </button>
  );
}

/** Three names side by side, each with its check in front. */
export function CheckName({
  checked,
  onToggle,
  children,
}: {
  checked: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: see CheckRow
    <button
      type="button"
      className="flex min-h-11 items-center gap-[9px]"
      role="checkbox"
      aria-checked={checked}
      onClick={onToggle}
    >
      <Tick />
      <span>{children}</span>
    </button>
  );
}

export const Choices = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <div role="radiogroup" aria-label={label}>
    {children}
  </div>
);
