"use client";

import { useState } from "react";
import type { Eater } from "@/lib/household";
import { Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { Command } from "./command";
import { NameField } from "./name-field";
import { summary, type Usual } from "./usual";
import { UsualSheet } from "./usual-sheet";

/** One person: name, when they are usually out, and their food record. */
export function PersonSheet({
  person,
  open,
  usual,
  canBeMe,
  onClose,
  onRename,
  onMe,
  onUsual,
  onCopy,
  onDelete,
}: {
  person: Eater;
  open: boolean;
  /** Undefined while loading. */
  usual: Usual | undefined;
  canBeMe: boolean;
  onClose: () => void;
  onRename: (name: string) => void;
  onMe: () => void;
  onUsual: (next: Usual) => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const [view, setView] = useState<"person" | "usual" | "delete">("person");
  const close = () => {
    setView("person");
    onClose();
  };
  if (view === "usual" && usual)
    return (
      <UsualSheet
        open={open}
        name={person.name}
        usual={usual}
        onChange={onUsual}
        onClose={close}
      />
    );
  if (view === "delete")
    return (
      <Sheet
        open={open}
        onClose={close}
        closeLabel="Cancel"
        title="Delete the history?"
      >
        <p className="pl-axis">
          Everything {person.name} ate before today goes, for good.
        </p>
        <div className="section">
          <button
            type="button"
            className="main"
            onClick={() => {
              onDelete();
              close();
            }}
          >
            Delete
          </button>
        </div>
      </Sheet>
    );
  return (
    <Sheet open={open} onClose={close} title={person.name}>
      <NameField
        key={person.id}
        name={person.name}
        maxLength={40}
        onSave={onRename}
      />
      <Row
        note={usual ? summary(usual) || "never" : null}
        onClick={() => setView("usual")}
      >
        Usually out
      </Row>
      {canBeMe ? <Command onClick={onMe}>This is me</Command> : null}
      <Command onClick={onCopy}>Save a copy of the food history</Command>
      <Command onClick={() => setView("delete")}>
        Delete the food history
      </Command>
    </Sheet>
  );
}
