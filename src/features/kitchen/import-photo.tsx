import { importPhoto } from "@/features/imports/use-import";

/** One of our own photos of food. If it cannot be loaded, only its place stays empty. */
export function ImportPhoto({
  id,
  size,
  alt,
  className,
}: {
  id: string;
  size: "full" | "thumb";
  alt: string;
  className: string;
}) {
  return (
    // biome-ignore lint/performance/noImgElement: private photos in the right size already; the image service must not see them
    <img src={importPhoto(id, size)} alt={alt} className={className} />
  );
}
