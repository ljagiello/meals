import type { Metadata } from "next";
import { ShoppingScreen } from "@/features/shopping/shopping-screen";

export const metadata: Metadata = { title: "Shopping" };

export default function ShoppingPage() {
  return <ShoppingScreen />;
}
