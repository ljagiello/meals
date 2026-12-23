import { z } from "zod";
import { StockReviewItem } from "@/domain/drafts";

/** What the reading job writes into imports.draft for food photos, and what the review reads. */
export const StockReviewDraft = z.object({
  items: z.array(
    StockReviewItem.extend({
      /** The count in each photo that shows this food. More than one entry: "Same pack, or more than one?" */
      seenCounts: z.array(z.number().nullable()),
    }),
  ),
  /** Numbers of photos too dark or blurred to use. Photo 1 is the first of imports.photo_ids. */
  unusablePhotos: z.array(z.number()),
});
export type StockReviewDraft = z.infer<typeof StockReviewDraft>;
export type FoundFood = StockReviewDraft["items"][number];
