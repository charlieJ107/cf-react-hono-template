import type { AppDeps } from "../src/app.js";
import { testSettings } from "./settings.js";
import { oneTenant } from "./tenancy.js";

/**
 * Every app dependency but `auth`, for route tests: `createApp({ ...testAppDeps(), auth, … })` with
 * one override per line for what the test is about. One member per line, each feature's import on
 * its own line: removing a feature from the repository deletes
 * its lines here.
 */
export function testAppDeps(): Omit<AppDeps, "auth"> {
  return {
    // Every user is a member of exactly TEST_TENANT, so each session resolves to ownerOf(user.id).
    memberships: oneTenant,
    // No consumer of the cipher: re-encryption rewrites nothing.
    secrets: { reencrypt: async () => [] },
    // Every user has the defaults until a test patches them.
    settings: testSettings().settings,
  };
}
