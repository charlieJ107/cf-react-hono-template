/**
 * A `returnTo` that may be followed: a path on this origin, starting with exactly one `/` (not
 * `//host`, which browsers read as another origin), without a backslash or control characters;
 * anything else is dropped. A backend route that needs a signed-in user (an OAuth callback, for
 * example) sends a signed-out one to `/?returnTo=<encoded /api/…>`.
 */
export function safeReturnTo(value: string | null | undefined): string | undefined {
  // The same rule as better-auth's check of a relative callbackURL, which receives this value when signing in.
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return undefined;
  // oxlint's no-control-regex flags a literal range; the code points are compared instead.
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (code < 0x20 || code === 0x7f) return undefined;
  }
  return value;
}

/** Whether the path is served by the backend, so reaching it needs a full navigation, not the router. */
export const isBackendPath = (path: string) => path === "/api" || path.startsWith("/api/") || path.startsWith("/api?");
