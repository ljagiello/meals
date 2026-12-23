"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { z } from "zod";
import { cut } from "@/domain/clean-text";
import { useSheet } from "@/features/kitchen/use-sheet";
import { NotLoaded } from "@/features/recipes/not-loaded";
import { useRecipeList } from "@/features/recipes/use-recipe-list";
import { createClient } from "@/lib/supabase/client";
import { BackBar, Heading, Page } from "@/ui/page";
import { CheckRow, Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { AddRecipeField } from "./add-recipe-field";
import { importMessage } from "./messages";
import { linkIn, siteOf } from "./new-import";
import { OpenImports } from "./open-imports";
import { useStartImport } from "./start-import";

/** Everything a typed line can become: a saved recipe, a page on the web, a recipe written by AI, or one typed in. */
export function NewRecipeScreen({
  q,
  samples,
}: {
  q: string;
  /** The server gives sample answers. */
  samples: boolean;
}) {
  const url = linkIn(q);
  return (
    <Page>
      <BackBar href="/recipes" />
      <Heading>{url ? siteOf(url) : q || "New recipe"}</Heading>
      <AddRecipeField />
      {q === "" ? <OpenImports kind="recipe" /> : null}
      {url ? <ForLink url={url} /> : null}
      {q && !url ? <ForWords words={q} samples={samples} /> : null}
      {q ? null : <TypeIn title="" />}
    </Page>
  );
}

/** The editor opens empty for an id that is not saved yet. The id is made on the tap: the server would make another one. */
function TypeIn({ title }: { title: string }) {
  const router = useRouter();
  return (
    <Row
      action="Type"
      onClick={() =>
        router.push(
          `/recipes/${crypto.randomUUID()}/edit${title ? `?title=${encodeURIComponent(title)}` : ""}` as Route,
        )
      }
    >
      Type it in
    </Row>
  );
}

function ForLink({ url }: { url: string }) {
  const { start, isStarting } = useStartImport();
  const saved = useQuery({
    queryKey: ["recipes", "by-link", url],
    queryFn: async () => {
      const { data, error } = await createClient().rpc("find_recipe_by_url", {
        p_url: url,
      });
      if (error) throw error;
      return data[0] ?? null;
    },
  });
  if (saved.isError && saved.data === undefined)
    return <NotLoaded retry={() => saved.refetch()} />;
  if (saved.data === undefined) return null;
  if (saved.data)
    return (
      <>
        <p className="pt-1.5 pl-axis text-soft">You have this recipe.</p>
        <Row href={`/recipes/${saved.data.id}` as Route} action="Open it">
          {saved.data.title}
        </Row>
      </>
    );
  return (
    <Row
      action={isStarting ? "Sending" : "Read"}
      onClick={() => {
        if (!isStarting) start({ kind: "recipe", url });
      }}
    >
      This page
    </Row>
  );
}

const Found = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    hits: z.array(
      z.object({ title: z.string(), url: z.string(), site: z.string() }),
    ),
  }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

function ForWords({ words, samples }: { words: string; samples: boolean }) {
  const { rows } = useRecipeList(words);
  const { start, isStarting } = useStartImport();
  const wish = useSheet<true>();
  const [highProtein, setHighProtein] = useState(false);
  const search = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/recipes/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: cut(words, 200) }),
      });
      if (!response.ok) throw new Error(`Not searched: ${response.status}`);
      return Found.parse(await response.json());
    },
    retry: false,
  });
  const found = search.data;
  const problem = search.isError
    ? "Nothing was sent. Check the connection and try again."
    : found?.ok === false
      ? importMessage(found.code, false).text
      : found?.hits.length === 0
        ? "Nothing found. Try other words."
        : null;
  return (
    <>
      {rows?.map((row) => (
        <Row
          key={row.id}
          href={`/recipes/${row.id}` as Route}
          left={row.minutes ? `${row.minutes} min` : ""}
        >
          {row.name}
        </Row>
      ))}
      {samples && found?.ok ? (
        <p className="small pl-axis">Samples, not from the web.</p>
      ) : null}
      {found?.ok
        ? found.hits.map((hit) => (
            <Row
              key={hit.url}
              wrap
              note={hit.site}
              onClick={() => {
                if (!isStarting)
                  start({ kind: "recipe", url: hit.url, found: "search" });
              }}
            >
              {hit.title}
            </Row>
          ))
        : null}
      <div role="status">
        {problem ? <p className="py-1.5 pl-axis">{problem}</p> : null}
      </div>
      {found?.ok && found.hits.length > 0 ? null : (
        <Row
          action={search.isPending ? "Searching" : "Search"}
          onClick={() => {
            if (!search.isPending) search.mutate();
          }}
        >
          Search the web
        </Row>
      )}
      <Row action="Write" onClick={() => wish.show(true)}>
        Write one with AI
      </Row>
      <TypeIn title={words} />
      <Sheet
        open={wish.open}
        onClose={wish.close}
        title={words}
        closeLabel="Cancel"
      >
        <CheckRow
          checked={highProtein}
          onToggle={() => setHighProtein(!highProtein)}
        >
          High protein
        </CheckRow>
        <div className="section">
          <button
            type="button"
            className="main"
            disabled={isStarting}
            onClick={() =>
              start({
                kind: "recipe",
                wish: cut(words, 300),
                highProtein,
              })
            }
          >
            {isStarting ? "Sending" : "Write a recipe"}
          </button>
        </div>
      </Sheet>
    </>
  );
}
