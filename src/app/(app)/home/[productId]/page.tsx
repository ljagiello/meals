import type { Metadata } from "next";
import { Suspense } from "react";
import { FoodScreen } from "@/features/kitchen/food-screen";
import { BackBar, Page } from "@/ui/page";

export const metadata: Metadata = { title: "Food" };

type Props = PageProps<"/home/[productId]">;

async function Food({ params }: Props) {
  const { productId } = await params;
  return <FoodScreen productId={productId} />;
}

export default function FoodPage(props: Props) {
  return (
    <Suspense
      fallback={
        <Page>
          <BackBar href="/home" />
        </Page>
      }
    >
      <Food {...props} />
    </Suspense>
  );
}
