import { Suspense } from "react";
import { EditScreen } from "@/features/recipes/edit-screen";

export default function EditRecipePage({
  params,
  searchParams,
}: PageProps<"/recipes/[id]/edit">) {
  return (
    <Suspense>
      {Promise.all([params, searchParams]).then(([{ id }, { title, line }]) => (
        <EditScreen
          key={id}
          id={id}
          title={typeof title === "string" ? title : ""}
          asked={typeof line === "string" ? line : undefined}
        />
      ))}
    </Suspense>
  );
}
