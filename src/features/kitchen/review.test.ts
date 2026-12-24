import { describe, expect, test } from "vitest";
import {
  type LabelDraft,
  type Per100g,
  SaveImportInput,
} from "@/domain/drafts";
import { newFood } from "@/features/imports/food-facts";
import { FoundItem } from "@/features/imports/stored-draft";
import type { SavedFood } from "./foods";
import {
  type Answer,
  askAboutMisfits,
  choicesOf,
  type Found,
  firstAnswer,
  morePacks,
  named,
  notSavedText,
  questionOf,
  questionText,
  reviewInput,
  reviewOrder,
  tapped,
  wordsOf,
} from "./review";
import { THERE } from "./stock";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const saved = (n: number, name: string, over: Partial<SavedFood> = {}) => ({
  id: uuid(n),
  name,
  aisle: "dairy_eggs",
  foodGroup: "other",
  packG: null,
  pieceG: null,
  densityGPerMl: null,
  location: "fridge" as const,
  aliases: [],
  barcode: null,
  source: "generic" as const,
  per100g: null,
  ...over,
});
const FOODS: SavedFood[] = [
  saved(1, "Cream cheese"),
  saved(2, "Mozzarella", { location: "freezer" }),
  saved(3, "Eggs", { source: "manual" }),
];
const NUMBERS: Per100g = {
  kcal: 100,
  proteinG: 10,
  carbsG: 10,
  fatG: 2,
  fiberG: null,
  satFatG: null,
  sugarsG: null,
  sodiumMg: null,
};
const LABEL: LabelDraft = {
  labelFormat: "us",
  basis: "per_100g",
  servingSize: null,
  servingUnit: "none",
  servingText: null,
  nutritionFor: "as_sold",
  nutrients: [],
  otherColumn: { basis: "none", nutrients: [] },
};

type Over = Partial<Omit<Found, "draft">> & { draft?: Partial<Found["draft"]> };
const DRAFT = {
  photoNumbers: [1],
  brand: null,
  packaged: true,
  aisle: "dairy_eggs",
  location: "fridge",
  count: null,
  countOf: "pack",
  level: "unknown",
  packSize: null,
  packUnit: "none",
  barcode: null,
  label: [],
  doubt: "none",
};
const found = (
  name: string,
  { draft, seenCounts = [null], ...over }: Over = {},
): Found =>
  FoundItem.parse({
    draft: { ...DRAFT, name, ...draft },
    match: { kind: "new", product: newFood({ id: uuid(100), name }) },
    alternatives: [],
    nutrition: { from: "missing", refName: null, per100g: null },
    location: "fridge",
    suggested: null,
    amount: THERE,
    needsCheck: false,
    isStaple: false,
    needsLook: false,
    include: true,
    seenCounts,
    ...over,
  });
const known = (n: number, name: string): Over => ({
  match: { kind: "existing", productId: uuid(n), name, how: "name" },
});
const unsure: Over = { needsLook: true, include: false };
const ids = [uuid(200), uuid(201), uuid(202)];
const save = (items: Found[], answers: Answer[], foods = FOODS) =>
  SaveImportInput.parse(reviewInput(items, answers, foods, ids));
const answer = (item: Found, over: Partial<Answer> = {}): Answer => ({
  ...firstAnswer(item),
  ...over,
});

