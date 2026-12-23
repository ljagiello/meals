"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { AddField, PhotoButton } from "@/ui/field";
import { isRecipeText, linkIn } from "./new-import";
import { useStartImport } from "./start-import";

/** The one field that gets a recipe in: a link, a dish, a pasted recipe, or a photo. */
export function AddRecipeField({
  onText,
}: {
  /** Every change while typing, for a list that narrows down. */
  onText?: (text: string) => void;
}) {
  const router = useRouter();
  const { start, isStarting } = useStartImport();
  return (
    <div
      onPaste={(event) => {
        const text = event.clipboardData.getData("text/plain");
        if (!isRecipeText(text)) return; // a one-line field would lose the line breaks
        event.preventDefault();
        start({ kind: "recipe", text });
      }}
    >
      <AddField
        label="Add a recipe: paste a link, search or ask"
        placeholder="Paste a link or search"
        enterKeyHint="go"
        onText={onText}
        onSubmit={(text) => {
          const url = linkIn(text);
          if (url) start({ kind: "recipe", url });
          else
            router.push(`/recipes/new?q=${encodeURIComponent(text)}` as Route);
        }}
        after={
          isStarting ? (
            <span className="small">Sending</span>
          ) : (
            <PhotoButton
              multiple
              onPhotos={(files) =>
                start({ kind: "recipe", files: files.slice(0, 10) })
              }
            >
              Photo
            </PhotoButton>
          )
        }
      />
    </div>
  );
}
