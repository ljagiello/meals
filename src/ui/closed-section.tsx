import type { ReactNode } from "react";

/** A section that starts closed, such as "Nutrition" at the end of a recipe or a food. */
export function ClosedSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <details className="section">
      <summary className="link cursor-pointer list-none pl-axis">
        {title}
      </summary>
      {children}
    </details>
  );
}
