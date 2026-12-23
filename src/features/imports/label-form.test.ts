// @vitest-environment node
import { describe, expect, test } from "vitest";
import { SaveImportInput } from "@/domain/drafts";
import { ImportDraft } from "./ai/read-photos";
import {
  addLabel,
  confirmField,
  emptyLabel,
  type LabelForm,
  labelForm,
  missingInLabel,
  openFields,
  setNutrient,
  setProduct,
  tableOf,
} from "./label-form";
import { SAMPLE_ANSWERS } from "./samples";

const [read] = ImportDraft.parse(SAMPLE_ANSWERS["read-label"]).products;
if (!read) throw new Error("No sample label");
const skyr = () =>
  labelForm({
    ...read,
    existing: null,
    similar: [],
    newId: crypto.randomUUID(),
  });
const saved = (form: LabelForm) => {
  const input: SaveImportInput = {
    products: [],
    nutrition: [],
    aliases: [],
    recipes: [],
    stock: [],
  };
  addLabel(input, form);
  return SaveImportInput.parse(input);
};

describe("fields to look at", () => {
  test("changing or confirming takes them away", () => {
    const form = skyr();
    // The model was unsure about the pack; code saw that "16 g" and 18 disagree.
    expect(form.toCheck).toEqual(["netAmount", "protein"]);
    const fixed = setNutrient(form, "protein", "g", 16);
    expect(fixed.toCheck).toEqual(["netAmount"]);
    expect(confirmField(fixed, "netAmount").toCheck).toEqual([]);
    expect(setProduct(fixed, { netAmount: 140 }).toCheck).toEqual([]);
  });
  test("the table stands in the order of the pack, the four main values always", () => {
    expect(tableOf(skyr())).toEqual([
      "energy",
      "fat",
      "saturated_fat",
      "sodium",
      "carbs",
      "fiber",
      "sugars",
      "protein",
    ]);
    expect(tableOf(emptyLabel())).toEqual([
      "energy",
      "fat",
      "carbs",
      "protein",
    ]);
  });
});

describe("the button says what is missing", () => {
  test("one thing after the other", () => {
    let form = emptyLabel();
    expect(missingInLabel(form)).toBe("Add a name");
    form = setProduct(form, { name: "Skyr" });
    expect(missingInLabel(form)).toBeNull(); // a food without numbers may be saved
    form = setNutrient(form, "protein", "g", 10);
    expect(missingInLabel(form)).toBe("Add calories");
    form = setNutrient(form, "energy", "kcal", 60);
    form = setNutrient(form, "carbs", "g", 4);
    form = setNutrient(form, "fat", "g", 0);
    expect(missingInLabel(form)).toBe("Add the serving size");
    form = setProduct(form, { servingSize: 100 });
    expect(missingInLabel(form)).toBeNull();
    expect(missingInLabel(setNutrient(form, "protein", "g", 102))).toBe(
      "Check protein",
    );
    // Each number alone is possible, but 100 g of food cannot hold 60 g and 50 g.
    form = setNutrient(form, "protein", "g", 60);
    form = setNutrient(form, "carbs", "g", 50);
    expect(missingInLabel(form)).toBe("Check the numbers");
  });
  test("for a food that exists, the numbers are the point", () => {
    const existing = { id: crypto.randomUUID(), name: "Skyr" };
    expect(missingInLabel({ ...emptyLabel(), existing })).toBe(
      "Add the numbers",
    );
  });
});

describe("a drained weight", () => {
  const drained = (netAmount: number, drainedAmount: number | null) =>
    labelForm({
      ...read,
      product: {
        ...read.product,
        nutritionFor: "drained",
        netAmount,
        drainedAmount,
        needsCheck: [],
      },
      existing: null,
      similar: [],
      newId: crypto.randomUUID(),
    });
  test("is looked at when it cannot be true or is missing", () => {
    expect(drained(400, 240).toCheck).not.toContain("drainedAmount");
    for (const amount of [4, 4000, null])
      expect(drained(400, amount).toCheck, `${amount}`).toContain(
        "drainedAmount",
      );
    expect(openFields(drained(400, 4))).toContain("drainedAmount");
    // It says how much of a pack counts, and the pack of a saved food stays as it is.
    const existing = { id: crypto.randomUUID(), name: "Beans" };
    expect(openFields({ ...drained(400, 4), existing })).not.toContain(
      "drainedAmount",
    );
  });
  test("a doubt of the model is shown, but only for such a label", () => {
    const doubted = (nutritionFor: "drained" | "as_sold") =>
      labelForm({
        ...read,
        product: {
          ...read.product,
          nutritionFor,
          netAmount: 400,
          drainedAmount: 240,
          needsCheck: ["drainedAmount"],
        },
        existing: null,
        similar: [],
        newId: crypto.randomUUID(),
      }).toCheck.includes("drainedAmount");
    expect([doubted("drained"), doubted("as_sold")]).toEqual([true, false]);
  });
});

