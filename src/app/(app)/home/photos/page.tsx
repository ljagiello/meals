import type { Metadata } from "next";
import { PhotosScreen } from "@/features/kitchen/photos-screen";

export const metadata: Metadata = { title: "Photograph food" };

export default function PhotosPage() {
  return <PhotosScreen />;
}
