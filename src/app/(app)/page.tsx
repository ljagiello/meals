import type { Metadata } from "next";
import { MealsScreen } from "@/features/meals/meals-screen";

export const metadata: Metadata = { title: "Meals" };

export default function MealsPage() {
  return <MealsScreen />;
}
