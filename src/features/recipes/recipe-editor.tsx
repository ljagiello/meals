"use client";

import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { AddField } from "@/ui/field";
import { Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { Amount } from "./amount";
import {
  lineAmount,
  lineText,
  minutesIn,
  parseLine,
  startOfName,
} from "./amounts";
import { About, Ingredient, Part, Step } from "./recipe-editor-sheets";
import {
  addLine,
  changePart,
  type FormFood,
  type FormIngredient,
  type FormPart,
  foodsFor,
  foodsLike,
  type RecipeForm,
  stepsFollow,
} from "./recipe-form";
import { foodsQuery } from "./recipe-query";
import { useWhileShown } from "./use-while-shown";

type Open =
  | { what: "about" }
  | { what: "part"; id: string }
  | { what: "line"; part: string; key: string; before: FormIngredient }
  | { what: "step"; key: string };

/**
 * The finished recipe, where a tap on a line changes it. It saves nothing: the page around it has the way back and the Save
 * button, and turns the form into the arguments of a save with toRecipe().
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
    // Not while typing: "6" on the way to "600" is no amount.
    const next = stepsFollow(form, open.before);
    // Only looking at a line changes nothing.
    if (next !== form) onChange(next);
  };
  const setPart = (id: string, change: (part: FormPart) => FormPart) =>
    onChange(changePart(form, id, change));
  const hasParts = form.components.length > 1;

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
  const addStep = (text: string) =>
    onChange({
      ...form,
      steps: [
        ...form.steps,
        {
          key: crypto.randomUUID(),
          title: null,
          text: text.slice(0, 2000),
          minutes: minutesIn(text),
        },
      ],
    });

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
      ? "One part"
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
        <button
          type="button"
          className="link"
          onClick={() => setOpen({ what: "about" })}
        >
          {[
            form.totalMinutes ? `${form.totalMinutes} minutes` : "Minutes",
            `for ${form.servings}`,
            form.slots.join(" or "),
          ].join(", ")}
        </button>
      </div>
      {form.components.map((one) => (
        <section key={one.id} className="section" aria-label="Ingredients">
          {hasParts ? (
            <Row
              strong
              action="Change"
              onClick={() => setOpen({ what: "part", id: one.id })}
            >
              {one.name || "One part"}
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
            onAdd={(text) =>
              setPart(one.id, (old) => addLine(old, parseLine(text), foods))
            }
          />
        </section>
      ))}
      {form.components.length < 5 ? (
        <div className="pl-axis">
          <button type="button" className="link" onClick={addPart}>
            {hasParts ? "Another part" : "Something served beside it"}
          </button>
        </div>
      ) : null}
      <section className="section" aria-label="Steps">
        {form.steps.map(({ key, text }, i) => (
          <Row
            key={key}
            wrap
            left={i + 1}
            onClick={() => setOpen({ what: "step", key })}
          >
            {text}
          </Row>
        ))}
        <AddField
          label="Add a step"
          placeholder="Add a step"
          onSubmit={addStep}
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
  const { amount, name } = lineText(line);
  return (
    <Row
      wrap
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
  onAdd,
}: {
  foods: FormFood[];
  onAdd: (text: string) => void;
}) {
  const [text, setText] = useState("");
  // A new field after a tap on a suggestion: the shared field empties itself only when it is sent.
  const [turn, setTurn] = useState(0);
  const typed = parseLine(text);
  const amount = lineAmount({ ...typed, grams: null, factor: 1 });
  return (
    <>
      <AddField
        key={turn}
        label="Add an ingredient"
        placeholder={turn > 0 ? "Add another" : "Add 200 g rice"}
        onText={setText}
        onSubmit={onAdd}
      />
      {foodsLike(foods, typed.name).map((food) => (
        <Row
          key={food.id}
          left={<Amount>{amount}</Amount>}
          action="Add"
          onClick={() => {
            onAdd(`${text.slice(0, startOfName(text))}${food.name}`);
            setText("");
            setTurn(turn + 1);
          }}
        >
          {food.name}
        </Row>
      ))}
    </>
  );
}
