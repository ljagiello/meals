"use client";

import { amountText, nameText, type ShopLine } from "@/domain/shopping";
import { useHousehold } from "@/lib/household";
import { Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { whatForText } from "./what-for";

/** What is still to buy in one shop. A tap on what is not there leads to the meals that need it, to another shop, or off the list. */
export function MissingSheet({
  open,
  onClose,
  lines,
  onChoose,
}: {
  open: boolean;
  onClose: () => void;
  lines: ShopLine[];
  onChoose: (line: ShopLine) => void;
}) {
  const { today } = useHousehold();
  return (
    <Sheet open={open} onClose={onClose} title="What is not there?">
      {lines.length === 0 ? <Row>Nothing left to buy here</Row> : null}
      {lines.map((line) => (
        <Row
          key={line.id}
          left={amountText(line)}
          under={whatForText(line, today)}
          onClick={() => onChoose(line)}
        >
          <span>{nameText(line)}</span>
        </Row>
      ))}
    </Sheet>
  );
}
