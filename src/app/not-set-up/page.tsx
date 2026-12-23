import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getAccount } from "@/lib/auth";
import { signOut } from "../login/actions";

export const metadata: Metadata = { title: "Not set up yet" };

async function Account() {
  await connection();
  const account = await getAccount();
  if (!account) redirect("/login");
  if (account.isMember) redirect("/");
  return <p className="pt-3 break-words">{account.email}</p>;
}

/** A signed-in account outside the household. It gets no data; the database refuses it everywhere. */
export default function NotSetUpPage() {
  return (
    <main className="page justify-center">
      <h1>This account isn’t set up yet</h1>
      <Suspense>
        <Account />
      </Suspense>
      <div className="pt-6">
        {/* A full page load on purpose: it asks the server again. */}
        <a className="main" href="/not-set-up">
          Check again
        </a>
        <form action={signOut}>
          <button type="submit" className="link w-full justify-center">
            Use another account
          </button>
        </form>
      </div>
    </main>
  );
}
