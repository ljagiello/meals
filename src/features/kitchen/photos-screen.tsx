"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MAX_PHOTOS } from "@/features/imports/new-import";
import { useStartImport } from "@/features/imports/start-import";
import { PhotoButton } from "@/ui/field";
import { BackBar, End, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { useToast } from "@/ui/toast";
import { ImportPhoto } from "./import-photo";
import {
  addPhotos,
  handOver,
  removePhoto,
  type TakenPhoto,
  tryAgain,
  useTakenPhotos,
} from "./taken-photos";
import { useSheet } from "./use-sheet";

const count = (n: number) => `${n} ${n === 1 ? "photo" : "photos"}`;

/** Up to ten photos in a row. Each is sent as it is taken; reading starts only with "Read 3 photos". */
export function PhotosScreen() {
  const photos = useTakenPhotos();
  const { start, isStarting } = useStartImport();
  const toast = useToast();
  const router = useRouter();
  const look = useSheet<{ photo: TakenPhoto; name: string }>();
  /** Tapped "Read 3 photos" while some were still being sent. */
  const [waitFor, setWaitFor] = useState<number | null>(null);

  const sent = photos.flatMap((p) => (p.status === "sent" ? [p.id] : []));
  const isSending = photos.some((photo) => photo.status === "sending");
  const readable = photos.filter((photo) => photo.status !== "failed").length;
  const isBusy = isStarting || waitFor !== null;
  const isFull = photos.length >= MAX_PHOTOS;

  useEffect(() => {
    handOver().catch(() => {}); // asked again before anything is read
  }, []);
  const read = async (photoIds: string[]) => {
    try {
      const importId = await handOver();
      if (importId) router.push(`/imports/${importId}`);
      else start({ kind: "stock", photoIds });
    } catch {
      toast({ text: "Nothing was sent. Check the connection and try again." });
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the end of the last upload counts
  useEffect(() => {
    if (waitFor === null || isSending) return;
    setWaitFor(null);
    if (sent.length === waitFor) void read(sent); // else one failed: its row says so
  }, [waitFor, isSending]);

  const add = (files: File[]) => {
    if (addPhotos(files) > 0)
      toast({
        text: `${count(MAX_PHOTOS)} at most.`,
      });
  };
  // On a slow phone somebody can take a photo before this page listens. It waits in its button, so it is picked up here.
  const page = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the page starts to listen
  useEffect(() => {
    const inputs =
      page.current?.querySelectorAll<HTMLInputElement>("input[type=file]") ??
      [];
    for (const input of inputs) {
      const files = [...(input.files ?? [])];
      input.value = "";
      if (files.length > 0) add(files);
    }
  }, []);
  const readButton = (className: "main" | "link") => (
    <button
      type="button"
      className={readable === 0 ? `${className} invisible` : className}
      disabled={isBusy}
      onClick={() => (isSending ? setWaitFor(readable) : void read(sent))}
    >
      {isBusy ? "Sending" : `Read ${count(readable)}`}
    </button>
  );

  return (
    <Page>
      <div className="contents" ref={page}>
        <BackBar href="/home" />
        <div className="pl-axis">
          <h1>Photograph food</h1>
          <p className="small pt-1.5">
            A few items per photo, fronts visible. No people, letters or
            medicine in the picture.
          </p>
        </div>
        <section className="section">
          {photos.map((photo, i) => {
            const name = `Photo ${i + 1}`;
            if (photo.status === "sent")
              return (
                <Row
                  key={photo.key}
                  left={
                    <ImportPhoto
                      id={photo.id}
                      size="thumb"
                      alt=""
                      className="ml-auto size-10 rounded-md object-cover"
                    />
                  }
                  onClick={() => look.show({ photo, name })}
                >
                  {name}
                </Row>
              );
            if (photo.status === "failed")
              return (
                <Row
                  key={photo.key}
                  note="not sent"
                  action="Try again"
                  onClick={() => tryAgain(photo)}
                >
                  {name}
                </Row>
              );
            return (
              <Row key={photo.key} note="sending">
                {name}
              </Row>
            );
          })}
          {isFull || isBusy ? null : (
            <div className="pl-axis">
              <PhotoButton multiple onPhotos={add}>
                Choose from your photos
              </PhotoButton>
            </div>
          )}
        </section>
        <End>
          {isFull ? (
            readButton("main")
          ) : (
            <>
              <PhotoButton camera className="main" onPhotos={add}>
                {photos.length === 0 ? "Take a photo" : "Next photo"}
              </PhotoButton>
              {readButton("link")}
            </>
          )}
        </End>
        <Sheet
          open={look.open}
          onClose={look.close}
          title={look.about?.name ?? ""}
        >
          {look.about?.photo.status === "sent" ? (
            <ImportPhoto
              id={look.about.photo.id}
              size="full"
              alt={look.about.name}
              className="mx-auto max-h-[60dvh] max-w-full rounded-[14px]"
            />
          ) : null}
          <div className="pl-axis">
            <button
              type="button"
              className="link"
              onClick={() => {
                if (look.about) removePhoto(look.about.photo);
                look.close();
              }}
            >
              Remove
            </button>
          </div>
        </Sheet>
      </div>
    </Page>
  );
}
