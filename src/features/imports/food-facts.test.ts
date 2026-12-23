// @vitest-environment node
import { expect, test } from "vitest";
import { ProductInput } from "@/domain/drafts";
import { aisleOf, foodGroupOf, newFood, placeOf } from "./food-facts";

test("aisle, kind and place come from the name", () => {
  const facts = (name: string) => [
    aisleOf(name),
    foodGroupOf(name),
    placeOf(name, aisleOf(name)),
  ];
  expect(facts("Chicken breast")).toEqual(["meat_fish", "poultry", "fridge"]);
  expect(facts("chicken broth")).toEqual(["canned", "other", "cupboard"]);
  expect(facts("Red bell pepper")).toEqual(["produce", "vegetable", "fridge"]);
  expect(facts("black pepper")).toEqual(["spices_sauces", "other", "cupboard"]);
  expect(facts("Yellow onions")).toEqual(["produce", "vegetable", "cupboard"]);
  expect(facts("Cheddar cheese")).toEqual(["dairy_eggs", "dairy", "fridge"]);
  expect(facts("green beans")).toEqual(["produce", "vegetable", "fridge"]);
  expect(facts("coconut milk")).toEqual(["canned", "other", "cupboard"]);
  expect(facts("Blueberries")).toEqual(["produce", "fruit", "fridge"]);
  expect(facts("dragon thing")).toEqual(["other", "other", "cupboard"]);
});

test("a new food is something the database accepts, with or without numbers", () => {
  const id = crypto.randomUUID();
  const plain = newFood({ id, name: " lime " });
  expect(ProductInput.parse(plain)).toMatchObject({
    name: "Lime",
    nutritionSource: "missing",
    per100g: null,
  });
  const per100g = {
    kcal: 120,
    proteinG: 22.5,
    carbsG: 0,
    fatG: 2.6,
    fiberG: 0,
    satFatG: null,
    sugarsG: null,
    sodiumMg: null,
  };
  const known = newFood({
    id,
    name: "chicken breast",
    generic: { fdcId: 1, per100g, measures: [] },
  });
  expect(ProductInput.parse(known)).toMatchObject({
    nutritionSource: "generic",
    nutritionRef: "fdc:1",
  });
  for (const name of ["Water", "kosher salt", "smoked paprika"])
    expect(ProductInput.parse(newFood({ id, name })).nutritionSource).toBe(
      "negligible",
    );
  expect(newFood({ id, name: "bell pepper" }).nutritionSource).toBe("missing");
  expect(newFood({ id, name: "hot water" }).neverBuy).toBe(true);
  expect(newFood({ id, name: "Water chestnuts" }).neverBuy).toBe(false);
});
