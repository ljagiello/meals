"use client";

import { useMutation } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { StockReview } from "@/features/kitchen/stock-review";
import { NotLoaded } from "@/features/recipes/not-loaded";
import { PhotoButton } from "@/ui/field";
import { BackBar, End, Heading, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { useToast } from "@/ui/toast";
import { CancelReview } from "./cancel-review";
import { emptyLabel, type LabelForm, labelForm } from "./label-form";
import { LabelReviewScreen } from "./label-review-screen";
import { importMessage, sampleText } from "./messages";
import { MAX_PHOTOS, MAX_TEXT } from "./new-import";
import { RecipeReviewScreen } from "./recipe-review-screen";
import { discardImport } from "./save-review";
import { useStartImport } from "./start-import";
import { type ImportState, useImport } from "./use-import";

const BACK: Record<ImportState["kind"], Route> = {
  recipe: "/recipes",
  product: "/home",
  stock: "/home",
};

/** One import, from "being read" to its review. The page can be left at any time and opened again. */
export function ImportScreen({
  id,
  samples,
}: {
  id: string;
  /** The server gives sample answers. */
  samples: boolean;
}) {
  const { data, isError, refetch } = useImport(id);
  if (data === undefined)
    return (
      <Page>
        <BackBar href="/" />
        {isError ? <NotLoaded retry={() => refetch()} /> : null}
      </Page>
    );
  if (data === null) return <Gone back="/">This is no longer here.</Gone>;
  const sample = samples && data.isSample ? sampleText(data.sourceType) : null;
  switch (data.status) {
    case "reading":
      return <Reading about={data} />;
    case "failed":
      return <Failed about={data} />;
    case "discarded":
      return <Gone back={BACK[data.kind]}>This was thrown away.</Gone>;
    case "saved":
      return <Saved about={data} />;
    case "ready":
      if (data.draft?.type === "recipe")
        return (
          <RecipeReviewScreen
            about={data}
            recipes={data.draft.recipes}
            sample={sample}
          />
        );
      if (data.draft?.type === "product")
        return (
          <LabelReviewScreen
            about={data}
            labels={data.draft.labels.map(labelForm)}
            sample={sample}
          />
        );
      return <StockReview importId={id} note={sample} />;
  }
}

const Gone = ({ back, children }: { back: Route; children: string }) => (
  <Page>
    <BackBar href={back} />
    <div className="pl-axis">
      <p>{children}</p>
    </div>
  </Page>
);

/** It may have been saved on the other phone a moment ago. */
function Saved({ about: { kind, draft, productId } }: { about: ImportState }) {
  const saved: { href: Route; name: string }[] =
    draft?.type === "recipe"
      ? draft.recipes.map((one) => ({
          href: `/recipes/${one.id}` as Route,
          name: one.title,
        }))
      : draft?.type === "product"
        ? draft.labels.map((one) => ({
            href: `/home/${productId ?? one.existing?.id ?? one.newId}` as Route,
            name: one.existing?.name ?? one.product.name,
          }))
        : [{ href: "/home", name: "Food at home" }];
  return (
    <Page>
      <BackBar href={BACK[kind]} />
      <Heading>Saved</Heading>
      {saved.map(({ href, name }) => (
        <Row key={href} href={href} action="Open">
          {name}
        </Row>
      ))}
    </Page>
  );
}

function readingTitle({ kind, sourceType }: ImportState): string {
  if (sourceType === "ai") return "Writing a recipe";
  if (sourceType === "link" || sourceType === "search")
    return "Reading the page";
  if (kind === "recipe") return "Reading the recipe";
  return kind === "product" ? "Reading the label" : "Reading your photos";
}

const Reading = ({ about }: { about: ImportState }) => (
  <Page>
    <BackBar href={BACK[about.kind]}>
      <CancelReview importId={about.id} backTo={BACK[about.kind]} />
    </BackBar>
    <div className="pl-axis" role="status">
      <h1>{readingTitle(about)}</h1>
      <p className="pt-1.5 text-soft">
        {about.photoIds.length > 1
          ? "This can take 4 minutes. You can leave this page."
          : "This can take a minute. You can leave this page."}
      </p>
    </div>
  </Page>
);

function Failed({ about }: { about: ImportState }) {
  const { id, kind, sourceType, sourceUrl, productId } = about;
  const { text, ways } = importMessage(
    about.errorCode,
    about.photoIds.length > 0,
  );
  const router = useRouter();
  const toast = useToast();
  const { refetch } = useImport(id);
  const { start, isStarting } = useStartImport();
  const [typed, setTyped] = useState<LabelForm | null>(null);
  const again = useMutation({
    mutationFn: async () => {
      const response = await fetch(`/api/imports/${id}`, { method: "POST" });
      if (!response.ok) throw new Error(`Not started: ${response.status}`);
      await refetch();
    },
    retry: false,
    onError: () =>
      toast({ text: "Nothing was sent. Check the connection and try again." }),
  });

  if (typed) return <LabelReviewScreen about={about} labels={[typed]} typed />;

  const byHand = () => {
    if (kind === "product" && !productId) return setTyped(emptyLabel());
    // What failed is not needed any more. If this fails, it only stays in the list of open imports.
    discardImport(id).catch(() => {});
    router.push(
      (kind === "recipe"
        ? `/recipes/${crypto.randomUUID()}/edit`
        : productId
          ? `/home/${productId}`
          : "/home") as Route,
    );
  };
  return (
    <Page>
      <BackBar href={BACK[kind]}>
        <CancelReview importId={id} backTo={BACK[kind]} />
      </BackBar>
      <div className="pl-axis" role="alert">
        <h1>{sourceType === "ai" ? "No recipe this time" : "Not read"}</h1>
        <p className="pt-1.5">{text}</p>
      </div>
      {ways.includes("paste") ? (
        <PasteText
          isSending={isStarting}
          onText={(pasted) =>
            start({ kind: "recipe", text: pasted, url: sourceUrl }, id)
          }
        />
      ) : null}
      <div className="section flex flex-col items-start pl-axis">
        {ways.includes("photo") ? (
          <PhotoButton
            multiple
            onPhotos={(all) => {
              const files = all.slice(0, MAX_PHOTOS);
              start(
                kind === "product"
                  ? { kind, files, productId: productId ?? undefined }
                  : { kind, files },
                id,
              );
            }}
          >
            {isStarting
              ? "Sending"
              : sourceUrl
                ? "Add a screenshot"
                : "New photo"}
          </PhotoButton>
        ) : null}
        <button type="button" className="link" onClick={byHand}>
          Type it in
        </button>
      </div>
      {ways.includes("again") ? (
        <End>
          <button
            type="button"
            className="main"
            disabled={again.isPending}
            onClick={() => again.mutate()}
          >
            {again.isPending ? "Starting" : "Try again"}
          </button>
        </End>
      ) : null}
    </Page>
  );
}

/** For a page that does not let us in: copy its text over. The recipe keeps the link. */
function PasteText({
  isSending,
  onText,
}: {
  isSending: boolean;
  onText: (text: string) => void;
}) {
  const [text, setText] = useState("");
  return (
    <form
      className="section pl-axis"
      onSubmit={(event) => {
        event.preventDefault();
        onText(text.trim());
      }}
    >
      <textarea
        className="field-sizing-content block max-h-[40dvh] min-h-22 w-full resize-none border-b border-line py-2.5 outline-0 focus:border-accent"
        aria-label="Text of the recipe"
        placeholder="Paste the text here"
        maxLength={MAX_TEXT}
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
      />
      {text.trim() ? (
        <button type="submit" className="link" disabled={isSending}>
          {isSending ? "Sending" : "Read this text"}
        </button>
      ) : null}
    </form>
  );
}