describe("what is asked", () => {
  const cheese = found("cheese", { ...unsure, draft: { doubt: "identity" } });
  const eggs = found("eggs", {
    ...known(3, "Eggs"),
    suggested: { ...THERE, amount: 10, unit: "piece" },
  });
  const twice = found("milk", { draft: { doubt: "same_item_twice" } });

  test("one question per food", () => {
    const ask = (item: Found, over?: Partial<Answer>) => {
      const question = questionOf(item, answer(item, over));
      return question && questionText(item, question, FOODS);
    };
    expect(ask(cheese)).toBe("Which one?");
    expect(ask(eggs)).toBe("10 left?");
    expect(ask(eggs, { looked: true })).toBeNull();
    expect(ask(twice)).toBe("Seen twice");
    expect(ask(found("spinach"))).toBeNull();
    const half = { suggested: { ...THERE, level: "half" as const } };
    expect(ask(found("milk", half))).toBe("Half left?");
  });
  test("an amount has the words of the food: never a bare number that could mean anything", () => {
    const three = { ...THERE, amount: 3, unit: "pack" as const };
    const beans = found("canned black beans", {
      suggested: three,
      match: {
        kind: "new",
        product: newFood({
          id: uuid(100),
          name: "Canned black beans",
          aisle: "canned",
          packG: 425,
        }),
      },
    });
    const milk = found("milk", {
      ...known(8, "Milk"),
      suggested: three,
    });
    const foods = [
      ...FOODS,
      saved(8, "Milk", { packG: 1950, densityGPerMl: 1.03 }),
    ];
    const say = (item: Found, amount = three) => {
      const { what } = firstAnswer(item);
      if (!what) throw new Error("nobody knows what it is");
      const words = wordsOf(item, what, amount, foods);
      return [
        questionText(item, "amount", foods),
        `${words.amount} ${words.name}`.trim(),
      ];
    };
    expect(say(beans)).toEqual(["3 cans left?", "3 cans Black beans"]);
    expect(say(milk)).toEqual(["1½ gal left?", "1½ gal Milk"]);
    const kimchi = found("kimchi", { suggested: three });
    expect(say(kimchi)).toEqual(["3 packs left?", "3 packs Kimchi"]);
    // Nobody said how much: what is known from before stays, so no number is shown.
    expect(wordsOf(milk, { kind: "new", name: "Milk" }, THERE, foods)).toEqual({
      amount: "",
      name: "Milk",
    });
    expect(
      wordsOf(
        eggs,
        { kind: "new", name: "Lemons" },
        { ...THERE, amount: 1, unit: "piece" },
        [],
      ),
    ).toEqual({ amount: "1", name: "Lemon" });
  });
  test("one closed pack is no question: it is there", () => {
    const one = { ...THERE, amount: 1, unit: "pack" as const };
    const milk = found("milk", { suggested: one });
    expect(questionOf(milk, answer(milk))).toBeNull();
  });
  test("unsure, questions, new, known", () => {
    const items = [
      found("spinach", known(9, "Spinach")),
      found("kimchi"),
      eggs,
      cheese,
    ];
    expect(reviewOrder(items)).toEqual([3, 2, 1, 0]);
  });
  test("more than one pack adds the counts only if every photo gave one", () => {
    expect(morePacks({ ...twice, seenCounts: [1, 2] })).toMatchObject({
      amount: 3,
      unit: "pack",
    });
    expect(morePacks({ ...twice, seenCounts: [2, null] })).toEqual(THERE);
  });
  test("a wrong tap is mended by tapping again", () => {
    const spinach = found("spinach");
    const off = tapped(spinach, answer(spinach));
    expect(off.include).toBe(false);
    expect(tapped(spinach, off)).toEqual(answer(spinach));

    const what = { kind: "saved", id: uuid(2), name: "Mozzarella" } as const;
    const picked = answer(cheese, { what, include: true, looked: true });
    expect(tapped(cheese, picked)).toEqual(answer(cheese));

    const counted = answer(eggs, { amount: THERE, looked: true });
    const none = tapped(eggs, counted);
    expect(none.include).toBe(false);
    expect(questionOf(eggs, tapped(eggs, none))).toBe("amount");
  });
  test("typed words find a saved food", () => {
    expect(named("cream cheese", FOODS)).toMatchObject({ kind: "saved" });
    expect(named("feta", FOODS)).toEqual({ kind: "new", name: "Feta" });
  });
});

