// Realistic cases + invariants. Run: node cases.ts
import assert from "node:assert/strict";
import type { Slot } from "../../src/domain/drafts.ts";
import {
  add,
  cookAmount,
  type Eater,
  gridSearch,
  type Macros,
  type MealSize,
  macrosOf,
  mealForSizing,
  type OtherMeal,
  type PlanComponent,
  portionFor,
  reweigh,
  SLOT_SHARE,
  scaleWholePlate,
  withSide,
} from "../../src/domain/portioning.ts";
import { BOOSTERS, DAY, planComponents, RECIPES } from "./sample.ts";

const M = (
  kcal: number,
  proteinG: number,
  carbsG: number,
  fatG: number,
): Macros => ({ kcal, proteinG, carbsG, fatG });
type Who = keyof typeof DAY;
const eater = (w: Who, others: [Slot, MealSize | null][]): Eater => ({
  id: w,
  mode: DAY[w].mode,
  day: DAY[w].day,
  otherMeals: others.map(([slot, macros]) => ({ slot, macros })),
});
const r = Math.round,
  f = (m: Macros): string =>
    `${r(m.kcal)} kcal ${r(m.proteinG)}P ${r(m.carbsG)}C ${r(m.fatG)}F`;
const totalOf = (cs: PlanComponent[], g: Record<string, number>): Macros =>
  cs.reduce((a, c) => add(a, macrosOf(c.per100g, g[c.id] ?? 0)), M(0, 0, 0, 0));
const plate = (cs: PlanComponent[], g: Record<string, number>): string =>
  cs.map((c) => `${c.name} ${g[c.id]}`).join(" + ");

function show(
  title: string,
  cs: PlanComponent[],
  eaters: Eater[],
  slot: Slot,
  alts: boolean,
): void {
  console.log(`\n### ${title}`);
  for (const c of cs)
    console.log(
      `  per 100 g cooked ${c.name}: ${f(c.per100g)}; recipe serving ${r(c.servingG)} g`,
    );
  for (const e of eaters) {
    const p = portionFor(cs, e, slot, BOOSTERS);
    console.log(
      `  ${e.id}: target ${r(p.target.kcalTarget)} kcal (min ${r(p.target.kcalMin)}, max ${Number.isFinite(p.target.kcalMax) ? r(p.target.kcalMax) : "none"}) ${r(p.target.proteinG)}P`,
    );
    console.log(
      `    B scale + shift : ${plate(cs, p.grams)} g = ${f(p.total)}  gap ${r(p.proteinGapG)} g  floor ${e.mode === "floor" ? (p.floorMet ? "met" : "NOT MET") : "-"}  [${p.notes.join("; ")}]`,
    );
    if (p.day.shortKcal > 0 && e.mode === "floor")
      console.log(
        `      WHOLE DAY: ${r(p.day.kcal)} kcal, ${r(p.day.shortKcal)} below the floor of ${e.day.kcalMin}: add food to another meal`,
      );
    for (const a of p.floorAdditions)
      console.log(
        `      added for floor: ${a.name} ${a.grams} g (${f(a.adds)})`,
      );
    for (const s of p.suggestions)
      console.log(
        `      suggest ${s.name} ${s.grams} g (+${r(s.adds.proteinG)}P +${r(s.adds.kcal)} kcal${s.lessOf ? `, take ${s.lessG} g off ${s.lessOf}` : ""}): ${s.closesGap ? "closes the gap" : `still ${r(p.proteinGapG - s.netProteinG)} g short`}`,
      );
    if (alts)
      for (const [n, g] of [
        ["A scale plate   ", scaleWholePlate(cs, e, slot)],
        ["C grid optimum  ", gridSearch(cs, e, slot)],
        ["D exact protein ", portionFor(cs, e, slot, [], true).grams],
      ] as const) {
        const t = totalOf(cs, g);
        console.log(
          `    ${n}: ${plate(cs, g)} g = ${f(t)}  protein ${r(t.proteinG - p.target.proteinG)} g vs target`,
        );
      }
  }
}
const cr = planComponents(RECIPES.chickenRice),
  st = planComponents(RECIPES.stew),
  pa = planComponents(RECIPES.pasta),
  so = planComponents(RECIPES.soup),
  eg = planComponents(RECIPES.eggsToast),
  yo = planComponents(RECIPES.yogurtBowl);
