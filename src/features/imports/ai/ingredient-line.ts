// Code-only reading of ingredient lines from a page with recipe data. Used when the AI call is not available.
// A line it is not sure about is null: then a person is asked. A wrong food without a question is the worst it could do.
import { Unit } from "../../../domain/drafts.ts";
import { toGrams } from "../../../domain/normalize.ts";

const UNIT_WORDS: Record<string, Unit> = {
  g: "g",
  gram: "g",
  gr: "g",
  kg: "kg",
  kilogram: "kg",
  oz: "oz",
  ounce: "oz",
  lb: "lb",
  pound: "lb",
  ml: "ml",
  milliliter: "ml",
  l: "l",
  litre: "l",
  liter: "l",
  tsp: "tsp",
  teaspoon: "tsp",
  tbsp: "tbsp",
  tbs: "tbsp",
  tablespoon: "tbsp",
  "fl oz": "fl_oz",
  "fluid ounce": "fl_oz",
  cup: "cup",
  c: "cup",
  glass: "glass",
  clove: "clove",
  can: "can",
  tin: "can",
  slice: "slice",
  bunch: "bunch",
  handful: "handful",
  pinch: "pinch",
  dash: "pinch",
  scoop: "scoop",
  package: "pack",
  pkg: "pack",
  pack: "pack",
  packet: "pack",
  bag: "pack",
  box: "pack",
  jar: "pack",
  bottle: "pack",
  carton: "pack",
  container: "pack",
};
/** Polish recipes count in the same units, but every word has three forms. */
const POLISH: Partial<Record<Unit, string>> = {
  glass: "szklanka szklanki szklanek",
  tbsp: "łyżka łyżki łyżek łyż",
  tsp: "łyżeczka łyżeczki łyżeczek łyżecz",
  clove: "ząbek ząbki ząbków",
  can: "puszka puszki puszek",
  pack: "opakowanie opakowania opakowań opak słoik słoiki słoików",
  slice:
    "plaster plastry plastrów plasterek plasterki plasterków kromka kromki kromek",
  bunch: "pęczek pęczki pęczków",
  handful: "garść garście garści",
  pinch: "szczypta szczypty szczypt",
  piece: "sztuka sztuki sztuk szt",
};
for (const [unit, words] of Object.entries(POLISH))
  for (const word of words.split(" ")) UNIT_WORDS[word] = Unit.parse(unit);
/** Words that count pieces of the food behind them: "3 stalks celery" is three pieces of celery. */
const PIECE_WORDS =
  /^(?:pieces?|stalks?|ribs?|heads?|ears?|fillets?|filets?)\s+(?:of\s+)?(?=[a-z])/i;
/** How big or how full, in front of a unit: "1 large bunch", "2 heaping tablespoons". */
const SIZE =
  /^(?:extra[- ]large|large|medium|small|big|heaping|heaped|rounded|level|scant|generous|good)\s+/i;
const FRACTIONS: Record<string, number> = {
  "½": 0.5,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "¼": 0.25,
  "¾": 0.75,
  "⅛": 0.125,
  "⅜": 0.375,
  "⅝": 0.625,
  "⅞": 0.875,
};
const NUMBER_WORDS: Record<string, string> = {
  a: "1",
  an: "1",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  eight: "8",
  ten: "10",
  twelve: "12",
  half: "½",
  pół: "½",
};
/** For "1 cup plus 2 tablespoons": how many teaspoons. */
const TEASPOONS: Partial<Record<Unit, number>> = { tsp: 1, tbsp: 3, cup: 48 };
/** A can of beans or tomatoes. Any other size counts by its weight. */
const USUAL_CAN_OZ = { from: 13.5, to: 16 };
const G_PER_OZ = 28.35;

