import type { Metadata } from "next";
import { HouseholdPage } from "@/features/household/household-page";

export const metadata: Metadata = { title: "Household" };

export default function Household() {
  return <HouseholdPage />;
}