const WHO = ["adult1", "adult2", "teen"] as const;
const normalDay: Record<Who, [Slot, MealSize | null][]> = {
  adult1: [
    ["breakfast", M(600, 38, 62, 21)],
    ["lunch", M(840, 50, 88, 30)],
  ],
  adult2: [
    ["breakfast", M(470, 29, 46, 17)],
    ["lunch", M(660, 38, 68, 24)],
  ],
  teen: [
    ["breakfast", M(640, 24, 88, 21)],
    ["lunch", null],
  ],
}; // lunch elsewhere, nobody knows what
const all = (d: Record<Who, [Slot, MealSize | null][]>): Eater[] =>
  WHO.map((w) => eater(w, d[w]));

show(
  "1. Chicken / rice / salad, dinner, normal day",
  cr,
  all(normalDay),
  "dinner",
  true,
);
show("2. One-pot stew, dinner, same day", st, all(normalDay), "dinner", true);

console.log(
  "\n### 3. Chicken / rice / salad, Adult 2 cancels: cook amount shrinks, other plates do not change",
);
const three = all(normalDay).map((e) => portionFor(cr, e, "dinner", BOOSTERS)),
  two = three.filter((p) => p.eaterId !== "adult2");
assert.deepEqual(
  two.map((p) => p.grams),
  all(normalDay)
    .filter((e) => e.id !== "adult2")
    .map((e) => portionFor(cr, e, "dinner", BOOSTERS).grams),
);
for (const c of cr) {
  const w = c.servingG * 3,
    a = cookAmount(c, w, three, 0),
    b = cookAmount(c, w, two, 0),
    x = cookAmount(c, w, two, 1);
  console.log(
    `  ${c.name}: three eat ${r(a.cookedG)} g (x${a.batchFactor.toFixed(2)}), two eat ${r(b.cookedG)} g (x${b.batchFactor.toFixed(2)}), two eat + 1 extra serving ${r(x.cookedG)} g (x${x.batchFactor.toFixed(2)})`,
  );
}

show(
  "4. Protein out of reach: light day so far, tomato pasta for dinner",
  pa,
  [
    eater("adult1", [
      ["breakfast", M(560, 14, 95, 14)],
      ["lunch", M(820, 22, 115, 29)],
    ]),
    eater("adult2", [
      ["breakfast", M(430, 11, 72, 11)],
      ["lunch", M(640, 18, 90, 23)],
    ]),
  ],
  "dinner",
  false,
);
show(
  "5a. Teen, vegetable soup for dinner after a big lunch",
  so,
  [
    eater("teen", [
      ["breakfast", M(640, 24, 88, 21)],
      ["lunch", M(1300, 42, 165, 50)],
    ]),
  ],
  "dinner",
  false,
);
show(
  "5b. Teen, chicken / rice / salad after a big lunch: dinner is not cut",
  cr,
  [
    eater("teen", [
      ["breakfast", M(640, 24, 88, 21)],
      ["lunch", M(1300, 42, 165, 50)],
    ]),
  ],
  "dinner",
  false,
);
show(
  "5c. Teen, tiny breakfast and lunch, then chicken / rice / salad",
  cr,
  [
    eater("teen", [
      ["breakfast", M(100, 3, 15, 3)],
      ["lunch", M(100, 3, 15, 3)],
    ]),
  ],
  "dinner",
  false,
);
show(
  "6. Nothing else planned that day: the slot gets its ordinary share",
  cr,
  all({ adult1: [], adult2: [], teen: [] }),
  "dinner",
  false,
);

console.log(
  "\n### 7. Lunch eaten elsewhere: what happens to dinner (chicken / rice / salad)",
);
const plannedLunch = { plannedKcal: 840, plannedProteinG: 50 };
for (const [name, lunch] of [
  [
    "lunch as planned",
    mealForSizing({
      state: "planned",
      kcal: null,
      proteinG: null,
      ...plannedLunch,
    }),
  ],
  [
    "elsewhere, nobody knows",
    mealForSizing({
      state: "elsewhere",
      kcal: null,
      proteinG: null,
      ...plannedLunch,
    }),
  ],
  [
    "elsewhere, about 1100 kcal 35 g protein",
    mealForSizing({
      state: "elsewhere",
      kcal: 1100,
      proteinG: 35,
      ...plannedLunch,
    }),
  ],
  [
    "skipped, a real zero",
    mealForSizing({ state: "skipped", kcal: 0, proteinG: 0, ...plannedLunch }),
  ],
] as const) {
  const p = portionFor(
      cr,
      eater("adult1", [
        ["breakfast", M(600, 38, 62, 21)],
        ["lunch", lunch],
      ]),
      "dinner",
      BOOSTERS,
    ),
    t = portionFor(
      cr,
      eater("teen", [
        ["breakfast", M(640, 24, 88, 21)],
        ["lunch", lunch],
      ]),
      "dinner",
      BOOSTERS,
    );
  console.log(
    `  ${name}: Adult 1 ${plate(cr, p.grams)} g = ${f(p.total)}, day known ${r(p.day.kcal)} kcal ${r(p.day.proteinG)}P${p.day.unknownSlots.length ? " + unknown lunch" : ""}; Teen ${r(t.total.kcal)} kcal`,
  );
  if (lunch === null) {
    assert.deepEqual(p.day.unknownSlots, ["lunch"]);
    assert.equal(
      p.day.shortKcal + p.day.shortProteinG,
      0,
      "an incomplete day is never called short",
    );
    assert.deepEqual(
      p.grams,
      portionFor(
        cr,
        eater("adult1", [["breakfast", M(600, 38, 62, 21)]]),
        "dinner",
        BOOSTERS,
      ).grams,
      "unknown is sized like an ordinary meal",
    );
  }
}

