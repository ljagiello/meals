// What a phone sends to start an import. The same shape is checked again on the server.
import { z } from "zod";

export const MAX_PHOTOS = 10;
export const MAX_TEXT = 20_000;

const id = z.uuid();
const url = z
  .url({ protocol: /^https$/, hostname: z.regexes.domain })
  .max(2000);
export const NewImport = z.discriminatedUnion("from", [
  z.object({
    from: z.literal("photo"),
    id,
    kind: z.enum(["recipe", "product", "stock"]),
    photoIds: z.array(z.uuid()).min(1).max(MAX_PHOTOS),
    /** A label photo for a food that exists already. */
    productId: z.uuid().nullable(),
  }),
  z.object({
    from: z.literal("text"),
    id,
    text: z.string().trim().min(1).max(MAX_TEXT),
    /** The page it was copied from, when that page could not be read. */
    url: url.nullable(),
  }),
  z.object({ from: z.enum(["link", "search"]), id, url }),
  z.object({
    from: z.literal("ai"),
    id,
    text: z.string().trim().min(1).max(300),
    highProtein: z.boolean(),
  }),
]);
export type NewImport = z.infer<typeof NewImport>;

/** The web address in what somebody typed or pasted, always as https. null = these are just words. */
export function linkIn(text: string): string | null {
  const found =
    /https?:\/\/\S+/i.exec(text)?.[0] ??
    /^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/\S+$/i.exec(
      text.trim(),
    )?.[0] ??
    /^www\.\S+$/i.exec(text.trim())?.[0];
  if (!found) return null;
  const address = `https://${found.replace(/^https?:\/\//i, "")}`;
  return url.safeParse(address).success ? address : null;
}

/** A whole recipe was pasted, not a search. */
export const isRecipeText = (text: string) =>
  text.trim().length > 80 && /\n/.test(text.trim());

/** "example.com" for the address of a page. */
export const siteOf = (url: string) =>
  new URL(url).hostname.replace(/^www\./, "");
