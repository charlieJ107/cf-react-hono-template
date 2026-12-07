import { adminClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { platform } from "@/platform";

export const authClient = createAuthClient({
  baseURL: platform.apiBaseUrl,
  plugins: [adminClient()],
});

/** Where users manage their identity (name, avatar, security); owned by the OIDC provider. */
export const ACCOUNT_SETTINGS_URL = "https://auth.zhuoling.space/en/account";

/** Must match ZHUOLING_SPACE_PROVIDER_ID in backend/src/auth/options.ts. */
const ZHUOLING_SPACE_PROVIDER_ID = "zhuoling.space";

/**
 * Start the OIDC sign-in with auth.zhuoling.space. The browser leaves the SPA and comes
 * back to `returnTo` (a path inside this app) after a successful sign-in.
 */
export async function signInWithZhuolingSpace(returnTo = "/home") {
  const { error } = await authClient.signIn.social({
    provider: ZHUOLING_SPACE_PROVIDER_ID,
    callbackURL: returnTo,
    errorCallbackURL: "/",
  });
  if (error) throw new Error(error.message ?? "Failed to start sign-in");
}
