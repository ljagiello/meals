"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import type { Per100g } from "@/domain/drafts";
import { useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { Sheet } from "@/ui/sheet";
import { useToast } from "@/ui/toast";
import { type TypedLabel, typedToPer100g } from "./food-numbers";

/** In the order of a US label. */
const FIELDS: { key: keyof TypedLabel; name: string; unit: string }[] = [
  { key: "serving", name: "Serving", unit: "g" },
  { key: "kcal", name: "Calories", unit: "kcal" },
  { key: "fatG", name: "Fat", unit: "g" },
  { key: "carbsG", name: "Carbs, with fiber", unit: "g" },
  { key: "fiberG", name: "Fiber", unit: "g" },
  { key: "proteinG", name: "Protein", unit: "g" },
];
const EMPTY: TypedLabel = {
  serving: "100",
  kcal: "",
  fatG: "",
  carbsG: "",
  fiberG: "",
  proteinG: "",
};

/** The numbers of a label, typed in. They replace whatever the food had, and what is planned from today on follows. */
export function TypeNumbers({
  productId,
  open,
  onClose,
}: {
  productId: string;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const settle = useSettle("nutrition");
  const [typed, setTyped] = useState(EMPTY);
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => {
    setTyped(EMPTY);
    setProblem(null);
    onClose();
  };
  const save = useMutation({
    mutationKey: ["nutrition"],
    scope: { id: "nutrition" },
    mutationFn: async (food: Per100g) => {
      const { error } = await createClient().rpc("set_product_nutrition", {
        p_product_id: productId,
        p_source: "manual",
        p: {
          kcal: food.kcal,
          protein_g: food.proteinG,
          carbs_g: food.carbsG,
          fat_g: food.fatG,
          fiber_g: food.fiberG,
        },
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ text: "Saved" });
      close();
    },
    // The sheet stays open, with everything that was typed.
    onError: (error) => setProblem(failureText(error)),
    onSettled: settle,
  });
  return (
    <Sheet
      open={open}
      onClose={close}
      title="Numbers on the label"
      closeLabel="Cancel"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const result = typedToPer100g(typed);
          if ("problem" in result) return setProblem(result.problem);
          setProblem(null);
          save.mutate(result.per100g);
        }}
      >
        {FIELDS.map(({ key, name, unit }) => (
          <label className="row" key={key}>
            <span className="what">{name}</span>
            <input
              inputMode="decimal"
              autoComplete="off"
              className="h-11 w-20 border-b border-line bg-transparent focus:border-accent text-right outline-0"
              value={typed[key]}
              onChange={(event) =>
                setTyped({ ...typed, [key]: event.currentTarget.value })
              }
            />
            <span className="note w-7">{unit}</span>
          </label>
        ))}
        {problem ? (
          <p className="small pt-2" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="section">
          <button type="submit" className="main" disabled={save.isPending}>
            Save
          </button>
        </div>
      </form>
    </Sheet>
  );
}
