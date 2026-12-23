"use client";

// The photos taken but not read yet. They live outside the page, so an upload goes on when the page is left, and in the
// session storage, because an iPhone may drop the page while its camera is open.
import { useSyncExternalStore } from "react";
import { MAX_PHOTOS } from "@/features/imports/new-import";
import { createClient } from "@/lib/supabase/client";
import { uploadPhoto } from "@/lib/upload-photo";

export type TakenPhoto = { key: string } & (
  | { status: "sending" | "failed"; file: File }
  | { status: "sent"; id: string; at: number }
);

/** The clean-up removes photos of no import after 24 hours, so older ones may be gone. */
const KEEP_MS = 12 * 3_600_000;
const NAME = "food-photos";
const NONE: TakenPhoto[] = [];

let photos: TakenPhoto[] | null = null;
const listeners = new Set<() => void>();

function load(): TakenPhoto[] {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(NAME) ?? "[]");
    if (!Array.isArray(kept)) return NONE;
    return kept
      .filter(
        (photo): photo is { id: string; at: number } =>
          typeof photo?.id === "string" &&
          typeof photo.at === "number" &&
          Date.now() - photo.at < KEEP_MS,
      )
      .slice(0, MAX_PHOTOS)
      .map(({ id, at }) => ({ key: id, status: "sent", id, at }));
  } catch {
    return NONE; // storage is blocked, or it holds something else
  }
}

const current = (): TakenPhoto[] => {
  photos ??= load();
  return photos;
};

function change(next: TakenPhoto[]) {
  photos = next;
  const sent = next.flatMap((photo) =>
    photo.status === "sent" ? [{ id: photo.id, at: photo.at }] : [],
  );
  try {
    sessionStorage.setItem(NAME, JSON.stringify(sent));
  } catch {
    // storage is blocked: the photos are only lost if the page reloads
  }
  for (const listener of listeners) listener();
}

const put = (photo: TakenPhoto) =>
  change(current().map((other) => (other.key === photo.key ? photo : other)));
const has = (key: string) => current().some((photo) => photo.key === key);

function deleteFiles(id: string) {
  void createClient()
    .storage.from("imports")
    .remove([`${id}/full.jpg`, `${id}/thumb.jpg`]); // if this fails, the daily clean-up takes them
}

async function send(key: string, file: File) {
  try {
    const id = await uploadPhoto(file, "imports");
    if (has(key)) put({ key, status: "sent", id, at: Date.now() });
    else deleteFiles(id);
  } catch {
    if (has(key)) put({ key, status: "failed", file });
  }
}

/** Sends each photo at once. Returns how many did not fit any more. */
export function addPhotos(files: File[]): number {
  const taken = files
    .slice(0, MAX_PHOTOS - current().length)
    .map((file) => ({ key: crypto.randomUUID(), file }));
  change([
    ...current(),
    ...taken.map((photo) => ({ ...photo, status: "sending" as const })),
  ]);
  for (const { key, file } of taken) void send(key, file);
  return files.length - taken.length;
}

export function tryAgain(photo: TakenPhoto) {
  if (photo.status !== "failed") return;
  put({ ...photo, status: "sending" });
  void send(photo.key, photo.file);
}

/** Its files go at once, too: somebody may have seen a letter in the picture. */
export function removePhoto(photo: TakenPhoto) {
  change(current().filter((other) => other.key !== photo.key));
  if (photo.status === "sent") deleteFiles(photo.id);
}

/**
 * Forgets the photos that already belong to an import and returns that import. The answer to "Read 3 photos" can get lost on
 * a bad connection; asking here first means that the same photos are never read, and paid for, twice.
 */
export async function handOver(): Promise<string | null> {
  const ids = current().flatMap((photo) =>
    photo.status === "sent" ? [photo.id] : [],
  );
  if (ids.length === 0) return null;
  const { data, error } = await createClient()
    .from("imports")
    .select("id, photo_ids")
    .overlaps("photo_ids", ids)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  change(
    current().filter(
      (photo) => photo.status !== "sent" || !data.photo_ids.includes(photo.id),
    ),
  );
  return data.id;
}

export const useTakenPhotos = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    current,
    () => NONE,
  );
