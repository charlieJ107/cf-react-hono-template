import { useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { toast } from "sonner";
import { brand } from "@/app/brand";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { emailAndPassword, PasswordForm, type ReturnToState, safeReturnTo, signInWithZhuolingSpace } from "@/features/auth";

/** Public entry point. Rendered under GuestOnly, so visitors here are always signed out. */
export function LandingPage() {
  // A protected page passes its path in router state; a backend redirect (an OAuth callback of the API)
  // can only pass it as `?returnTo=`. After sign-in the auth server redirects the browser there.
  const [search] = useSearchParams();
  const returnTo = (useLocation().state as ReturnToState)?.returnTo ?? safeReturnTo(search.get("returnTo"));
  const [starting, setStarting] = useState(false);

  async function signIn() {
    setStarting(true);
    try {
      // On success the browser navigates away to auth.zhuoling.space.
      await signInWithZhuolingSpace(returnTo);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to start sign-in");
      setStarting(false);
    }
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 p-6 text-center">
      <img src={brand.logo} alt="" className="size-16" />
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold">{brand.name}</h1>
        <p className="text-muted-foreground">{brand.tagline}</p>
      </div>
      {returnTo ? <p className="text-sm text-muted-foreground">Sign in to continue.</p> : null}
      <Button size="lg" disabled={starting} onClick={() => void signIn()}>
        {starting ? <Spinner /> : null}
        Sign in
      </Button>
      {emailAndPassword ? <PasswordForm returnTo={returnTo} /> : null}
    </main>
  );
}
