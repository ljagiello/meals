import type { ReactNode } from "react";

/**
 * Beside a food on the page of a dish. "to buy" is in ink, so that it is found among the others without reading every row; "at home" and
 * "maybe at home" stay soft. Not for lists of dishes: there nearly every one has something to buy.
 */
export const stockRemark = (text: string | undefined): ReactNode =>
  text === "to buy" ? <span className="text-ink">{text}</span> : text;
