"use client";

import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import { createClient } from "@/lib/supabase/client";
import { Row } from "@/ui/row";

const WORDS = {
  recipe: { reading: "Reading a recipe", failed: "A recipe was not read" },
  stock: {
    reading: "Reading your photos",
    failed: "Your photos were not read",
  },
};

/** What is still being read or not saved yet, so nothing is lost when somebody leaves the page. Shows nothing when there is none. */
export function OpenImports({ kind }: { kind: "recipe" | "stock" }) {
  const { data = [] } = useQuery({
    queryKey: ["recipes", "imports", kind],
    queryFn: async () => {
      const { data, error } = await createClient()
        .from("imports")
        .select("id, status, title:draft->recipes->0->>title")
        .eq("kind", kind)
        .in("status", ["uploaded", "running", "ready", "failed"])
        .order("created_at", { ascending: false })
        .limit(3);
      if (error) throw error;
      return data;
    },
    refetchInterval: (query) =>
      query.state.data?.some((row) => row.status === "running") ? 4000 : false,
  });
  return data.map((row) => (
    <Row
      key={row.id}
      href={`/imports/${row.id}` as Route}
      note={row.status === "ready" ? "not saved yet" : undefined}
    >
      {row.status === "ready"
        ? (row.title ?? "Food in your photos")
        : row.status === "failed"
          ? WORDS[kind].failed
          : WORDS[kind].reading}
    </Row>
  ));
}