function amount(line: string): { value: number; rest: string } | null {
  const text = line.replace(/^(\s*[1-9]\d{0,2}),(?=\d{3}(?!\d))/, "$1"); // "1,000 g"
  // "1/2" would be caught as "1", so a plain fraction comes first.
  const plain = /^\s*(\d+)\s*[/⁄]\s*(\d+)/.exec(text);
  if (plain)
    return Number(plain[2]) > 0
      ? {
          value: Number(plain[1]) / Number(plain[2]),
          rest: text.slice(plain[0].length),
        }
      : null;
  const m =
    /^\s*(\d+(?:[.,]\d+)?)?\s*(?:(?:and\s+|&\s*)?(\d+)\s*[/⁄]\s*(\d+)|([½⅓⅔¼¾⅛⅜⅝⅞]))?/.exec(
      text,
    );
  if (!m || m[0].trim() === "") return null;
  const value =
    Number((m[1] ?? "0").replace(",", ".")) +
    (m[2] && Number(m[3]) > 0 ? Number(m[2]) / Number(m[3]) : 0) +
    (m[4] ? (FRACTIONS[m[4]] ?? 0) : 0);
  return value > 0 ? { value, rest: text.slice(m[0].length) } : null;
}

function unitOf(text: string): { unit: Unit; rest: string } | null {
  const m =
    /^\s*(fl\.? ?oz|fluid ounces?|[a-ząćęłńóśźż]+)\.?(?=[\s,/|]|$)/i.exec(text);
  if (!m?.[1]) return null;
  const rest = text.slice(m[0].length);
  // In a recipe only the capital tells them apart.
  if (m[1] === "T") return { unit: "tbsp", rest };
  if (m[1] === "t") return { unit: "tsp", rest };
  const word = m[1].toLowerCase().replace(/fl\.? ?oz/, "fl oz");
  const unit = Object.hasOwn(UNIT_WORDS, word)
    ? UNIT_WORDS[word]
    : UNIT_WORDS[word.replace(/(ch|x|ss)es$/, "$1").replace(/s$/, "")];
  return unit ? { unit, rest } : null;
}

/** Measures that the app does not know, as so many of one that it knows. A "dag" is 10 g. */
const OTHER_MEASURES: [RegExp, number, Unit][] = [
  [/^(?:quarts?|qts?)\b\.?\s*/i, 4, "cup"],
  [/^(?:pints?|pts?)\b\.?\s*/i, 2, "cup"],
  [/^(?:gallons?|gals?)\b\.?\s*/i, 16, "cup"],
  [/^(?:dag|dkg|deka)\b\.?\s*/i, 10, "g"],
  [/^dozen\b\s*/i, 12, "piece"],
];
function otherMeasure(text: string) {
  for (const [word, quantity, unit] of OTHER_MEASURES) {
    const length = word.exec(text)?.[0].length;
    if (length) return { quantity, unit, rest: text.slice(length) };
  }
  return null;
}

/** "boneless, skinless chicken thighs, trimmed": the name ends at the first comma after a word that names something. */
const DESCRIBES =
  /^(?:(?:bone|skin)(?:less|[- ]?(?:in|on|off))|fresh(?:ly)?|large|medium|small|ripe|raw|organic|frozen|dried|cooked|uncooked|canned|unsalted|salted|unsweetened|plain|full[- ]fat|low[- ]fat|non[- ]?fat|reduced[- ]fat|low[- ]sodium|whole|firm|soft|lean|thick|thin|cold|warm|and|or|\s)+$/i;
function nameIn(text: string): string {
  const parts = text.replace(/^\s*of\s+/i, "").split(",");
  const named = parts.findIndex((part) => !DESCRIBES.test(part.trim()));
  return parts
    .slice(0, named + 1)
    .map((part) => part.trim())
    .join(" ")
    .replace(/^(?:(?:tightly|loosely|lightly|firmly)\s+)?packed\s+/i, "")
    .replace(
      /\s+(?:for (?:serving|garnish|dusting|frying|greasing|drizzling|sprinkling|the pan)|to (?:taste|serve|garnish)|do smaku|as needed|optional)\b.*$/i,
      "",
    )
    .trim();
}

