"use client";

import { Dialog } from "@base-ui/react/dialog";
import type { ReactNode } from "react";

/**
 * Slides up from the bottom. Closes with its button, Escape or a tap beside it.
 * Changes in a sheet apply at once, so its button says "Done"; say "Cancel" only if closing drops something.
 */
export function Sheet({
  open,
  onClose,
  onDone,
  title,
  closeLabel = "Done",
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** Its button was tapped, before onClose: saves what is still typed. Escape and a tap beside the sheet save nothing. */
  onDone?: () => void;
  title: ReactNode;
  closeLabel?: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Popup className="sheet">
          <div className="bar">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="link" onClick={onDone}>
              {closeLabel}
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
