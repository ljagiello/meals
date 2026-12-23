import type { Metadata } from "next";
import { EarlierScreen } from "@/features/meals/earlier-screen";

export const metadata: Metadata = { title: "Earlier meals" };

export default function EarlierPage() {
  return <EarlierScreen />;
}
