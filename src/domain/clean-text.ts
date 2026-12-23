// Text from pages, photos and models before it is stored. Postgres takes neither the letter NUL nor half an emoji, and then
// refuses the whole draft. Pure.

/** Every whole letter stays as it is. */
export const cleanText = (text: string) =>
  text.replaceAll("\0", "").toWellFormed();

const letters = new Intl.Segmenter("en", { granularity: "grapheme" });

/** The first letters, never half of one: an emoji, or a letter with its accents, stays whole or goes. */
export function cut(text: string, max: number): string {
  const clean = cleanText(text);
  return clean.length <= max
    ? clean
    : clean.slice(0, letters.segment(clean).containing(max)?.index ?? max);
}

/** What JSON holds, with every text in it cleaned. The caller checks its shape. */
export const cleanJson = (json: string): unknown =>
  JSON.parse(json, (_, value: unknown) =>
    typeof value === "string" ? cleanText(value) : value,
  );
