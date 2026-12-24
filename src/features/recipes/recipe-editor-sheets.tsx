"use client";

import { type ReactNode, useState } from "react";
import type { Slot, Unit } from "@/domain/drafts";
import { unitLabel } from "@/domain/step-text";
import { useHousehold } from "@/lib/household";
import { CheckRow, Choices, Row } from "@/ui/row";
import { NumberInput } from "./number-input";
import {
  asksAmount,
  changeLine,
  type FormFood,
  type FormIngredient,
  type FormPart,
  type FormStep,
  foodsLike,
  otherFood,
  type RecipeForm,
  takeFood,
} from "./recipe-form";
import { TypedField } from "./typed-field";

/** One line of text in a sheet, with its name in the left column. */
function TextLine({
  label,
  left,
  placeholder,
  value,
  maxLength,
  onChange,
}: {
  label: string;
  left?: string;
  placeholder?: string;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      <span className="left text-soft">{left}</span>
      <input
        aria-label={label}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </label>
  );
}

const NumberRow = ({
  children,
  ...input
}: Parameters<typeof NumberInput>[0] & { children: ReactNode }) => (
  <div className="row">
    <NumberInput {...input} />
    <span className="what">{children}</span>
  </div>
);

const Remove = ({
  children,
  onClick,
}: {
  children: string;
  onClick: () => void;
}) => (
  <div className="section pl-axis">
    <button type="button" className="link" onClick={onClick}>
      {children}
    </button>
  </div>
);

const SLOTS: [Slot, string][] = [
  ["breakfast", "Breakfast"],
  ["lunch", "Lunch"],
  ["dinner", "Dinner"],
];

/** Minutes, for how many, the short name and the meals it suits. */
export function About({
  form,
  onChange,
}: {
  form: RecipeForm;
  onChange: (next: RecipeForm) => void;
}) {
  return (
    <>
      <NumberRow
        label="Minutes"
        value={form.totalMinutes}
        onChange={(value) =>
          onChange({
            ...form,
            totalMinutes:
              value && Math.min(2880, Math.max(1, Math.round(value))),
          })
        }
      >
        minutes
      </NumberRow>
      <NumberRow
        label="For how many"
        value={form.servings}
        onChange={(value) => {
          if (value) onChange({ ...form, servings: Math.min(50, value) });
        }}
      >
        {form.servings === 1 ? "serving" : "servings"}
      </NumberRow>
      <TextLine
        label="Short name"
        placeholder="Short name for lists"
        value={form.shortTitle ?? ""}
        maxLength={40}
        onChange={(shortTitle) =>
          onChange({ ...form, shortTitle: shortTitle || null })
        }
      />
      {SLOTS.map(([slot, name]) => (
        <CheckRow
          key={slot}
          checked={form.slots.includes(slot)}
          onToggle={() => {
            const slots = SLOTS.map(([one]) => one).filter(
              (one) => form.slots.includes(one) !== (one === slot),
            );
            // A recipe for no meal at all would never be found again.
            if (slots.length > 0) onChange({ ...form, slots });
          }}
        >
          {name}
        </CheckRow>
      ))}
    </>
  );
}

/** What is cooked on its own and has its own place on the plate: "Rice". */
export function Part({
  part,
  onName,
  onRemove,
}: {
  part: FormPart;
  onName: (name: string) => void;
  onRemove?: () => void;
}) {
  return (
    <>
      <TextLine
        label="Name"
        left="Name"
        placeholder="Rice"
        value={part.name}
        maxLength={80}
        onChange={onName}
      />
      {onRemove ? <Remove onClick={onRemove}>Remove</Remove> : null}
    </>
  );
}

const UNITS: Unit[] = [
  "g",
  "kg",
  "ml",
  "l",
  "piece",
  "tsp",
  "tbsp",
  "cup",
  "glass",
  "oz",
  "lb",
  "fl_oz",
  "can",
  "pack",
  "slice",
  "clove",
  "bunch",
  "handful",
  "scoop",
  "pinch",
  "to_taste",
];
const unitName = (unit: Unit, quantity: number) =>
  unit === "to_taste"
    ? "to taste"
    : unitLabel(unit, quantity) || (quantity > 1 ? "pieces" : "piece");