const NO_AMOUNT =
  /\b(to taste|do smaku|to serve|to garnish|for (?:serving|garnish|dusting|frying|greasing|drizzling|sprinkling|the pan)|as needed|optional|pinch)\b|^(salt|sól|pepper|pieprz|kosher salt|freshly ground|sea salt|cooking spray|nonstick)/i;

/** Without prices and without what stands in brackets. */
export const withoutBrackets = (line: string) => {
  let text = line.replace(/\$\d+(?:\.\d+)?\*?/g, "");
  while (/\([^()]*\)/.test(text)) text = text.replace(/\([^()]*\)/g, " "); // brackets inside brackets
  return text.replace(/\s+/g, " ").trim();
};

/** The weight of one: "2 (6 oz) salmon fillets", "1 14-ounce can", "1 (28 oz) can". */
const EACH =
  /^\s*\(?\s*(?:about\s+)?(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*\d+(?:\.\d+)?)?[\s-]*(oz|ounces?|g|grams?|lbs?|pounds?)\.?(?:\s+each)?\s*(?:\)|(?=[\s-]+(?:cans?|tins?|packages?|pkgs?|packs?|packets?|bags?|box(?:es)?|jars?|bottles?|cartons?|containers?)\b))[\s-]*/i;

export type ParsedLine = {
  quantity: number | null;
  unit: Unit;
  name: string;
  /** The weight printed for these cans. The food may know another size of can. */
  printed?: { quantity: number; unit: Unit };
};

const found = (quantity: number, unit: Unit, text: string) => {
  const name = nameIn(text);
  // A digit, "each" or a second amount means that there is more in the line than was understood.
  return name.length < 2 ||
    /\d|[½⅓⅔¼¾⅛⅜⅝⅞+]|\beach\b|\bplus\b|^[-–]/i.test(name)
    ? null
    : { quantity: Math.round(quantity * 1000) / 1000, unit, name };
};

/** "a good splash of cream": nobody knows how much that is. */
const VAGUE =
  /^(?:an?|some)\s+(?:\w+\s+)?(?:few|couple|little|bit|splash|drizzle|knob|glug|lot|drop|touch)\b/i;