console.log(
  "\n### 8. Can three meals reach the day? Every breakfast x lunch x dinner of the sample recipes, one suggested extra per meal accepted",
);
const reach: Record<
    string,
    { n: number; p: number; k: number; without: number }
  > = {},
  missed: Record<string, number> = {};
for (const b of [eg, yo])
  for (const l of [cr, st, pa, so])
    for (const d of [cr, st, pa, so])
      for (const w of WHO)
        for (const extras of [true, false]) {
          const done: OtherMeal[] = [];
          for (const [slot, cs] of [
            ["breakfast", b],
            ["lunch", l],
            ["dinner", d],
          ] as const) {
            const e = {
              id: w,
              mode: DAY[w].mode,
              day: DAY[w].day,
              otherMeals: done,
            };
            done.push({
              slot,
              macros: extras
                ? withSide(cs, e, slot, BOOSTERS).total
                : portionFor(cs, e, slot, BOOSTERS).total,
            });
          }
          const kcal = done.reduce((n, m) => n + (m.macros?.kcal ?? 0), 0),
            prot = done.reduce((n, m) => n + (m.macros?.proteinG ?? 0), 0),
            day = DAY[w].day,
            q = (reach[w] ??= { n: 0, p: 0, k: 0, without: 0 });
          if (extras) {
            q.n++;
            if (prot >= day.proteinG - 5) q.p++;
            if (
              kcal >= day.kcalMin * 0.98 &&
              kcal <= (day.kcalMax ?? Infinity) * 1.02
            )
              q.k++;
            else {
              const why = `${DAY[w].name}, ${l === so || d === so ? "day with the vegetable soup" : "no soup"}, ${kcal < day.kcalMin ? "too low" : "too high"}`;
              missed[why] = (missed[why] ?? 0) + 1;
            }
          } else if (prot >= day.proteinG - 5) q.without++;
        }
for (const w of WHO) {
  const q = reach[w]!;
  console.log(
    `  ${DAY[w].name}: protein reached on ${q.p} of ${q.n} days (${q.without} without extras), calories ${DAY[w].mode === "floor" ? "at or above the floor" : "inside the range"} on ${q.k}`,
  );
}
console.log(`  days outside the calorie range: ${JSON.stringify(missed)}`);

console.log("\n### 9. Weigh the pot: rice planned 594 g, scale says 540 g");
const rice = cr[1]!;
const planned = { adult1: 200, adult2: 130, teen: 264 };
const rw = reweigh({ cookedG: 594, per100g: rice.per100g }, 540, planned);
for (const [k, g] of Object.entries(planned))
  console.log(
    `  ${k}: ${g} g -> ${rw.portionG[k]} g, ${r(macrosOf(rice.per100g, g).kcal)} -> ${r(macrosOf(rw.per100g, rw.portionG[k] ?? 0).kcal)} kcal`,
  );

// ---- invariants over random meals and days ----
let seed = 7;
const rnd = (a: number, b: number): number => {
  seed = (seed * 48271) % 2147483647;
  return a + (seed / 2147483647) * (b - a);
};
const slots = Object.keys(SLOT_SHARE) as Slot[];
let n = 0,
  additions = 0,
  noBooster = 0,
  dayFull = 0,
  dayShort = 0,
  over = 0,
  adults = 0;
const short: Record<string, number[]> = {},
  far: Record<string, number[]> = {},
  kerr: Record<string, number[]> = {};
