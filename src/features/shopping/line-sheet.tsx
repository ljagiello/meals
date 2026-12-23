"use client";

import type { ShopLine } from "@/domain/shopping";
import { useHousehold } from "@/lib/household";
import { CheckRow, Choices } from "@/ui/row";
import { Sheet } from "@/ui/sheet";

/** One line of the list: its shop, and a way off the list. */
export function LineSheet({
  line,
  open,
  onClose,
  onMove,
  onHave,
  onRemove,
}: {
  line: ShopLine;
  open: boolean;
  onClose: () => void;
  onMove: (storeId: string) => void;
  onHave: () => void;
  onRemove: () => void;
}) {
  const { stores } = useHousehold();
  const byHand = line.source === "manual";
  return (
    <Sheet open={open} onClose={onClose} title={line.label}>
      <Choices label="Shop">
        {stores.map((store) => (
          <CheckRow
            key={store.id}
            role="radio"
            checked={store.id === line.storeId}
            onToggle={() => onMove(store.id)}
          >
            {store.name}
          </CheckRow>
        ))}
      </Choices>
      {line.checkedAt === null ? (
        <div className="pl-axis">
          <button
            type="button"
            className="link"
            onClick={byHand ? onRemove : onHave}
          >
            {byHand ? "Remove from the list" : "I already have this"}
          </button>
        </div>
      ) : null}
    </Sheet>
  );
}