/** null = the line needs a person or the AI step. */
export function parseIngredientLine(line: string): ParsedLine | null {
  const text = line
    .replace(/^[\s•▢□*·–-]+/, "")
    .replace(
      /^(?:the\s+)?(?:juice|(?:finely grated\s+)?zest)(?:\s+and\s+(?:juice|zest))?\s+(?:of|from)\s+/i,
      "",
    )
    .replace(/^(?=(?:pinch|dash|handful|szczypta|garść)\s)/i, "1 ")
    .replace(
      /^(one half|half an?|an?|one|two|three|four|five|six|eight|ten|twelve|half|pół)\s+/i,
      (_, word: string) =>
        `${NUMBER_WORDS[/half/i.test(word) ? "half" : word.toLowerCase()]} `,
    );
  const first = VAGUE.test(line.trim()) ? null : amount(text);
  if (!first) {
    const name = nameIn(withoutBrackets(text));
    return NO_AMOUNT.test(withoutBrackets(text)) &&
      name.length > 1 &&
      !/\d/.test(name)
      ? { quantity: null, unit: "to_taste", name }
      : null;
  }

  const each = EACH.exec(first.rest);
  if (each) {
    const size = Number(each[1]);
    const unit = unitOf(each[2] ?? "")?.unit ?? "oz";
    const after = withoutBrackets(first.rest.slice(each[0].length));
    const pack = unitOf(after);
    const ounces =
      unit === "g" ? size / G_PER_OZ : unit === "lb" ? size * 16 : size;
    if (
      pack?.unit === "can" &&
      ounces >= USUAL_CAN_OZ.from &&
      ounces <= USUAL_CAN_OZ.to
    ) {
      const cans = found(first.value, "can", pack.rest);
      const printed = { quantity: first.value * size, unit };
      return cans && { ...cans, printed };
    }
    return found(
      first.value * size,
      unit,
      pack?.unit === "can" || pack?.unit === "pack" ? pack.rest : after,
    );
  }

  const rest = withoutBrackets(first.rest);
  if (/^-\s*[a-z]/i.test(rest)) return null; // "1-inch piece": the number is a length, not a count
  let after = rest
    .replace(/^(?:-|–|to|or)\s*[\d½⅓⅔¼¾⅛.,/⁄ ]+/, " ") // range: keep the lower number
    .trim();
  const sized = after.replace(SIZE, "");
  const read = unitOf(after) ?? unitOf(sized);
  if (!read) {
    const big = otherMeasure(after);
    if (big) return found(first.value * big.quantity, big.unit, big.rest);
    const stick = /^sticks?\s+(?:of\s+)?(?=.*\b(?:butter|margarine)\b)/i.exec(
      after,
    );
    if (stick)
      return found(first.value * 8, "tbsp", after.slice(stick[0].length));
    const sprigs = /^sprigs?\s+(?:of\s+)?/i.exec(sized);
    if (sprigs) {
      const herb = found(1, "piece", sized.slice(sprigs[0].length));
      const name = herb?.name.replace(/^(?!fresh)/i, "fresh ");
      return name ? { quantity: null, unit: "to_taste", name } : null;
    }
    const cloves = /^(?:fresh )?garlic cloves?\b/i.exec(sized);
    if (cloves) return found(first.value, "clove", "garlic");
    if (PIECE_WORDS.test(sized)) after = sized.replace(PIECE_WORDS, "");
    return found(first.value, "piece", after);
  }

  const { unit } = read;
  let name = read.rest;
  let quantity = first.value;
  // The same amount in another unit: "200 g / 7 oz pasta", "1 cup/240 ml milk".
  const again = /^\s*[/|]\s*/.exec(name);
  if (again) {
    const second = amount(name.slice(again[0].length));
    const other = second && unitOf(second.rest);
    if (!other) return null;
    name = other.rest;
  }
  const more = /^\s*(?:\+|plus|and)\s*(?=[\d½⅓⅔¼¾⅛⅜⅝⅞])/i.exec(name);
  if (more) {
    const second = amount(name.slice(more[0].length));
    const other = second && unitOf(second.rest);
    const [one, two] = [TEASPOONS[unit], other && TEASPOONS[other.unit]];
    if (!second || !other || !one || !two) return null;
    quantity += (second.value * two) / one;
    name = other.rest;
  }
  return found(quantity, unit, name);
}

export type Amount = { quantity: number; unit: Unit };
const COUNTED = new Set<Unit>(["piece", "can", "pack"]);
const MEASURED = new Set<Unit>([
  "g",
  "kg",
  "oz",
  "lb",
  "ml",
  "l",
  "tsp",
  "tbsp",
  "fl_oz",
  "cup",
  "glass",
]);

/** In g or in ml, whichever the unit is. null = the unit counts something. */
export function measureOf({ quantity, unit }: Amount) {
  const known = toGrams(quantity, unit, { measures: [], densityGPerMl: 1 });
  return (
    known && {
      size: known.grams,
      in: known.source === "exact" ? ("g" as const) : ("ml" as const),
    }
  );
}
function added(a: Amount, b: Amount): Amount | null {
  const [one, two] = [measureOf(a), measureOf(b)];
  return one && two && one.in === two.in
    ? { quantity: one.size + two.size, unit: one.in }
    : null;
}

/** The units that are written out in a line. "3 plump cloves" is about cloves, whatever stands between. */
export function unitsIn(line: string): Set<Unit> {
  const units = new Set<Unit>();
  for (const word of line.match(/[a-ząćęłńóśźż]+/gi) ?? []) {
    const unit = unitOf(word)?.unit;
    if (unit) units.add(unit);
  }
  if (/\b(?:block|loaf|loaves|tube?|envelope|sachet)s?\b/i.test(line))
    units.add("pack");
  return units;
}

