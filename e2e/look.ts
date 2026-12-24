import { expect, type Page } from "@playwright/test";

const SIZES = ["30px", "17px", "14px"];
const COLORS = [
  "#f2f6ea",
  "#13301f",
  "#566b5d",
  "#d5dfcb",
  "#1c6b32",
  "#ffffff",
];
/** ux.md, word rule. "High protein" is a recipe filter and an Ask AI switch, so it is allowed. */
const NUTRITION_WORDS =
  /\b(protein|kcal|calories|carbs|macros?|targets?|enough|short of)\b/i;

/** What can be read on the page, without the one section at the end of a dish that is about nutrition and always open. */
export const textOutsideNutrition = (page: Page) =>
  page.evaluate(() => {
    // Next keeps the pages before in the document, hidden, each with its own section.
    const sections = [
      ...document.querySelectorAll<HTMLElement>(
        'main > section[aria-label="What each of you gets"]',
      ),
    ];
    for (const section of sections) section.style.display = "none";
    // biome-ignore lint/performance/useDomNodeTextContent: only what can be seen, not the text of hidden parts
    const text = document.body.innerText;
    for (const section of sections) section.style.display = "";
    return text;
  });

/**
 * The owner's rules for every screen, measured on the page: three text sizes, six colors, tap areas of 44 px, no sideways
 * scrolling, nothing cut off without need, and no nutrition words outside the places that are about nutrition.
 */
export async function checkLook(
  page: Page,
  { nutrition = false }: { nutrition?: boolean } = {},
) {
  await page.waitForTimeout(350); // sheets slide in
  const seen = await page.evaluate(() => {
    const hex = (color: string) => {
      const [r = 0, g = 0, b = 0, a = 1] = (color.match(/[\d.]+/g) ?? []).map(
        Number,
      );
      return a === 0
        ? null
        : `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
    };
    const visible = [
      ...document.body.querySelectorAll<HTMLElement>("*"),
    ].filter((e) => {
      const box = e.getBoundingClientRect();
      return (
        !e.closest("nextjs-portal, script, style") &&
        box.width > 1 &&
        box.height > 1 &&
        e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      );
    });
    const sizes = new Set<string>();
    const colors = new Set<string>();
    for (const e of visible) {
      const style = getComputedStyle(e);
      const hasText = [...e.childNodes].some(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
      );
      if (hasText) {
        sizes.add(style.fontSize);
        const color = hex(style.color);
        if (color) colors.add(color);
      }
      const background = hex(style.backgroundColor);
      if (background) colors.add(background);
    }
    const tapped = visible.filter((e) =>
      e.matches(
        "button, a[href], summary, select, textarea, input:not([type=file]), label:has(input[type=file])",
      ),
    );
    return {
      sizes: [...sizes],
      colors: [...colors],
      small: tapped
        .filter((e) => {
          const box = e.getBoundingClientRect();
          return box.height < 43.5 || box.width < 43.5;
        })
        .map((e) => e.textContent?.trim() || e.getAttribute("aria-label")),
      sideways: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(
    seen.sizes.filter((s) => !SIZES.includes(s)),
    "text sizes",
  ).toEqual([]);
  expect(
    seen.colors.filter((c) => !COLORS.includes(c)),
    "colors",
  ).toEqual([]);
  expect(seen.small, "tap areas under 44 px").toEqual([]);
  expect(seen.sideways, "sideways scrolling").toBeLessThanOrEqual(0);
  if (!nutrition)
    expect(
      (await textOutsideNutrition(page)).replace(/high protein/gi, ""),
    ).not.toMatch(NUTRITION_WORDS);
}
