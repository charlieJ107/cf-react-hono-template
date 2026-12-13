import { useEffect } from "react";
import { Navigate, Outlet, useLocation, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { FullPageSpinner } from "@/components/full-page-spinner";
import { authClient } from "./auth-client";
import { isBackendPath, safeReturnTo } from "./return-to";

/** Router state passed to "/" when a protected route bounces an anonymous visitor. */
export type ReturnToState = { returnTo?: string } | null;

/**
 * Layout route for everything behind sign-in. The only place that decides
 * "pending / signed in / signed out / session check failed" for protected pages.
 */
export function RequireAuth() {
  const { data: session, isPending, error, refetch } = authClient.useSession();
  const location = useLocation();

  if (isPending) return <FullPageSpinner />;

  if (error) {
    return (
      <div className="flex min-h-svh items-center justify-center p-4">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Couldn't check your session</CardTitle>
            <CardDescription>The server didn't respond as expected. Please try again.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button onClick={() => void refetch()}>Retry</Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  if (!session) {
    const returnTo = location.pathname + location.search + location.hash;
    return <Navigate to="/" replace state={{ returnTo } satisfies ReturnToState} />;
  }

  return <Outlet />;
}

/** A full navigation to a backend path (such as an OAuth callback served by the API), which the router cannot reach. */
function Leave({ to }: { to: string }) {
  useEffect(() => { window.location.replace(to); }, [to]);
  return null;
}

/**
 * Layout route for signed-out-only pages (the landing page). Signed-in users go straight to the
 * app, or to a safe `?returnTo=` path (see safeReturnTo): a backend path by a full navigation.
 */
export function GuestOnly() {
  const { data: session, isPending } = authClient.useSession();
  const returnTo = safeReturnTo(useSearchParams()[0].get("returnTo"));

  // Render nothing while checking, so the landing page doesn't flash before redirecting.
  if (isPending) return null;
  if (session) {
    if (returnTo && isBackendPath(returnTo)) return <Leave to={returnTo} />;
    return <Navigate to={returnTo ?? "/home"} replace />;
  }

  return <Outlet />;
}