/** One ingredient: how much, which food, and how it goes in. `onChange(null)` = take it out. */
export function Ingredient({
  item,
  foods,
  onChange,
  onAnswer,
}: {
  item: FormIngredient;
  foods: FormFood[];
  onChange: (next: FormIngredient | null) => void;
  /** "How many?" was answered with one tap, right after onChange(): the sheet can close. */
  onAnswer?: () => void;
}) {
  // While the sheet is open its first rows stay, also when a number is typed: nothing moves under the finger.
  const [asked] = useState(asksAmount(item) ? item.question : null);
  const change = (next: Parameters<typeof changeLine>[1]) =>
    onChange(changeLine(item, next));
  const setFood = (food: FormFood) => onChange(otherFood(item, food));
  const isUnanswered = asksAmount(item) && item.unit === "to_taste";
  /** Peppers are counted, flour is weighed. */
  const { recipeUnits } = useHousehold();
  const weightUnit = recipeUnits === "us" ? "oz" : "g";
  const usualUnit = asked === "How much?" ? weightUnit : "piece";
  const quantity = item.quantity ?? (isUnanswered ? 2 : 1);
  const isGuess =
    item.gramsSource === "estimate" && item.grams !== null && item.quantity;
  const { source, similar = [] } = item;
  const amount = (
    <>
      {asked === "How many?" ? (
        <Choices label={asked}>
          {[1, 2, 3, 4].map((number) => (
            <CheckRow
              key={number}
              role="radio"
              checked={item.quantity === number && item.unit === "piece"}
              onToggle={() => {
                const next = { quantity: number, unit: "piece" } as const;
                onChange(takeFood(changeLine(item, next), foods));
                onAnswer?.();
              }}
            >
              {number}
            </CheckRow>
          ))}
        </Choices>
      ) : null}
      <div className="row">
        <NumberInput
          label="How much"
          value={item.quantity}
          isAsked={asked !== null}
          hasCursor={asked === "How much?"}
          onChange={(value) => {
            const none = { quantity: null, unit: "to_taste" } as const;
            // Typed and wiped out again: it is still asked.
            if (value === null && asked)
              onChange({ ...changeLine(item, none), question: asked });
            else if (value && item.unit === "to_taste")
              change({ quantity: value, unit: usualUnit });
            else change({ quantity: value });
          }}
        />
        <select
          className="h-11 flex-1 appearance-none text-accent"
          aria-label="Unit"
          value={isUnanswered ? usualUnit : item.unit}
          onChange={(event) => {
            const unit = UNITS.find((one) => one === event.currentTarget.value);
            if (unit)
              change(unit === "to_taste" ? { unit, quantity: null } : { unit });
          }}
        >
          {UNITS.map((unit) => (
            <option key={unit} value={unit}>
              {unitName(unit, quantity)}
            </option>
          ))}
        </select>
      </div>
    </>
  );
  return (
    <>
      {source ? <p className="small pb-1.5 pl-axis">{source}</p> : null}
      {asked ? amount : null}
      {item.question && similar.length > 0 ? (
        <div className="pb-4">
          {similar
            .filter(({ id }) => id !== item.food.id)
            .map((food) => (
              <Row key={food.id} action="Use" onClick={() => setFood(food)}>
                {food.name}
              </Row>
            ))}
          {asksAmount(item) ? null : (
            <Row action="Keep" onClick={() => change({})}>
              {item.food.name}
            </Row>
          )}
        </div>
      ) : null}
      {asked ? null : amount}
      {isGuess && item.grams ? (
        <NumberRow
          label={`Weight of one ${unitName(item.unit, 1)} in grams`}
          value={
            Math.round((item.gramsPerUnit ?? item.grams / quantity) * 10) / 10
          }
          onChange={(gramsPerUnit) => {
            if (gramsPerUnit) change({ gramsPerUnit });
          }}
        >
          g per {unitName(item.unit, 1)}, roughly
        </NumberRow>
      ) : null}
      <TextLine
        label="How it goes in"
        placeholder="Diced, drained, ..."
        value={item.preparation ?? ""}
        maxLength={120}
        onChange={(preparation) => change({ preparation: preparation || null })}
      />
      <TypedField
        label="Another food"
        placeholder="Another food instead"
        text={item.typed}
        onText={(typed) => onChange({ ...item, typed })}
        onSubmit={(typed) => onChange(takeFood({ ...item, typed }, foods))}
      />
      {foodsLike(foods, item.typed ?? "").map((food) => (
        <Row key={food.id} action="Use" onClick={() => setFood(food)}>
          {food.name}
        </Row>
      ))}
      <Remove onClick={() => onChange(null)}>Remove</Remove>
    </>
  );
}

/** One step: its title while cooking, its text, and the minutes of its timer. */
export function Step({
  step,
  onChange,
  onUp,
}: {
  step: FormStep;
  onChange: (next: FormStep | null) => void;
  /** Missing for the first step. */
  onUp?: () => void;
}) {
  return (
    <>
      <TextLine
        label="Title of this step"
        placeholder="Title"
        value={step.title ?? ""}
        maxLength={60}
        onChange={(title) => onChange({ ...step, title: title || null })}
      />
      <div className="pl-axis">
        <textarea
          className="field-sizing-content block min-h-22 w-full resize-none py-2.5 outline-0"
          aria-label="What to do"
          placeholder="What to do"
          maxLength={2000}
          value={step.text}
          onChange={(event) =>
            onChange({ ...step, text: event.currentTarget.value })
          }
        />
      </div>
      <NumberRow
        label="Minutes of the timer"
        value={step.minutes}
        onChange={(minutes) =>
          onChange({ ...step, minutes: minutes && Math.min(1440, minutes) })
        }
      >
        minutes on the timer
      </NumberRow>
      <div className="section flex gap-6 pl-axis">
        {onUp ? (
          <button type="button" className="link" onClick={onUp}>
            Move up
          </button>
        ) : null}
        <button type="button" className="link" onClick={() => onChange(null)}>
          Remove
        </button>
      </div>
    </>
  );
}
