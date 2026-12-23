import type { ReactNode } from "react";

/** A line that does something at once, green as in the other sheets. A line that shows a value or opens a list is a <Row>. */
export const Command = ({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) => (
  <div className="pl-axis">
    <button type="button" className="link" onClick={onClick}>
      {children}
    </button>
  </div>
);
