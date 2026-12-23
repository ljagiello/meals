import { createClient } from "@/lib/supabase/client";

/** The bucket refuses anything larger. */
const MAX_BYTES = 3_145_728;
/** Ten photos go to the model in one request. As base64 they must stay under 20 MB, the limit of Amazon Bedrock; Claude's own is 128 MB. */
const GOOD_BYTES = 1_400_000;

let last: Promise<unknown> = Promise.resolve();

/** A photo of 48 megapixels takes about 200 MB while it is open, so a phone gets them one at a time. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(work);
  last = mine.catch(() => {});
  return mine;
}

/** A new, smaller picture. Only pixels are copied, so nothing the camera wrote beside them (place, time, model) comes along. */
function shrink(
  source: HTMLImageElement | HTMLCanvasElement,
  width: number,
  height: number,
  maxEdge: number,
): HTMLCanvasElement {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas context");
  context.fillStyle = "white"; // a see-through screenshot would turn black
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function toJpeg(
  canvas: HTMLCanvasElement,
  qualities: number[],
): Promise<Blob> {
  let smallest: Blob | null = null;
  for (const quality of qualities) {
    const blob = await new Promise<Blob | null>((done) => {
      canvas.toBlob(done, "image/jpeg", quality);
    });
    if (!blob) throw new Error("Could not encode photo");
    if (blob.size <= GOOD_BYTES) return blob;
    smallest = blob;
  }
  if (smallest && smallest.size <= MAX_BYTES) return smallest;
  throw new Error("Photo is too large");
}

async function resize(file: File): Promise<{ full: Blob; thumb: Blob }> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  const canvases: HTMLCanvasElement[] = [];
  try {
    image.src = url;
    await image.decode(); // Safari 17+ also decodes HEIC here
    const full = shrink(image, image.naturalWidth, image.naturalHeight, 2000);
    canvases.push(full);
    const thumb = shrink(full, full.width, full.height, 480);
    canvases.push(thumb);
    return {
      full: await toJpeg(full, [0.85, 0.7, 0.5]),
      thumb: await toJpeg(thumb, [0.75]),
    };
  } finally {
    URL.revokeObjectURL(url);
    image.src = "";
    // Safari keeps the memory of a canvas until it is empty.
    for (const canvas of canvases) canvas.width = canvas.height = 0;
  }
}

/**
 * Makes two JPEGs without camera data, longest side 2,000 and 480 px, and stores them.
 * Returns the immutable photo id. The caller sends only this id to the server.
 * Paths are never written twice, so a second try gets a new id; what the first one left behind is cleaned up after a day.
 */
export async function uploadPhoto(
  file: File,
  bucket: "imports" | "recipe-photos",
): Promise<string> {
  const { full, thumb } = await inTurn(() => resize(file));
  const id = crypto.randomUUID();
  const storage = createClient().storage.from(bucket);
  const results = await Promise.all(
    Object.entries({ full, thumb }).map(([name, blob]) =>
      storage.upload(`${id}/${name}.jpg`, blob, {
        contentType: "image/jpeg",
        cacheControl: "31536000",
      }),
    ),
  );
  for (const { error } of results) if (error) throw error;
  return id;
}
