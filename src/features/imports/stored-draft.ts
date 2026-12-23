// What a finished import holds in imports.draft: ready to show and to change, nothing of it is saved yet.
import { z } from "zod";
import {
  ComponentRole,
  Measure,
  PrintedNutrient,
  ProductDraft,
  ProductInput,
  RecipeStep,
  Slot,
  StockReviewItem,
  Unit,
} from "../../domain/drafts.ts";

/** A food an ingredient can point to, with what is needed to turn "2 cups" into grams. */
export const ReviewFood = z.object({
  id: z.uuid(),
  name: z.string(),
  measures: z.array(Measure),
  densityGPerMl: z.number().nullable(),
});
export type ReviewFood = z.infer<typeof ReviewFood>;

/**
 * Every ingredient has at most one question.
 *  line    the line could not be read, or the reading step lost it
 *  amount  no amount, or one that cannot be turned into grams
 *  which   a similar food is saved already
 */
export const LineQuestion = z.enum(["none", "line", "amount", "which"]);
export type LineQuestion = z.infer<typeof LineQuestion>;

export const ReviewLine = z.object({
  /** As its source says it. */
  text: z.string(),
  name: z.string(),
  quantity: z.number().nullable(),
  unit: Unit,
  gramsPerUnitEstimate: z.number().nullable(),
  preparation: z.string().nullable(),
  optional: z.boolean(),
  food: ReviewFood,
  /** Set when `food` is not saved yet. Save creates it. */
  newFood: ProductInput.nullable(),
  /** Saved foods it could be instead, best first. */
  similar: z.array(ReviewFood),
  question: LineQuestion,
});
export type ReviewLine = z.infer<typeof ReviewLine>;

export const RecipeReview = z.object({
  /** Ids are made once, so saving twice is harmless. */
  id: z.uuid(),
  title: z.string(),
  shortTitle: z.string().nullable(),
  servings: z.number().nullable(),
  totalMinutes: z.number().nullable(),
  slots: z.array(Slot),
  tags: z.array(z.string()),
  parts: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      role: ComponentRole,
      lines: z.array(ReviewLine),
    }),
  ),
  steps: z.array(RecipeStep),
  statedPerServing: z.array(PrintedNutrient),
  /** Only with "High protein": what code worked out and which amounts it raised. For the closed Nutrition section. */
  protein: z
    .object({
      perServingG: z.number().nullable(),
      raised: z.array(
        z.object({ name: z.string(), fromG: z.number(), toG: z.number() }),
      ),
    })
    .nullable(),
});
export type RecipeReview = z.infer<typeof RecipeReview>;

const NamedFood = z.object({ id: z.uuid(), name: z.string() });
export const LabelReview = z.object({
  /** As printed. */
  product: ProductDraft,
  photoNumbers: z.array(z.number()),
  /** The saved food these numbers belong to. null = a new food. */
  existing: NamedFood.nullable(),
  similar: z.array(NamedFood),
  newId: z.uuid(),
});
export type LabelReview = z.infer<typeof LabelReview>;

/** `seenCounts`: the count in each photo that shows this food. More than one = the review asks whether it is the same pack. */
export const FoundItem = StockReviewItem.extend({
  seenCounts: z.array(z.number().nullable()),
});
export type FoundItem = z.infer<typeof FoundItem>;

export const StoredDraft = z.discriminatedUnion("type", [
  z.object({ type: z.literal("recipe"), recipes: z.array(RecipeReview) }),
  z.object({ type: z.literal("product"), labels: z.array(LabelReview) }),
  z.object({
    type: z.literal("stock"),
    /** Unsure first, then new, then known. */
    items: z.array(FoundItem),
    unusablePhotos: z.array(z.number()),
  }),
]);
export type StoredDraft = z.infer<typeof StoredDraft>;
