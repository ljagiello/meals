"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CancelReview } from "@/features/imports/cancel-review";
import { discardImport, saveReview } from "@/features/imports/save-review";
import { useImport } from "@/features/imports/use-import";
import { NotLoaded } from "@/features/recipes/not-loaded";
import { useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { AddField } from "@/ui/field";
import { End, Page } from "@/ui/page";
import { CheckRow, Choices, Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { useToast } from "@/ui/toast";
import type { SavedFood } from "./foods";
import { ImportPhoto } from "./import-photo";
import {
  type Answer,
  amountWord,
  type Found,
  firstAnswer,
  foundName,
  type Identity,
  morePacks,
  named,
  questionOf,
  questionText,
  reviewInput,
  reviewOrder,
  tapped,
} from "./review";
import { THERE } from "./stock";
import { useSheet } from "./use-sheet";
import { useSavedFoods } from "./use-stock";

/** The review of food photos, shown by /imports/[id] once they are read. */
export function StockReview({
  importId,
  note = null,
}: {
  importId: string;
  /** One quiet line under the title. */
  note?: string | null;
}) {
  const { data } = useImport(importId);
  const { data: foods, isError, isPaused, refetch } = useSavedFoods();
  if (data?.status !== "ready" || data.draft?.type !== "stock") return null;
  if (!foods)
    return (
      <Page>
        <div className="bar">
          <CancelReview importId={importId} backTo="/home" />
        </div>
        {isError || isPaused ? <NotLoaded retry={() => refetch()} /> : null}
      </Page>
    );
  return (
    <Review
      importId={importId}
      photoIds={data.photoIds}
      items={data.draft.items}
      unusable={data.draft.unusablePhotos}
      foods={foods}
      note={note}
    />
  );
}

function Review({
  importId,
  photoIds,
  items,
  unusable,
  foods,
  note,
}: {
  importId: string;
  photoIds: string[];
  items: Found[];
  unusable: number[];
  foods: SavedFood[];
  note: string | null;
}) {
  const [answers, setAnswers] = useState(() => items.map(firstAnswer));
  const [newIds] = useState(() => items.map(() => crypto.randomUUID()));
  const asked = useSheet<number>();
  const looked = useSheet<number>();
  const router = useRouter();
  const toast = useToast();
  const settle = useSettle("kitchen");
  const save = useMutation({
    mutationKey: ["kitchen"],
    scope: { id: "kitchen" },
    mutationFn: () =>
      saveReview(importId, reviewInput(items, answers, foods, newIds)),
    onSuccess: () => router.replace("/home"),
    onError: (error) => toast({ text: failureText(error) }),
    onSettled: settle,
  });
  const startOver = useMutation({
    mutationFn: () => discardImport(importId),
    onSuccess: () => router.replace("/home/photos"),
    onError: (error) => toast({ text: failureText(error) }),
  });

  const answer = (index: number, change: Partial<Answer>) =>
    setAnswers((old) =>
      old.map((other, i) => (i === index ? { ...other, ...change } : other)),
    );
  const many = photoIds.length > 1;
  const about = asked.about === null ? undefined : items[asked.about];
  const aboutAnswer = asked.about === null ? undefined : answers[asked.about];
  const settleQuestion = (change: Partial<Answer>) => {
    if (asked.about !== null)
      answer(asked.about, { ...change, looked: true, include: true });
    asked.close();
  };

  return (
    <Page>
      <div className="bar">
        <CancelReview importId={importId} backTo="/home" />
      </div>
      <div className="sticky top-0 z-1 bg-ground pb-3">
        <div className="flex snap-x snap-mandatory gap-2 overflow-x-auto">
          {photoIds.map((id, i) => (
            <button
              key={id}
              type="button"
              className={`shrink-0 snap-center ${many ? "w-11/12" : "w-full"}`}
              onClick={() => looked.show(i)}
            >
              <ImportPhoto
                id={id}
                size="full"
                alt={`Photo ${i + 1}`}
                className="h-[190px] w-full rounded-[14px] object-cover"
              />
            </button>
          ))}
        </div>
      </div>
      <div className="pl-axis">
        <h1>{many ? "In your photos" : "In your photo"}</h1>
        {note ? <p className="small">{note}</p> : null}
        {unusable.map((n) => (
          <p key={n} className="small">
            {many ? `Photo ${n}` : "This photo"} is too blurry to read.
          </p>
        ))}
        {items.length === 0 ? (
          <p className="pt-1.5 text-soft">No food found.</p>
        ) : null}
      </div>
      <section className="pt-1">
        {reviewOrder(items).map((index) => {
          const item = items[index];
          const now = answers[index];
          if (!item || !now) return null;
          const question = questionOf(item, now);
          const name = now.what?.name ?? foundName(item);
          if (question)
            return (
              <Row
                key={index}
                action={questionText(item, question)}
                onClick={() =>
                  question === "amount" && item.suggested
                    ? answer(index, {
                        amount: { ...item.suggested, isRough: false },
                        looked: true,
                      })
                    : asked.show(index)
                }
              >
                {name}
              </Row>
            );
          return (
            <CheckRow
              key={index}
              checked={now.include}
              onToggle={() => answer(index, tapped(item, now))}
              left={amountWord(now.amount)}
              note={now.what?.kind === "new" ? "new" : undefined}
            >
              {name}
            </CheckRow>
          );
        })}
      </section>
      <End>
        {items.length === 0 ? (
          <button
            type="button"
            className="main"
            disabled={startOver.isPending || startOver.isSuccess}
            onClick={() => startOver.mutate()}
          >
            New photos
          </button>
        ) : (
          <button
            type="button"
            className="main"
            disabled={save.isPending || save.isSuccess}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Saving" : "Save"}
          </button>
        )}
      </End>

      <Sheet
        open={asked.open}
        onClose={asked.close}
        title={about ? foundName(about) : ""}
      >
        {about && aboutAnswer ? (
          <>
            <PhotoOf item={about} photoIds={photoIds} />
            {about.needsLook ? (
              <WhichOne item={about} foods={foods} onPick={settleQuestion} />
            ) : (
              <Choices label="Seen twice">
                <CheckRow
                  role="radio"
                  checked={aboutAnswer.packs === "same"}
                  onToggle={() =>
                    settleQuestion({ packs: "same", amount: THERE })
                  }
                >
                  Same pack
                </CheckRow>
                <CheckRow
                  role="radio"
                  checked={aboutAnswer.packs === "more"}
                  onToggle={() =>
                    settleQuestion({ packs: "more", amount: morePacks(about) })
                  }
                >
                  More than one
                </CheckRow>
              </Choices>
            )}
          </>
        ) : null}
      </Sheet>
      <Sheet
        open={looked.open}
        onClose={looked.close}
        title={`Photo ${(looked.about ?? 0) + 1}`}
      >
        <ImportPhoto
          id={photoIds[looked.about ?? 0] ?? ""}
          size="full"
          alt=""
          className="mx-auto max-h-[70dvh] max-w-full rounded-[14px]"
        />
      </Sheet>
    </Page>
  );
}

/** The photo that shows this food, so nobody has to look for it. */
function PhotoOf({ item, photoIds }: { item: Found; photoIds: string[] }) {
  const id = photoIds[(item.draft.photoNumbers[0] ?? 1) - 1];
  return id ? (
    <ImportPhoto
      id={id}
      size="full"
      alt=""
      className="mx-auto mb-2 max-h-[34dvh] max-w-full rounded-[14px]"
    />
  ) : null;
}

/** Similar foods they have, the name that was read, or another name. */
function WhichOne({
  item,
  foods,
  onPick,
}: {
  item: Found;
  foods: SavedFood[];
  onPick: (change: Partial<Answer>) => void;
}) {
  const options: Identity[] = item.alternatives.map((food) => ({
    kind: "saved",
    ...food,
  }));
  if (
    item.match.kind === "existing" &&
    !item.alternatives.some(
      (food) =>
        item.match.kind === "existing" && food.id === item.match.productId,
    )
  )
    options.unshift({
      kind: "saved",
      id: item.match.productId,
      name: item.match.name,
    });
  if (item.match.kind === "new")
    options.push({ kind: "new", name: item.match.product.name });
  return (
    <>
      <Choices label={`Which one is ${item.draft.name}?`}>
        {options.map((what) => (
          <CheckRow
            key={what.kind === "saved" ? what.id : "new"}
            role="radio"
            checked={false}
            note={what.kind === "new" ? "new" : undefined}
            onToggle={() => onPick({ what })}
          >
            {what.name}
          </CheckRow>
        ))}
      </Choices>
      <AddField
        label="Another name"
        placeholder="Another name"
        onSubmit={(text) => onPick({ what: named(text, foods) })}
      />
    </>
  );
}
