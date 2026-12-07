import { useState, type SubmitEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "./auth-client";

/**
 * Email and password sign-in and sign-up in one form (optional; see ./deployment.ts). A successful
 * sign-in or sign-up loads `returnTo` with a full page load, so the session is read afresh.
 */
export function PasswordForm({ returnTo = "/home" }: { returnTo?: string }) {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    const { error: failure } = mode === "sign-in"
      ? await authClient.signIn.email({ email, password })
      : await authClient.signUp.email({ name, email, password });
    if (failure) {
      setError(failure.message ?? "Could not sign in.");
      setBusy(false);
      return;
    }
    window.location.assign(returnTo);
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex w-full max-w-xs flex-col gap-3 text-left">
      {mode === "sign-up" ? (
        <Input aria-label="Name" placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} required autoComplete="name" />
      ) : null}
      <Input aria-label="Email" type="email" placeholder="Email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" />
      <Input aria-label="Password" type="password" placeholder="Password" value={password} onChange={(event) => setPassword(event.target.value)} required
        autoComplete={mode === "sign-in" ? "current-password" : "new-password"} />
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" disabled={busy}>
        {busy ? <Spinner /> : null}
        {mode === "sign-in" ? "Sign in with email" : "Create account"}
      </Button>
      <Button type="button" variant="link" size="sm" onClick={() => setMode(mode === "sign-in" ? "sign-up" : "sign-in")}>
        {mode === "sign-in" ? "Create an account" : "I have an account"}
      </Button>
    </form>
  );
}
