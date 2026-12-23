"use client";

import { useMutation } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { uploadPhoto } from "@/lib/upload-photo";
import { useToast } from "@/ui/toast";
import type { NewImport } from "./new-import";
import { discardImport } from "./save-review";

type Photos =
  | { files: File[]; photoIds?: undefined }
  /** Uploaded before with uploadPhoto(file, "imports"). */
  | { photoIds: string[]; files?: undefined };

export type ImportSource =
  /** Food at home, 1 to 10 photos. */
  | ({ kind: "stock" } & Photos)
  /** A nutrition label. With productId for a food that exists already. */
  | ({ kind: "product"; productId?: string } & Photos)
  | ({ kind: "recipe" } & Photos)
  | { kind: "recipe"; url: string; found?: "search" }
  /** `url` = the page the text was copied from. */
  | { kind: "recipe"; text: string; url?: string | null }
  | { kind: "recipe"; wish: string; highProtein: boolean };

/** One after the other: a phone has little memory for ten large photos at once. */
async function upload(files: File[]) {
  const ids: string[] = [];
  for (const file of files) ids.push(await uploadPhoto(file, "imports"));
  return ids;
}

/** Sends a new import to the server. "exists" = this page was imported before, nothing was started. */
async function send(
  source: ImportSource,
): Promise<{ id: string; exists: boolean }> {
  const id = crypto.randomUUID();
  let body: NewImport;
  if ("wish" in source)
    body = {
      from: "ai",
      id,
      text: source.wish,
      highProtein: source.highProtein,
    };
  else if ("text" in source)
    body = { from: "text", id, text: source.text, url: source.url ?? null };
  else if ("url" in source)
    body = { from: source.found ?? "link", id, url: source.url };
  else
    body = {
      from: "photo",
      id,
      kind: source.kind,
      photoIds: source.photoIds ?? (await upload(source.files)),
      productId: ("productId" in source ? source.productId : null) ?? null,
    };
  const response = await fetch("/api/imports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Import not started: ${response.status}`);
  return { id, exists: response.status === 200 };
}

/**
 * Uploads the photos, creates the import, starts the reading and opens /imports/[id].
 * On failure it says so and stays on the page.
 */
export function useStartImport() {
  const router = useRouter();
  const toast = useToast();
  const { mutate, isPending } = useMutation({
    mutationFn: ({ source }: { source: ImportSource; instead?: string }) =>
      send(source),
    retry: false,
    onSuccess: ({ id, exists }, { source, instead }) => {
      // The one that failed is of no use any more. If this fails, it only stays in the list of open imports.
      if (instead) discardImport(instead).catch(() => {});
      router.push(
        exists && "url" in source && source.url
          ? (`/recipes/new?q=${encodeURIComponent(source.url)}` as Route)
          : `/imports/${id}`,
      );
    },
    onError: () =>
      toast({ text: "Nothing was sent. Check the connection and try again." }),
  });
  return {
    /** `instead` = a failed import that this one replaces. */
    start: (source: ImportSource, instead?: string) =>
      mutate({ source, instead }),
    isStarting: isPending,
  };
}
