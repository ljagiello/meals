import type { Metadata } from "next";
import { Suspense } from "react";
import { signInWithGoogle } from "./actions";

export const metadata: Metadata = { title: "Sign in" };

async function Problem({
  searchParams,
}: Pick<PageProps<"/login">, "searchParams">) {
  const { error } = await searchParams;
  if (!error) return null;
  return (
    <p className="pt-3" role="alert">
      {error === "denied"
        ? "This Google account can't open this app. Try another one."
        : "Google sign-in didn't work. Try again."}
    </p>
  );
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="page justify-center">
      <h1>Meals</h1>
      <Suspense>
        <Problem searchParams={searchParams} />
      </Suspense>
      <form className="pt-6" action={signInWithGoogle}>
        <button type="submit" className="main">
          Sign in with Google
        </button>
      </form>
    </main>
  );
}
