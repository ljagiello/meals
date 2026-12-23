import { createClient } from "@/lib/supabase/client";

async function toJpeg(
  file: File,
  maxEdge: number,
  quality: number,
): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode(); // Safari 17+ also decodes HEIC here
    const scale = Math.min(
      1,
      maxEdge / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No canvas context");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, "image/jpeg", quality),
    );
    if (!blob) throw new Error("Could not encode photo");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Returns the immutable photo id. The caller sends only this id to the server. */
export async function uploadPhoto(
  file: File,
  bucket: "imports" | "recipe-photos",
): Promise<string> {
  const id = crypto.randomUUID();
  const storage = createClient().storage.from(bucket);
  const sizes = [
    ["full", 2000, 0.85],
    ["thumb", 480, 0.75],
  ] as const;
  for (const [name, edge, quality] of sizes) {
    const { error } = await storage.upload(
      `${id}/${name}.jpg`,
      await toJpeg(file, edge, quality),
      {
        contentType: "image/jpeg",
        cacheControl: "31536000",
      },
    );
    if (error) throw error;
  }
  return id;
}
