import type { Metadata } from "next";
import { HomeScreen } from "@/features/kitchen/home-screen";

export const metadata: Metadata = { title: "At home" };

export default function HomePage() {
  return <HomeScreen />;
}
