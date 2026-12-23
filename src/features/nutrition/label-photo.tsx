"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { uploadPhoto } from "@/lib/upload-photo";
import { PhotoButton } from "@/ui/field";
import { useToast } from "@/ui/toast";

/** "Add a photo of the label" for a food that exists already. The numbers are read and reviewed on the import's own page. */
export function LabelPhoto({
  productId,
  children,
}: {
  productId: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const toast = useToast();
  const start = useMutation({
    mutationKey: ["nutrition"],
    scope: { id: "nutrition" },
    mutationFn: async (photo: File) => {
      const photoId = await uploadPhoto(photo, "imports");
      const { data, error } = await createClient()
        .from("imports")
        .insert({
          kind: "product",
          photo_ids: [photoId],
          product_id: productId,
        })
        .select("id")
        .single();
      if (error) throw error;
      return data.id;
    },
    onSuccess: (id) => router.push(`/imports/${id}`),
    onError: (error) => toast({ text: failureText(error) }),
  });
  if (start.isPending) return <span className="note">Sending the photo…</span>;
  return (
    <PhotoButton
      camera
      onPhotos={([photo]) => {
        if (photo) start.mutate(photo);
      }}
    >
      {children}
    </PhotoButton>
  );
}
