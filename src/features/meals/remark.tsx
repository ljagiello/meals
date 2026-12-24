import type { ReactNode } from "react";

/** What is unusual about a meal, at the right end of its row. A long one goes on in a second line, so that the name keeps its room. */
export const Remark = ({ children }: { children: ReactNode }) => (
  <span className="block max-w-32 text-right">{children}</span>
);