describe("a label that does not fit the matched food", () => {
  // Round numbers. The saved food has 10 g protein, 10 g carbs and 5 g fat.
  const yogurt = saved(5, "Greek yogurt", {
    per100g: { proteinG: 10, carbsG: 10, fatG: 5 },
  });
  const known = { kind: "saved", id: yogurt.id, name: yogurt.name } as const;
  const label = (
    numbers: Partial<Per100g>,
    how: "name" | "alias" = "name",
    name = "greek yogurt",
  ) =>
    found(name, {
      match: { kind: "existing", productId: yogurt.id, name: yogurt.name, how },
      nutrition: {
        from: "label",
        refName: null,
        per100g: { ...NUMBERS, proteinG: 10, carbsG: 10, fatG: 5, ...numbers },
      },
    });
  const review = (item: Found, food: SavedFood = yogurt) =>
    askAboutMisfits([item], [food])[0] ?? item;
  const asks = (item: Found, food?: SavedFood) => {
    const seen = review(item, food);
    return questionOf(seen, firstAnswer(seen)) === "which";
  };

  test("up to the limit it is another kind of the same food, and its numbers are taken over", () => {
    for (const near of [{ proteinG: 20 }, { carbsG: 30 }, { fatG: 25 }]) {
      const item = review(label(near));
      expect(asks(label(near))).toBe(false);
      expect(save([item], [answer(item)], [yogurt]).nutrition).toMatchObject([
        { productId: yogurt.id, per100g: near },
      ]);
    }
  });

  test("beyond the limit it asks, and saves nothing until somebody answers", () => {
    for (const far of [{ proteinG: 20.1 }, { carbsG: 30.1 }, { fatG: 25.1 }]) {
      const item = review(label(far));
      expect(asks(label(far))).toBe(true);
      const result = save([item], [answer(item)], [yogurt]);
      expect([result.nutrition, result.stock]).toEqual([[], []]);
    }
  });

  test("no question when there is nothing to compare, or nothing would be replaced", () => {
    const far = label({ proteinG: 80 });
    const empty = { ...yogurt, source: "missing", per100g: null } as const;
    expect(asks(far, empty)).toBe(false);
    expect(asks(far, { ...yogurt, source: "manual" })).toBe(false);
  });

  test("the known food keeps its numbers, also when it is the answer", () => {
    const item = review(label({ proteinG: 80 }));
    const result = save([item], [answer(item, { what: known })], [yogurt]);
    expect(result.nutrition).toEqual([]);
    expect(result.stock).toMatchObject([{ productId: yogurt.id }]);
    // The same goes for a saved food that is picked for an unsure one.
    const guess = found("yogurt", {
      ...unsure,
      nutrition: label({ proteinG: 80 }).nutrition,
    });
    expect(
      save([guess], [answer(guess, { what: known })], [yogurt]).nutrition,
    ).toEqual([]);
  });

  test("the answers are the known food and the new one, but never two foods with one name", () => {
    const powder = review(label({ proteinG: 80 }, "alias", "whey powder"));
    expect(choicesOf(powder, [yogurt])).toEqual([
      known,
      { kind: "new", name: "Whey powder" },
    ]);
    const sameName = review(label({ proteinG: 80 }));
    expect(choicesOf(sameName, [yogurt])).toEqual([known]);
  });

  test("a new food gets the label, and the known one keeps its name in later scans", () => {
    const what = { kind: "new", name: "Whey powder" } as const;
    const item = review(label({ proteinG: 80 }));
    const result = save([item], [answer(item, { what })], [yogurt]);
    expect(result.products).toMatchObject([
      { id: ids[0], name: "Whey powder", nutritionSource: "label" },
    ]);
    expect(result.nutrition).toEqual([]);
    expect(result.aliases).toEqual([]);
    // A name that was learned wrongly moves on to the right food.
    const learned = review(label({ proteinG: 80 }, "alias", "whey powder"));
    expect(
      save([learned], [answer(learned, { what })], [yogurt]).aliases,
    ).toEqual([{ alias: "whey powder", productId: ids[0] }]);
  });
});

describe("what Save says it left out", () => {
  const text = (...names: string[]) => {
    const items = names.map((name) => found(name, unsure));
    return notSavedText(items, items.map(firstAnswer));
  };
  test("two names, then the number of the others", () => {
    expect(text("cheese")).toBe("Cheese not saved");
    expect(text("cheese", "Greek yogurt")).toBe(
      "Cheese and Greek yogurt not saved",
    );
    expect(text("cheese", "Greek yogurt", "ham")).toBe(
      "Cheese, Greek yogurt and 1 more not saved",
    );
    expect(text("cheese", "Greek yogurt", "ham", "jam", "dip")).toBe(
      "Cheese, Greek yogurt and 3 more not saved",
    );
    expect(text("cheese", "cheese")).toBe("Cheese not saved");
  });
  test("long names give way, none is cut", () => {
    const long = "Shredded low-moisture part-skim cheese";
    expect(text(long, `${long} sticks`, "ham")).toBe(
      `${long} and 2 more not saved`,
    );
    expect(text(long.repeat(2))).toBe("1 food not saved");
    expect(text(long.repeat(2), long)).toBe("2 foods not saved");
  });
  test("only what was left open: not what somebody answered or did not want", () => {
    const items = [found("cheese", unsure), found("ham"), found("jam")];
    const [cheese, ham, jam] = items.map(firstAnswer) as [
      Answer,
      Answer,
      Answer,
    ];
    const unwanted = { ...jam, include: false };
    const what = { kind: "new" as const, name: "Gouda" };
    expect(notSavedText(items, [cheese, ham, unwanted])).toBe(
      "Cheese not saved",
    );
    expect(notSavedText(items, [{ ...cheese, what }, ham, unwanted])).toBe(
      null,
    );
  });
});