for (let i = 0; i < 20000; i++) {
  const base = [cr, st, pa, so][i % 4]!,
    blind = rnd(0, 1) < 0.15;
  const slot = slots[Math.floor(rnd(0, 3))]!,
    size = rnd(0.6, 1.5) * (SLOT_SHARE[slot] / 0.4);
  const cs = base.map((c) => ({
    ...c,
    servingG: c.servingG * size,
    pieceG: rnd(0, 1) < 0.1 ? r(rnd(40, 120)) : null,
    per100g: macrosOf(c.per100g, rnd(70, 140)),
  }));
  const others = slots
    .filter((s) => s !== slot && rnd(0, 1) < 0.6)
    .map((s): [Slot, MealSize | null] => [
      s,
      blind ? null : M(rnd(100, 1500), rnd(2, 60), rnd(10, 150), rnd(2, 60)),
    ]);
  for (const w of WHO) {
    const e = eater(w, others),
      withB = rnd(0, 1) < 0.9 ? BOOSTERS : [],
      p = portionFor(cs, e, slot, withB);
    n++;
    for (const c of cs) {
      const g = p.grams[c.id];
      assert.ok(g !== undefined && Number.isFinite(g) && g > 0);
      assert.ok(
        Math.abs(g / (c.pieceG ?? 5) - Math.round(g / (c.pieceG ?? 5))) < 1e-6,
      );
    }
    if (e.mode === "floor") {
      assert.ok(
        p.target.kcalMin >= e.day.kcalMin * SLOT_SHARE[slot] - 1e-6,
        "floor share never shrinks",
      );
      if (withB.length)
        assert.ok(
          p.floorMet && p.total.kcal >= p.target.kcalMin - 1e-6,
          `floor broken: ${p.total.kcal} < ${p.target.kcalMin}`,
        );
      else if (!p.floorMet) noBooster++;
      if (p.floorAdditions.length) additions++;
      if (p.day.unknownSlots.length > 0) assert.equal(p.day.shortKcal, 0);
      else if (p.day.openSlots.length === 0) {
        dayFull++;
        if (p.day.kcal < e.day.kcalMin - 1e-6) {
          dayShort++;
          assert.ok(
            p.day.shortKcal > 0,
            "a day below the floor must be reported",
          );
        }
      }
      assert.ok(
        ![...p.suggestions, ...p.floorAdditions].some(
          (s) => s.name === "Whey protein",
        ),
        "no supplements in floor mode",
      );
    } else {
      adults++;
      if (p.total.kcal > p.target.kcalMax * 1.05) over++;
    }
    if (i % 4 === 0 && i < 1200 && e.mode === "range") {
      for (const [k, g] of Object.entries({
        A: scaleWholePlate(cs, e, slot),
        B: p.grams,
        C: gridSearch(cs, e, slot),
        D: portionFor(cs, e, slot, [], true).grams,
      })) {
        const tt = totalOf(cs, g),
          chicken = (g["Chicken"] ?? 0) / cs[0]!.servingG,
          riceX = (g["Rice"] ?? 0) / cs[1]!.servingG;
        (short[k] ??= []).push(
          Math.max(0, p.target.proteinG - tt.proteinG) / p.target.proteinG,
        );
        (kerr[k] ??= []).push(
          Math.abs(tt.kcal - p.target.kcalTarget) / p.target.kcalTarget,
        );
        (far[k] ??= []).push(riceX > 1.6 * chicken ? 1 : 0);
      }
    }
  }
}
const mean = (a: number[]): string =>
  ((100 * a.reduce((x, y) => x + y, 0)) / a.length).toFixed(1) + " %";
console.log(
  `\n### Invariants: ${n} random portions, all passed. Teen floor met every time a side was available (${additions} needed one). Without any booster products: ${noBooster} flagged floorMet=false.`,
);
console.log(
  `Teen, fully planned random days: ${dayFull}, of which ${dayShort} still end below the DAILY floor because the other meals were tiny; every one is reported in day.shortKcal.`,
);
console.log(
  `Adult plates more than 5 % above their own maximum: ${((100 * over) / adults).toFixed(1)} % (very full days, where the smallest sensible portion is still too much, or whole pieces).`,
);
console.log(
  "Three-part plates, adults, before boosters: mean protein shortfall | mean calorie miss | plates with far more rice than the recipe intends",
);
for (const k of ["A", "B", "C", "D"])
  console.log(
    `  ${k}: ${mean(short[k] ?? [])} | ${mean(kerr[k] ?? [])} | ${mean(far[k] ?? [])}  (n=${short[k]?.length})`,
  );
