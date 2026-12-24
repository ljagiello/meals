"use client";

import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { inUnits, type ShownUnits } from "@/domain/recipe-units";
import { useSheet } from "@/features/kitchen/use-sheet";
import { Amount } from "@/features/recipes/amount";
import { amountLines, lineText } from "@/features/recipes/amounts";
import { Ingredient } from "@/features/recipes/recipe-editor-sheets";
import {
  changePart,
  closeLine,
  type FormIngredient,
  foodsFor,
  type RecipeForm,
} from "@/features/recipes/recipe-form";
import { foodsQuery } from "@/features/recipes/recipe-query";
import { Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";

/** The imported recipe as its page will show it. Only a line with an open question can be tapped. */
export function FinishedRecipe({
  form,
  onChange,
  note,
  units,
}: {
  form: RecipeForm;
  onChange: (next: RecipeForm) => void;
  note: ReactNode;
  /** null = as written, to compare it with the photo or the page. */
  units: ShownUnits;
}) {
  const { data: saved = [] } = useQuery(foodsQuery);
  const foods = foodsFor(saved, form);
  const sheet = useSheet<FormIngredient>();
  const all = form.components.flatMap((part) => part.ingredients);
  // Questions stand first, and an answered line keeps its place.
  const [asked] = useState(
    () => new Set(all.flatMap(({ key, question }) => (question ? [key] : []))),
  );
  const lines = amountLines(form.components, null).toSorted(
    (a, b) => Number(asked.has(b.key ?? "")) - Number(asked.has(a.key ?? "")),
  );
  const part = form.components.find(({ ingredients }) =>
    ingredients.some(({ key }) => key === sheet.about?.key),
  );
  const line = part?.ingredients.find(({ key }) => key === sheet.about?.key);
  const close = () => {
    sheet.close();
    if (!sheet.about) return;
    const next = closeLine(form, sheet.about, foods);
    if (next !== form) onChange(next);
  };
  const minutes = form.totalMinutes;
  return (
    <>
      <div className="pl-axis">
        <h1>{form.title}</h1>
        <p className="pt-1.5 text-soft">
          {note}
          <span className="block">
            {minutes
              ? `${minutes} minutes, for ${form.servings}`
              : `For ${form.servings}`}
          </span>
        </p>
      </div>
      <section className="section" aria-label="Ingredients">
        {lines.map((one) => {
          const { amount, name } = lineText(one, units);
          const isTwice = lines.some(
            (other) => other !== one && other.name === one.name,
          );
          const open = one.question && all.find(({ key }) => key === one.key);
          return (
            <Row
              key={one.key}
              left={<Amount>{amount}</Amount>}
              note={isTwice ? one.part : undefined}
              action={one.question ?? undefined}
              onClick={open ? () => sheet.show(open) : undefined}
            >
              {name}
            </Row>
          );
        })}
      </section>
      {form.steps.length > 0 ? (
        <section className="section" aria-label="Steps">
          {form.steps.map(({ key, text }, i) => (
            <Row key={key} left={i + 1}>
              {inUnits(text, units)}
            </Row>
          ))}
        </section>
      ) : null}
      <Sheet open={sheet.open} onClose={close} title={line?.food.name ?? ""}>
        {part && line ? (
          <Ingredient
            key={line.key}
            item={line}
            foods={foods}
            onAnswer={sheet.close}
            onChange={(next) => {
              if (!next) sheet.close();
              onChange(
                changePart(form, part.id, (old) => ({
                  ...old,
                  ingredients: old.ingredients.flatMap((one) =>
                    one.key !== line.key ? [one] : next ? [next] : [],
                  ),
                })),
              );
            }}
          />
        ) : null}
      </Sheet>
    </>
  );
}
