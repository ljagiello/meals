"use client";

import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { inUnits } from "@/domain/recipe-units";
import { useHousehold } from "@/lib/household";
import { Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { Amount } from "./amount";
import { lineAmount, lineText, parseLine, startOfName } from "./amounts";
import { About, Ingredient, Part, Step } from "./recipe-editor-sheets";
import {
  addLine,
  addStep,
  changePart,
  closeLine,
  type FormFood,
  type FormIngredient,
  type FormPart,
  foodsFor,
  foodsLike,
  givenName,
  questionIn,
  type RecipeForm,
} from "./recipe-form";
import { foodsQuery } from "./recipe-query";
import { TypedField } from "./typed-field";
import { useWhileShown } from "./use-while-shown";

type Open =
  | { what: "about" }
  | { what: "part"; id: string }
  | { what: "line"; part: string; key: string; before: FormIngredient }
  | { what: "step"; key: string };

/**
 * The finished recipe, where a tap on a line changes it. It saves nothing: the page around it has the way back and the Save
 * button. Both take in what still stands in a field with takeTyped(); toRecipe() makes the arguments of a save.
 */
export function RecipeEditor({
  value: form,
  onChange,
  note,
  asked,
}: {
  value: RecipeForm;
  onChange: (next: RecipeForm) => void;
  /** A small line under the title, such as "From a link, not saved yet". */
  note?: ReactNode;
  /** The key of a line whose question opens with the page. */
  asked?: string;
}) {
  const { data: saved = [] } = useQuery(foodsQuery);
  const foods = foodsFor(saved, form);
  // What the sheet is about stays while it slides away.
  const [open, setAbout] = useState<Open | null>(null);
  const [isOpen, setIsOpen] = useWhileShown(false);
  const setOpen = (next: Open) => {
    setAbout(next);
    setIsOpen(true);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: every time the page is shown, and not again while typing
  useEffect(() => {
    for (const { id, ingredients } of form.components)
      for (const line of ingredients)
        if (line.key === asked && line.question)
          setOpen({ what: "line", part: id, key: asked, before: line });
  }, []);
  const close = () => {
    setIsOpen(false);
    if (open?.what !== "line") return;
    const next = closeLine(form, open.before, foods);
    // Only looking at a line changes nothing.
    if (next !== form) onChange(next);
  };
  const setPart = (id: string, change: (part: FormPart) => FormPart) =>
    onChange(changePart(form, id, change));
  const hasParts = form.components.length > 1;
  const { recipeUnits } = useHousehold();
  /** The page of the recipe says "1 lb", and here stands "450 g", as somebody wrote it. Known from the start: no line moves while typing. */
  const [isOtherwise] = useState(() =>
    [
      ...form.components.flatMap(({ ingredients }) =>
        ingredients.map((item) =>
          lineAmount({ ...item, name: "", factor: 1 }, null),
        ),
      ),
      ...form.steps.map(({ text }) => text),
    ].some((text) => inUnits(text, recipeUnits) !== text),
  );

  const addPart = () => {
    const id = crypto.randomUUID();
    onChange({
      ...form,
      components: [
        ...form.components,
        {
          id,
          name: "",
          role: "mixed",
          cookedWeightG: null,
          ingredients: [],
          isAdded: true,
        },
      ],
    });
    setOpen({ what: "part", id });
  };
  const nameOf = (one: FormPart) =>
    one.name.trim() || givenName(form, form.components.indexOf(one));

  const part = form.components.find(
    ({ id }) =>
      (open?.what === "part" && open.id === id) ||
      (open?.what === "line" && open.part === id),
  );
  const line =
    open?.what === "line"
      ? part?.ingredients.find(({ key }) => key === open.key)
      : undefined;
  const stepAt =
    open?.what === "step"
      ? form.steps.findIndex(({ key }) => key === open.key)
      : -1;
  const step = form.steps[stepAt];
  const title =
    open?.what === "part"
      ? part && nameOf(part)
      : open?.what === "about"
        ? "This recipe"
        : (line?.food.name ?? (step ? `Step ${stepAt + 1}` : ""));

  return (
    <>
      <div className="pl-axis">
        <textarea
          rows={1}
          className="field-sizing-content block min-h-11 w-full resize-none py-1 font-bold text-title tracking-[-0.02em] outline-0"
          aria-label="Title"
          placeholder="Title"
          maxLength={160}
          value={form.title}
          onChange={(event) =>
            onChange({
              ...form,
              title: event.currentTarget.value.replace(/\n/g, " "),
            })
          }
        />
        {note ? <p className="text-soft">{note}</p> : null}
        {isOtherwise ? <p className="small">Amounts as written</p> : null}
        <button
          type="button"
          className="link"
          onClick={() => setOpen({ what: "about" })}
        >
          {[
            form.totalMinutes
              ? `${form.totalMinutes} minutes, for ${form.servings}`
              : `For ${form.servings}`,
            form.slots.join(" or "),
          ].join(", ")}
        </button>
      </div>
      {form.components.map((one, i) => (
        <section key={one.id} className="section" aria-label="Ingredients">
          {hasParts && (i > 0 || one.name.trim()) ? (
            <Row
              strong
              action="Change"
              onClick={() => setOpen({ what: "part", id: one.id })}
            >
              {nameOf(one)}
            </Row>
          ) : null}
          {one.ingredients.map((item) => (
            <IngredientRow
              key={item.key}
              item={item}
              onClick={() =>
                setOpen({
                  what: "line",
                  part: one.id,
                  key: item.key,
                  before: item,
                })
              }
            />
          ))}
          <AddIngredient
            foods={foods}
            text={one.typed}
            onText={(typed) => setPart(one.id, (old) => ({ ...old, typed }))}
            onAdd={(text) =>
              setPart(one.id, (old) => addLine(old, parseLine(text), foods))
            }
          />
        </section>
      ))}
      {form.components.length < 5 ? (
        <div className="pl-axis">
          <button type="button" className="link" onClick={addPart}>
            Add a side
          </button>
        </div>
      ) : null}
      <section className="section" aria-label="Steps">
        {form.steps.map(({ key, text }, i) => (
          <Row
            key={key}
            left={i + 1}
            onClick={() => setOpen({ what: "step", key })}
          >
            {text}
          </Row>
        ))}
        <TypedField
          label="Add a step"
          text={form.typed}
          onText={(typed) => onChange({ ...form, typed })}
          onSubmit={(text) => onChange(addStep(form, text))}
        />
      </section>

      <Sheet open={isOpen} onClose={close} title={title}>
        {open?.what === "about" ? (
          <About form={form} onChange={onChange} />
        ) : null}
        {open?.what === "part" && part ? (
          <Part
            part={part}
            onName={(name) => setPart(part.id, (old) => ({ ...old, name }))}
            onRemove={
              hasParts
                ? () => {
                    close();
                    onChange({
                      ...form,
                      components: form.components.filter((one) => one !== part),
                    });
                  }
                : undefined
            }
          />
        ) : null}
        {part && line ? (
          <Ingredient
            key={line.key}
            item={line}
            foods={foods}
            onAnswer={() => setIsOpen(false)}
            onChange={(next) => {
              if (!next) setIsOpen(false);
              setPart(part.id, (old) => ({
                ...old,
                ingredients: old.ingredients.flatMap((one) =>
                  one.key !== line.key ? [one] : next ? [next] : [],
                ),
              }));
            }}
          />
        ) : null}
        {step ? (
          <Step
            key={step.key}
            step={step}
            onChange={(next) => {
              if (!next) close();
              onChange({
                ...form,
                steps: form.steps.flatMap((one) =>
                  one !== step ? [one] : next ? [next] : [],
                ),
              });
            }}
            onUp={
              stepAt > 0
                ? () =>
                    onChange({
                      ...form,
                      steps: form.steps
                        .toSpliced(stepAt, 1)
                        .toSpliced(stepAt - 1, 0, step),
                    })
                : undefined
            }
          />
        ) : null}
      </Sheet>
    </>
  );
}

function IngredientRow({
  item,
  onClick,
}: {
  item: FormIngredient;
  onClick: () => void;
}) {
  const line = { ...item, name: item.food.name, part: "", factor: 1 };
  const { amount, name } = lineText(line, null);
  return (
    <Row
      left={<Amount>{amount}</Amount>}
      action={item.question ?? undefined}
      onClick={onClick}
    >
      {item.preparation ? `${name}, ${item.preparation}` : name}
    </Row>
  );
}

/** "200 g rice" in one go. Saved foods that fit stand below while typing; a tap takes one with the amount typed so far. */
function AddIngredient({
  foods,
  text = "",
  onText,
  onAdd,
}: {
  foods: FormFood[];
  text?: string;
  onText: (text: string) => void;
  onAdd: (text: string) => void;
}) {
  const typed = parseLine(text);
  const amount = lineAmount({ ...typed, grams: null, factor: 1 }, null);
  return (
    <>
      <TypedField
        label="Add an ingredient"
        text={text}
        question={questionIn}
        onText={onText}
        onSubmit={onAdd}
      />
      {foodsLike(foods, typed.name).map((food) => (
        <Row
          key={food.id}
          left={<Amount>{amount}</Amount>}
          action="Add"
          onClick={() =>
            onAdd(`${text.slice(0, startOfName(text))}${food.name}`)
          }
        >
          {food.name}
        </Row>
      ))}
    </>
  );
}
