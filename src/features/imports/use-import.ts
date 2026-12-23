"use client";

import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { createClient } from "@/lib/supabase/client";
import { StoredDraft } from "./stored-draft";

/** The address of an import photo, for a plain <img>. */
export const importPhoto = (photoId: string, size: "full" | "thumb") =>
  `/api/imports/photos/${photoId}/${size}`;

/** The route may work for five minutes. After six, nobody is working on it any more. */
const GIVE_UP_MS = 6 * 60_000;

export type ImportState = {
  id: string;
  kind: "recipe" | "product" | "stock";
  sourceType: "photo" | "text" | "link" | "search" | "ai";
  sourceUrl: string | null;
  photoIds: string[];
  productId: string | null;
  status: "reading" | "ready" | "failed" | "saved" | "discarded";
  errorCode: string | null;
  draft: StoredDraft | null;
  /** A fixed sample answered, not AI. Only possible on the local stack. */
  isSample: boolean;
};

async function loadImport(id: string): Promise<ImportState | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const { data, error } = await createClient()
    .from("imports")
    .select(
      "id, kind, source_type, source_url, photo_ids, product_id, status, error_code, draft, model, started_at, created_at",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const since = Date.now() - Date.parse(data.started_at ?? data.created_at);
  const waiting = data.status === "uploaded" || data.status === "running";
  const lost = waiting && since > GIVE_UP_MS;
  const draft = data.draft ? StoredDraft.safeParse(data.draft) : null;
  const unreadable = data.status === "ready" && !draft?.success;
  return {
    id: data.id,
    kind: data.kind as ImportState["kind"],
    sourceType: data.source_type as ImportState["sourceType"],
    sourceUrl: data.source_url,
    photoIds: data.photo_ids,
    productId: data.product_id,
    status:
      lost || unreadable
        ? "failed"
        : waiting
          ? "reading"
          : (data.status as ImportState["status"]),
    errorCode: lost ? "timeout" : unreadable ? "bad_output" : data.error_code,
    draft: draft?.success ? draft.data : null,
    isSample: data.model === "sample",
  };
}

/** One import. While it is being read, it is asked again every two seconds, so the page can be left and opened again. */
export const useImport = (id: string) =>
  useQuery({
    queryKey: ["recipes", "import", id],
    queryFn: () => loadImport(id),
    refetchInterval: (query) =>
      query.state.data?.status === "reading" ? 2000 : false,
  });
