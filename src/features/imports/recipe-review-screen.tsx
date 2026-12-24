"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { inUnits } from "@/domain/recipe-units";
import { setDraft, useDraft } from "@/features/recipes/draft";
import { RecipeEditor } from "@/features/recipes/recipe-editor";
import {
  missingIn,
  type RecipeForm,
  takeTyped,
} from "@/features/recipes/recipe-form";
import { foodsQuery } from "@/features/recipes/recipe-query";
import { useHousehold } from "@/lib/household";
import { useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { ClosedSection } from "@/ui/closed-section";
import { End, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { useToast } from "@/ui/toast";
import { CancelReview } from "./cancel-review";
import { FinishedRecipe } from "./finished-recipe";
import { formOf, toSave, USUAL_SERVINGS } from "./recipe-to-save";
import { SAVED_BEFORE, saveReview } from "./save-review";
import type { RecipeReview } from "./stored-draft";
import type { ImportState } from "./use-import";
import { useOneByOne } from "./use-one-by-one";

const FROM: Record<ImportState["sourceType"], string> = {
  photo: "From your photo",
  text: "From your text",
  link: "From a link",
  search: "From the web",
  ai: "Written by AI",
};

type Reviewed = { review: RecipeReview; form: RecipeForm };

/** The finished recipe, not a form: "Edit" opens the editor. Several recipes in one photo come one after another and are saved together. */
export function RecipeReviewScreen({
  about,
  recipes,
  sample,
}: {
  about: ImportState;
  recipes: RecipeReview[];
  /** Set when nothing of this was really read. */
  sample: string | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const save = useMutation({
    mutationKey: ["recipes"],
    scope: { id: "recipes" },
    mutationFn: (all: Reviewed[]) => saveReview(about.id, toSave(all)),
    onSuccess: (isMine, all) => {
      if (!isMine) toast({ text: SAVED_BEFORE });
      for (const one of recipes) setDraft(one.id, null);
      const [only] = all;
      router.replace(
        all.length === 1 && only ? `/recipes/${only.form.id}` : "/recipes",
      );
    },
    onError: (error) => toast({ text: failureText(error) }),
    onSettled: useSettle("recipes"),
  });
  const { item, isLast, place, done, skip } = useOneByOne(recipes, save.mutate);
  if (!item) return null;
  return (
    <OneRecipe
      key={item.id}
      about={about}
      sample={sample}
      review={item}
      place={place}
      button={isLast ? "Save" : "Next recipe"}
      isSaving={save.isPending || save.isSuccess}
      onDone={(form) => done({ review: item, form })}
      onSkip={skip}
    />
  );
}

function OneRecipe({
  about,
  sample,
  review,
  place,
  button,
  isSaving,
  onDone,
  onSkip,
}: {
  about: ImportState;
  sample: string | null;
  review: RecipeReview;
  place: string | null;
  button: string;
  isSaving: boolean;
  onDone: (form: RecipeForm) => void;
  onSkip?: () => void;
}) {
  const [read] = useState(() => formOf(review, about));
  const form = useDraft(review.id) ?? read;
  const { data: foods = [] } = useQuery(foodsQuery);
  const [isEditing, setEditing] = useState(false);
  const missing = missingIn(form);
  const { protein } = review;
  const { recipeUnits } = useHousehold();
  // Nobody wrote this one down before: there is nothing to compare it with.
  const units = about.sourceType === "ai" ? recipeUnits : null;
  const change = (next: RecipeForm) => setDraft(review.id, next);
  const note = (
    <>
      {FROM[about.sourceType]}, not saved yet
      {review.servings === null && form.servings === USUAL_SERVINGS
        ? ". It does not say for how many."
        : null}
      {place ? <span className="small block">{place}</span> : null}
      {sample ? <span className="small block">{sample}</span> : null}
    </>
  );
  return (
    <Page>
      <div className="bar">
        <CancelReview importId={about.id} backTo="/recipes" />
        <button
          type="button"
          className="link"
          onClick={() => {
            if (isEditing) change(takeTyped(form, foods));
            setEditing(!isEditing);
            window.scrollTo(0, 0);
          }}
        >
          {isEditing ? "Done" : "Edit"}
        </button>
      </div>
      {isEditing ? (
        <RecipeEditor value={form} onChange={change} note={note} />
      ) : (
        <FinishedRecipe
          form={form}
          onChange={change}
          note={note}
          units={units}
        />
      )}
      {protein ? (
        <ClosedSection title="Nutrition">
          <Row
            left={
              protein.perServingG === null
                ? ""
                : `${Math.round(protein.perServingG)} g`
            }
          >
            {protein.perServingG === null
              ? "Protein is not known for every food"
              : "Protein per serving"}
          </Row>
          {protein.raised.map(({ name, fromG, toG }) => (
            <Row
              key={name}
              left={inUnits(`${toG} g`, units)}
              note={`instead of ${inUnits(`${fromG} g`, units)}`}
            >
              {name.charAt(0).toUpperCase() + name.slice(1)}
            </Row>
          ))}
        </ClosedSection>
      ) : null}
      {onSkip ? (
        <div className="section pl-axis">
          <button
            type="button"
            className="link"
            disabled={isSaving}
            onClick={onSkip}
          >
            Leave this one out
          </button>
        </div>
      ) : null}
      <End>
        <button
          type="button"
          className="main"
          disabled={isSaving || (isEditing && missing !== null)}
          onClick={() => {
            // What is missing can only be typed into the editor.
            if (missing) return setEditing(true);
            const next = takeTyped(form, foods);
            change(next); // a second try is the same save, with the same new foods
            onDone(next);
          }}
        >
          {(isEditing ? null : missing) ?? (isSaving ? "Saving" : button)}
        </button>
      </End>
    </Page>
  );
}