describe("what the database does not take", () => {
  const good = () =>
    setNutrient(
      setProduct(skyr(), { nutritionFor: "drained", drainedAmount: 100 }),
      "protein",
      "g",
      15,
    );
  test("the button names the row", () => {
    expect(missingInLabel(good())).toBeNull();
    for (const [change, text] of [
      [{ piecesPerPack: 1_000_000 }, "Check the pieces in the pack"],
      [{ netAmount: 1e-9 }, "Check the pack size"],
      [{ netAmount: 10_000, netUnit: "kg" }, "Check the pack size"],
      [{ drainedAmount: 0.001 }, "Check the drained weight"],
      [{ drainedAmount: 151 }, "Check the drained weight"],
      [{ servingSize: 1_000_000 }, "Check the serving size"],
      [{ servingSize: 0.01 }, "Check the serving size"],
    ] as const)
      expect(
        missingInLabel(setProduct(good(), change)),
        JSON.stringify(change),
      ).toBe(text);
    expect(missingInLabel(setNutrient(good(), "sodium", "mg", 90_000))).toBe(
      "Check sodium",
    );
    expect(missingInLabel(setNutrient(good(), "energy", "kcal", 9000))).toBe(
      "Check calories",
    );
    // Without a table the pack still has to be possible.
    const typed = setProduct(emptyLabel(), { name: "Beans" });
    expect(missingInLabel(typed)).toBeNull();
    expect(missingInLabel(setProduct(typed, { netAmount: 1e9 }))).toBe(
      "Check the pack size",
    );
    // A saved food keeps its pack: only the numbers are taken.
    const existing = { id: crypto.randomUUID(), name: "Beans" };
    expect(
      missingInLabel({
        ...setProduct(good(), { piecesPerPack: 1_000_000 }),
        existing,
      }),
    ).toBeNull();
  });
  test("whatever stands in a field: when the button says Save, it can be saved", () => {
    const values = [-5, 0, 1e-9, 0.04, 1, 99, 5000, 999_999, 1e7, 1e300, null];
    let saves = 0;
    for (const existing of [null, { id: crypto.randomUUID(), name: "Beans" }])
      for (const field of [
        "servingSize",
        "netAmount",
        "drainedAmount",
        "piecesPerPack",
      ] as const)
        for (const nutritionFor of ["drained", "as_sold"] as const)
          for (const servingText of ["1/100 cup", "1000 cups", "2 pieces"])
            for (const value of values) {
              const form = {
                ...setProduct(good(), {
                  nutritionFor,
                  servingText,
                  [field]: value,
                }),
                existing,
              };
              if (missingInLabel(form) !== null) continue;
              saves++;
              expect(() => saved(form), `${field} ${value}`).not.toThrow();
            }
    expect(saves).toBeGreaterThan(100);
  });
});

describe("Save", () => {
  test("a new food per 100 g, with its pack and the label as printed", () => {
    const form = setNutrient(skyr(), "protein", "g", 15);
    const [food] = saved(form).products;
    expect(food).toMatchObject({
      name: "Natural skyr",
      brand: "Sample Dairy",
      nutritionSource: "label",
      per100g: { kcal: 66.67, proteinG: 10, carbsG: 4 },
      packG: 150,
      portionG: 150,
      measures: [], // "1 container" is no kitchen measure
    });
    expect(food?.labelAsPrinted?.servingSize).toBe(150);
  });
  test("a household measure, a drink, a drained can, pieces", () => {
    const cup = setProduct(skyr(), { servingText: "2/3 cup", servingSize: 55 });
    expect(saved(cup).products[0]?.measures).toEqual([
      { unit: "cup", grams: 82.5, source: "label" },
    ]);
    const drink = setProduct(skyr(), { basis: "per_100ml" });
    expect(saved(drink).products[0]?.densityGPerMl).toBe(1);
    const can = setProduct(skyr(), {
      nutritionFor: "drained",
      netAmount: 400,
      drainedAmount: 240,
    });
    expect(saved(can).products[0]?.usableFraction).toBe(0.6);
    // Numbers for the whole can: all of it counts, whatever the drained weight is.
    const whole = setProduct(can, { nutritionFor: "as_sold" });
    expect(saved(whole).products[0]?.usableFraction).toBe(1);
    const rolls = setProduct(skyr(), { netAmount: 480, piecesPerPack: 8 });
    expect(saved(rolls).products[0]?.pieceG).toBe(60);
  });
  test("a food that exists gets better numbers and is known next time", () => {
    const existing = { id: crypto.randomUUID(), name: "Skyr" };
    const input = saved({ ...skyr(), existing, similar: [existing] });
    expect(input.products).toEqual([]);
    expect(input.nutrition).toMatchObject([
      { productId: existing.id, source: "label", per100g: { proteinG: 12 } },
    ]);
    expect(input.aliases).toEqual([
      { alias: "sample dairy natural skyr", productId: existing.id },
    ]);
  });
});
