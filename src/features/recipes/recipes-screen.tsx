"use client";

import type { Route } from "next";
import { useState } from "react";
import { madeOf } from "@/domain/needs";
import { MEAL_TABLES } from "@/features/cook/planned-meal";
import { AddRecipeField } from "@/features/imports/add-recipe-field";
import { OpenImports } from "@/features/imports/open-imports";
import { useRefetchOnChange } from "@/lib/live-query";
import { BackBar, Columns, Heading, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { NotLoaded } from "./not-loaded";
import { homeRemark } from "./recipe-list";
import { useRecipeList } from "./use-recipe-list";

export function RecipesScreen() {
  const [text, setText] = useState("");
  const { rows, isFailed, retry } = useRecipeList(text);
  useRefetchOnChange("meals", MEAL_TABLES);
  return (
    <Page wide>
      <BackBar href="/" inTopLine />
      <Heading>Recipes</Heading>
      <div className="wide:max-w-(--column)">
        <AddRecipeField onText={setText} />
        {text ? null : <OpenImports kind="recipe" />}
      </div>
      <Columns rows>
        {rows?.map((row) => (
          <Row
            key={row.id}
            href={`/recipes/${row.id}` as Route}
            left={row.minutes ? `${row.minutes} min` : ""}
            under={madeOf(row.needs)}
            note={homeRemark(row.needs)}
          >
            {row.name}
          </Row>
        ))}
      </Columns>
      {text.trim() ? (
        <Row
          href={`/recipes/new?q=${encodeURIComponent(text.trim())}` as Route}
          action="Search"
        >
          {text.trim()}
        </Row>
      ) : null}
      {isFailed ? <NotLoaded retry={retry} /> : null}
    </Page>
  );
}
