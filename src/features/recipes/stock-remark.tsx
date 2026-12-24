import type { ReactNode } from "react";

/**
 * "to buy" beside a food, "3 to buy" beside a dish: in ink, so that it is found without reading every row. "at home" and "maybe at home"
 * stay soft, like every other remark.
 */
export const stockRemark = (text: string | undefined): ReactNode =>
  text?.endsWith("to buy") ? <span className="text-ink">{text}</span> : text;
