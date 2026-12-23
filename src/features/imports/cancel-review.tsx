"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { failureText } from "@/lib/outcome";
import { Sheet } from "@/ui/sheet";
import { useToast } from "@/ui/toast";
import { discardImport } from "./save-review";

/** "Cancel" in the top bar of a review. It asks once, because the draft and its photos are gone afterwards. */
export function CancelReview({
  importId,
  backTo,
}: {
  importId: string;
  backTo: Route;
}) {
  const [asking, setAsking] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const client = useQueryClient();
  const discard = useMutation({
    mutationFn: () => discardImport(importId),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["recipes"] });
      router.replace(backTo);
    },
    onError: (error) => toast({ text: failureText(error) }),
  });
  return (
    <>
      <button type="button" className="link" onClick={() => setAsking(true)}>
        Cancel
      </button>
      <Sheet
        open={asking}
        onClose={() => setAsking(false)}
        title="Throw this away?"
        closeLabel="Keep it"
      >
        <div className="section">
          <button
            type="button"
            className="main"
            disabled={discard.isPending}
            onClick={() => discard.mutate()}
          >
            Throw away
          </button>
        </div>
      </Sheet>
    </>
  );
}
