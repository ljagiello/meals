import { signOut } from "../login/actions";
export default function NotSetUp() {
  return (
    <main>
      <h1>This account isn&apos;t set up yet</h1>
      <p>You are signed in, but not part of the household.</p>
      <a href="/">Try again</a>
      <form action={signOut}>
        <button type="submit">Sign out</button>
      </form>
    </main>
  );
}