describe("what is saved", () => {
  test("an unsure food nobody answered is not saved, an unticked one neither", () => {
    const cheese = found("cheese", unsure);
    const milk = found("milk");
    const result = save(
      [cheese, milk],
      [answer(cheese), answer(milk, { include: false })],
    );
    expect(result.products).toEqual([]);
    expect(result.stock).toEqual([]);
  });

  test("a food is there, without an amount, until somebody taps the number", () => {
    const eggs = found("eggs", {
      ...known(3, "Eggs"),
      suggested: { ...THERE, amount: 10, unit: "piece" },
    });
    expect(save([eggs], [answer(eggs)]).stock).toEqual([
      {
        productId: uuid(3),
        location: "fridge",
        amount: THERE,
        needsCheck: false,
        isStaple: null,
      },
    ]);
  });

  test("a new food from a crowded shelf starts as a question, unless it was looked at here", () => {
    const jar = found("jar", { needsCheck: true });
    const result = (looked: boolean) =>
      save([jar], [answer(jar, { looked })]).stock[0]?.needsCheck;
    expect(result(false)).toBe(true);
    expect(result(true)).toBe(false);
  });

  test("the name that was read is learned, but not when it was a guess", () => {
    const is = { kind: "saved", id: uuid(1), name: "Cream cheese" } as const;
    const similar = found("soft cheese", {
      ...unsure,
      draft: { brand: "Kiri" },
    });
    const guess = found("cheese", { ...unsure, draft: { doubt: "identity" } });
    const result = save(
      [similar, guess],
      [answer(similar, { what: is }), answer(guess, { what: is })],
    );
    expect(result.aliases).toEqual([
      { alias: "kiri soft cheese", productId: uuid(1) },
    ]);
    expect(result.products).toEqual([]);
  });

  test("a changed name keeps the label but not numbers that were looked up", () => {
    const product = newFood({
      id: uuid(100),
      name: "Cheese",
      nutrition: { source: "database", ref: null, per100g: NUMBERS },
    });
    const looked = found("cheese", {
      match: { kind: "new", product },
      nutrition: { from: "database", refName: null, per100g: NUMBERS },
    });
    const what = { kind: "new", name: "Halloumi" } as const;
    const result = save([looked], [answer(looked, { what })]);
    expect(result.products[0]).toMatchObject({
      id: uuid(100),
      name: "Halloumi",
      nutritionSource: "missing",
    });
    expect(save([looked], [answer(looked)]).products[0]?.nutritionSource).toBe(
      "database",
    );
    const label = found("cheese", {
      ...looked,
      nutrition: { from: "label", refName: null, per100g: NUMBERS },
    });
    expect(
      save([label], [answer(label, { what })]).products[0]?.nutritionSource,
    ).toBe("label");
  });

  test("a label in the photo improves a saved food, but never numbers somebody typed", () => {
    const labelled = (n: number, name: string) =>
      found(name, {
        ...known(n, name),
        draft: { label: [LABEL] },
        nutrition: { from: "label", refName: null, per100g: NUMBERS },
      });
    const items = [labelled(1, "Cream cheese"), labelled(3, "Eggs")];
    const result = save(
      items,
      items.map((item) => answer(item)),
    );
    expect(result.nutrition.map((n) => n.productId)).toEqual([uuid(1)]);
  });

  test("two new foods with the same name become one", () => {
    const a = found("feta");
    const b = found("cheese", {
      ...unsure,
      match: {
        kind: "new",
        product: newFood({ id: uuid(101), name: "Cheese" }),
      },
    });
    const result = save(
      [a, b],
      [answer(a), answer(b, { what: { kind: "new", name: "Feta" } })],
    );
    expect(result.products).toHaveLength(1);
    expect(result.stock.map((s) => s.productId)).toEqual([
      uuid(100),
      uuid(100),
    ]);
  });

  test("a food the other phone saved meanwhile is not created again", () => {
    const barcode = "0123456789012";
    const product = newFood({ id: uuid(100), name: "Kefir", barcode });
    const kefir = found("kefir", { match: { kind: "new", product } });
    const result = save(
      [kefir],
      [answer(kefir)],
      [...FOODS, saved(7, "Kefir", { barcode })],
    );
    expect(result.products).toEqual([]);
    expect(result.stock[0]?.productId).toBe(uuid(7));
  });

  test("a food that is kept elsewhere goes there if the photo does not show the place", () => {
    const what = { kind: "saved", id: uuid(2), name: "Mozzarella" } as const;
    const place = (location: "fridge" | "unknown") => {
      const cheese = found("cheese", { ...unsure, draft: { location } });
      return save([cheese], [answer(cheese, { what })]).stock[0]?.location;
    };
    expect(place("unknown")).toBe("freezer");
    expect(place("fridge")).toBe("fridge");
  });
});
