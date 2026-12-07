/**
 * Whether the landing page offers email and password sign-in and sign-up, for an application
 * without an identity provider. Off as shipped: sign-in is the OIDC provider's. Must equal
 * `emailAndPassword` in backend/src/auth/deployment.ts, which switches the endpoints on.
 */
export const emailAndPassword: boolean = false;
