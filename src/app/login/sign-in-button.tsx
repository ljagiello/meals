"use client";

import { useFormStatus } from "react-dom";

export function SignInButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="main" disabled={pending}>
      {pending ? "Opening Google" : "Sign in with Google"}
    </button>
  );
}