/**
 * Every amount that a line states, also those that parseIngredientLine() leaves out: "1 cup (240 ml)" states two, "2 to 3 cloves" too,
 * and "4 breasts (6 oz each)" states 4 pieces and 24 oz. Only to compare an answer with the line, never to choose an amount.
 */
export function amountsIn(line: string): Amount[] {
  const text = line
    .replace(/\$\d+(?:\.\d+)?\*?/g, " ")
    .replaceAll(")", " ")
    .replace(/\bhalf an?\b/gi, "½")
    .replace(
      /(^|[\s(])(an?|one|two|three|four|five|six|eight|ten|twelve|half|pół)(?=\s)/gi,
      (_, before: string, word: string) =>
        before + NUMBER_WORDS[word.toLowerCase()],
    );
  const groups: { from: number; to: number; isBare: boolean; is: Amount[] }[] =
    [];
  const next = /[\d½⅓⅔¼¾⅛⅜⅝⅞]/g;
  for (let at = next.exec(text); at; at = next.exec(text)) {
    const first = amount(text.slice(at.index));
    if (!first) continue;
    let rest = first.rest;
    const numbers = [first.value];
    const range = /^\s*(?:-|–|to|or|do)\s*(?=[\d½⅓⅔¼¾⅛⅜⅝⅞])/i.exec(rest);
    const last = range && amount(rest.slice(range[0].length));
    if (last) {
      numbers.push(last.value);
      rest = last.rest;
    }
    const after = rest.replace(/^[\s-]+/, "");
    const known = unitOf(after) ?? unitOf(after.replace(SIZE, ""));
    const read = known ? { ...known, quantity: 1 } : otherMeasure(after);
    const units: Amount[] = [
      { quantity: read?.quantity ?? 1, unit: read?.unit ?? "piece" },
    ];
    // "8 oz milk" is a volume, and a stick of butter is 8 tablespoons or 113 g.
    if (read?.unit === "oz") units.push({ quantity: 1, unit: "fl_oz" });
    if (/^sticks?\b/i.test(after))
      units.push({ quantity: 8, unit: "tbsp" }, { quantity: 113, unit: "g" });
    const to = text.length - (read ?? { rest }).rest.length;
    groups.push({
      from: at.index,
      to,
      isBare: !read,
      is: numbers.flatMap((n) =>
        units.map(({ quantity, unit }) => ({ quantity: n * quantity, unit })),
      ),
    });
    next.lastIndex = to;
  }

  const isEach = /\b(?:each|apiece)\b/i.test(line);
  const stated: Amount[] = [];
  groups.forEach((group, i) => {
    const before = groups[i - 1];
    const between = before && text.slice(before.to, group.from);
    const counted = before?.is.filter(({ unit }) => COUNTED.has(unit)) ?? [];
    const isWeight = group.is.every(({ unit }) => MEASURED.has(unit));
    /** The weight of one: "2 (6 oz) fillets", "2 cans (15 oz)", "4 breasts (6 oz each)". */
    const isOfOne =
      isWeight &&
      counted.some(({ quantity }) => quantity > 1) &&
      (isEach ||
        (/^[\s(-]*(?:about\s+)?$/i.test(between ?? "x") &&
          (before?.isBare || counted.some(({ unit }) => unit !== "piece"))));
    if (!isOfOne) stated.push(...group.is);
    if (isWeight)
      for (const count of counted)
        for (const one of group.is)
          stated.push({ ...one, quantity: one.quantity * count.quantity });
    // "2 (28 oz) cans": the word for what is counted stands behind the weight.
    const pack =
      isWeight && unitOf(text.slice(group.to).replace(/^[\s-]+/, ""));
    if (pack && COUNTED.has(pack.unit))
      stated.push(...counted.map((count) => ({ ...count, unit: pack.unit })));
    // "1 pound 4 ounces", "1 cup plus 2 tablespoons"
    if (before && /^\s*(?:\+|plus|and|&)?\s*$/i.test(between ?? "x"))
      for (const a of before.is)
        for (const b of group.is) {
          const sum = added(a, b);
          if (sum) stated.push(sum);
        }
  });
  return stated;
}
