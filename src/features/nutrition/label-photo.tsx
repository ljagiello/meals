"use client";

import type { ReactNode } from "react";
import { useStartImport } from "@/features/imports/start-import";
import { PhotoButton } from "@/ui/field";

/** A photo of the label for a food that exists already. It is read and reviewed on the import's own page. */
export function LabelPhoto({
  productId,
  children,
}: {
  productId: string;
  children: ReactNode;
}) {
  const { start, isStarting } = useStartImport();
  if (isStarting)
    return (
      <span className="small flex min-h-11 items-center">
        Sending the photo
      </span>
    );
  return (
    <PhotoButton
      camera
      onPhotos={(files) => start({ kind: "product", productId, files })}
    >
      {children}
    </PhotoButton>
  );
}
