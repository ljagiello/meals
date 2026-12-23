"use client";

import { useMutation } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type ReactNode, useRef, useState } from "react";
import {
  NUTRIENTS,
  type Nutrient,
  type ProductDraft,
  type ProductDraftField,
  type SaveImportInput,
} from "@/domain/drafts";
import { productJson } from "@/domain/rpc";
import { ImportPhoto } from "@/features/kitchen/import-photo";
import { useSheet } from "@/features/kitchen/use-sheet";
import { useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { End, Page } from "@/ui/page";
import { CheckRow, Choices, Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { useToast } from "@/ui/toast";
import { parsePrintedNumber } from "./ai/checks";
import { CancelReview } from "./cancel-review";
import {
  addLabel,
  confirmField,
  type LabelForm,
  missingInLabel,
  NUTRIENT_NAMES,
  openFields,
  rowsOf,
  saysDrained,
  setNutrient,
  setProduct,
  tableOf,
} from "./label-form";
import { discardImport, SAVED_BEFORE, saveReview } from "./save-review";
import type { ImportState } from "./use-import";
import { useOneByOne } from "./use-one-by-one";

const isNutrient = (field: ProductDraftField): field is Nutrient =>
  NUTRIENTS.some((nutrient) => nutrient === field);

/** The numbers exactly as printed, below the photo. `typed` = the photo could not be read, somebody types the label in. */
export function LabelReviewScreen({
  about,
  labels,
  sample = null,
  typed = false,
}: {
  about: ImportState;
  labels: LabelForm[];
  /** Set when nothing of this was really read. */
  sample?: string | null;
  typed?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const save = useMutation({
    mutationKey: ["kitchen"],
    scope: { id: "kitchen" },
    mutationFn: async (forms: LabelForm[]) => {
      const input: SaveImportInput = {
        products: [],
        nutrition: [],
        aliases: [],
        recipes: [],
        stock: [],
      };
      for (const form of forms) addLabel(input, form);
      if (!typed) return saveReview(about.id, input);
      // A failed import has nothing to save. The food is saved by itself, and the import is thrown away.
      for (const product of input.products) {
        const { error } = await createClient().rpc("save_product", {
          p: productJson(product),
        });
        if (error) throw error;
      }
      await discardImport(about.id);
      return true;
    },
    onSuccess: (isMine, forms) => {
      if (!isMine) toast({ text: SAVED_BEFORE });
      const [only] = forms;
      router.replace(
        (forms.length === 1 && only
          ? `/home/${only.existing?.id ?? only.newId}`
          : "/home") as Route,
      );
    },
    onError: (error) => toast({ text: failureText(error) }),
    onSettled: useSettle("kitchen"),
  });
  const { item, isLast, place, done, skip } = useOneByOne(labels, save.mutate);
  if (!item) return null;
  return (
    <OneLabel
      key={item.newId}
      about={about}
      label={item}
      sample={sample}
      typed={typed}
      place={place}
      button={isLast ? "Save" : "Next label"}
      isSaving={save.isPending || save.isSuccess}
      onDone={done}
      onSkip={skip}
    />
  );
}

function OneLabel({
  about,
  label,
  sample,
  typed,
  place,
  button,
  isSaving,
  onDone,
  onSkip,
}: {
  about: ImportState;
  label: LabelForm;
  sample: string | null;
  /** Nothing was read: the name comes first. */
  typed: boolean;
  place: string | null;
  button: string;
  isSaving: boolean;
  onDone: (form: LabelForm) => void;
  onSkip?: () => void;
}) {
  const [form, setForm] = useState(label);
  // They keep their place while they are answered.
  const [first] = useState(form.toCheck);
  const open = openFields(form);
  const doubtful = useRef<HTMLElement>(null);
  const photo = useSheet<string>();
  const which = useSheet<true>();
  const { product, existing } = form;
  const missing = missingInLabel(form);
  const photos = label.photoNumbers.length
    ? label.photoNumbers.flatMap((n) => about.photoIds[n - 1] ?? [])
    : about.photoIds;

  const field = (name: ProductDraftField) => (
    <Field
      key={name}
      name={name}
      form={form}
      isOpen={open.includes(name)}
      onChange={setForm}
    />
  );
  const rest = (names: ProductDraftField[]) =>
    names.filter((name) => !first.includes(name)).map(field);
  const theFood = existing ? null : (
    <section className="section" aria-label="The food">
      {rest(["name", "brand", "netAmount"])}
      {saysDrained(form) ? rest(["drainedAmount"]) : null}
      {product.piecesPerPack === null ? null : rest(["piecesPerPack"])}
      {product.barcode === null ? null : rest(["barcode"])}
    </section>
  );
  return (
    <Page>
      <div className="bar">
        <CancelReview importId={about.id} backTo="/home" />
        {place ? <span className="small">{place}</span> : null}
      </div>
      {photos.length > 0 ? (
        <div className="sticky top-0 z-1 bg-ground pb-3">
          <div className="flex snap-x snap-mandatory gap-2 overflow-x-auto">
            {photos.map((id) => (
              <button
                key={id}
                type="button"
                className={`shrink-0 snap-center ${photos.length > 1 ? "w-11/12" : "w-full"}`}
                onClick={() => photo.show(id)}
              >
                <ImportPhoto
                  id={id}
                  size="full"
                  alt="The label"
                  className="h-[190px] w-full rounded-[14px] object-cover"
                />
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="pl-axis">
        <h1>{existing?.name ?? (product.name || "New food")}</h1>
        {sample ? <p className="small">{sample}</p> : null}
      </div>
      {form.similar.length > 0 ? (
        <Row action="Change" onClick={() => which.show(true)}>
          {existing ? "A food you have" : "A new food"}
        </Row>
      ) : null}
      {first.length > 0 ? (
        <section ref={doubtful} aria-label="Look at these first">
          {first.map(field)}
        </section>
      ) : null}
      {typed ? theFood : null}
      <section className="section" aria-label="Numbers on the label">
        {rest(["basis"])}
        {product.basis === "per_serving" ? rest(["servingSize"]) : null}
        {rest(tableOf(form))}
        {product.labelFormat === "eu" &&
        !product.nutrients.some((row) => row.nutrient === "fiber") ? (
          <Row dim>Fiber not stated</Row>
        ) : null}
        {product.nutritionFor === "as_sold" ? null : (
          <Row dim>
            {product.nutritionFor === "drained"
              ? "For the drained food"
              : "For the food as prepared"}
          </Row>
        )}
      </section>
      {typed ? null : theFood}
      {onSkip ? (
        <div className="section pl-axis">
          <button
            type="button"
            className="link"
            disabled={isSaving}
            onClick={onSkip}
          >
            Leave this one out
          </button>
        </div>
      ) : null}
      <End>
        {open.length > 0 ? (
          <button
            type="button"
            className="main"
            onClick={() => {
              const input = doubtful.current?.querySelector<HTMLElement>(
                "[data-open] input, [data-open] select",
              );
              input?.scrollIntoView({ block: "center" });
              input?.focus({ preventScroll: true });
            }}
          >
            Check {open.length} first
          </button>
        ) : (
          <button
            type="button"
            className="main"
            disabled={missing !== null || isSaving}
            onClick={() => onDone(form)}
          >
            {missing ?? (isSaving ? "Saving" : button)}
          </button>
        )}
      </End>

      <Sheet open={photo.open} onClose={photo.close} title="The label">
        <ImportPhoto
          id={photo.about ?? ""}
          size="full"
          alt=""
          className="max-h-[70dvh] w-full rounded-[14px] object-contain"
        />
      </Sheet>
      <Sheet open={which.open} onClose={which.close} title="Which food is it?">
        <Choices label="Which food is it?">
          {[...form.similar, null].map((food) => (
            <CheckRow
              key={food?.id ?? "new"}
              role="radio"
              checked={existing?.id === food?.id}
              onToggle={() => {
                setForm({ ...form, existing: food });
                which.close();
              }}
            >
              {food?.name ?? "A new food"}
            </CheckRow>
          ))}
        </Choices>
      </Sheet>
    </Page>
  );
}

const BASIS: [ProductDraft["basis"], string][] = [
  ["per_100g", "For 100 g"],
  ["per_100ml", "For 100 ml"],
  ["per_serving", "For one serving"],
];

/** One line of the label. While it is open, "That's right" confirms it as it stands. */
function Field({
  name,
  form,
  isOpen,
  onChange,
}: {
  name: ProductDraftField;
  form: LabelForm;
  isOpen: boolean;
  onChange: (form: LabelForm) => void;
}) {
  const { product } = form;
  const packUnit =
    product.netUnit === "none"
      ? "g"
      : product.netUnit.replace("fl_oz", "fl oz");
  const change = (next: Partial<ProductDraft>) =>
    onChange(setProduct(form, next));
  const confirm = isOpen ? (
    <button
      type="button"
      className="link flex-none"
      onClick={() => onChange(confirmField(form, name))}
    >
      That’s right
    </button>
  ) : null;
  const line = (children: ReactNode, key?: string) => (
    <div key={key} className="row" data-open={isOpen || undefined}>
      {children}
      {confirm}
    </div>
  );
  if (isNutrient(name))
    return rowsOf(form, name).map(({ unit, amount, isLess }) =>
      line(
        <>
          <LabelNumber
            label={unit === "kJ" ? "Energy in kJ" : NUTRIENT_NAMES[name]}
            value={amount}
            unit={unit === "kcal" ? "" : unit}
            isLess={isLess}
            onChange={(value) => onChange(setNutrient(form, name, unit, value))}
          />
          <span className="what">
            {unit === "kJ" ? "Energy" : NUTRIENT_NAMES[name]}
          </span>
        </>,
        unit,
      ),
    );
  switch (name) {
    case "basis":
      return line(
        <>
          <span className="left" />
          <select
            className="h-11 flex-1 appearance-none text-accent"
            aria-label="What the numbers are for"
            value={product.basis}
            onChange={(event) => {
              const basis = BASIS.find(
                ([value]) => value === event.currentTarget.value,
              );
              if (basis) change({ basis: basis[0] });
            }}
          >
            {BASIS.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </>,
      );
    case "servingSize":
      return line(
        <>
          <LabelNumber
            label="Serving size"
            value={product.servingSize}
            unit={product.servingUnit === "ml" ? "ml" : "g"}
            onChange={(servingSize) =>
              change({
                servingSize,
                servingUnit: product.servingUnit === "ml" ? "ml" : "g",
              })
            }
          />
          <span className="what">{product.servingText ?? "One serving"}</span>
        </>,
      );
    case "netAmount":
      return line(
        <>
          <LabelNumber
            label="In the pack"
            value={product.netAmount}
            unit={packUnit}
            onChange={(netAmount) =>
              change({
                netAmount,
                netUnit: product.netUnit === "none" ? "g" : product.netUnit,
              })
            }
          />
          <span className="what">In the pack</span>
        </>,
      );
    case "drainedAmount":
      return line(
        <>
          <LabelNumber
            label="Drained weight"
            value={product.drainedAmount}
            unit={packUnit}
            onChange={(drainedAmount) => change({ drainedAmount })}
          />
          <span className="what">Drained weight</span>
        </>,
      );
    case "piecesPerPack":
      return line(
        <>
          <LabelNumber
            label="Pieces in the pack"
            value={product.piecesPerPack}
            unit=""
            onChange={(piecesPerPack) => change({ piecesPerPack })}
          />
          <span className="what">Pieces in the pack</span>
        </>,
      );
    case "name":
      return line(
        <LabelText
          label="Name"
          value={product.name}
          onChange={(text) => change({ name: text })}
        />,
      );
    case "brand":
      return line(
        <LabelText
          label="Brand"
          value={product.brand ?? ""}
          onChange={(text) => change({ brand: text || null })}
        />,
      );
    case "barcode":
      return line(
        <LabelText
          label="Code"
          value={product.barcode ?? ""}
          onChange={(text) => change({ barcode: text || null })}
        />,
      );
    default:
      return null;
  }
}

const LabelText = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
}) => (
  <label className="flex min-w-0 flex-1 items-center gap-(--gap)">
    <span className="left">{label}</span>
    <input
      className="h-11 min-w-0 flex-1 outline-0"
      autoComplete="off"
      enterKeyHint="done"
      maxLength={label === "Brand" ? 80 : 120}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  </label>
);

/**
 * A number as printed: "0" is an answer too. Like every number in the app, a tap empties the field and shows the old number behind
 * it, so a new number never lands next to the old one. Leaving it empty changes nothing.
 */
function LabelNumber({
  label,
  value,
  unit,
  isLess = false,
  onChange,
}: {
  label: string;
  value: number | null;
  unit: string;
  isLess?: boolean;
  onChange: (value: number | null) => void;
}) {
  /** null = nobody is typing. */
  const [text, setText] = useState<string | null>(null);
  const [before, setBefore] = useState(value);
  const shown = (number: number | null) =>
    number === null
      ? ""
      : `${isLess && number === value ? "<" : ""}${number} ${unit}`.trim();
  return (
    <input
      className="h-11 w-15 flex-none text-right text-accent tabular-nums"
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      aria-label={label}
      placeholder={shown(before) || "–"}
      value={text ?? shown(value)}
      onFocus={() => {
        setBefore(value);
        setText("");
      }}
      onBlur={() => setText(null)}
      onChange={(event) => {
        const next = event.currentTarget.value;
        setText(next);
        onChange(
          next.trim()
            ? parsePrintedNumber(next.replace(/^\s*[.,]/, "0."))
            : before,
        );
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}
