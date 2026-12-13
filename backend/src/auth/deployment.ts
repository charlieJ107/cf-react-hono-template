import { noAdmission, type TenantAdmission } from "../tenancy/admission.js";
import type { TenancyStore } from "../tenancy/store.js";

/**
 * This deployment's tenancy choices (tenancy/membership "A deployment fixes its organization
 * settings in code"), kept apart from the generic auth options so that a deployment built from
 * the template changes this file and nothing else.
 *
 * As shipped, a consumer application that also supports organizations: every user acts in their
 * own personal space, and any user can create organizations (teams) and invite others to them.
 */
export const deployment = {
  /**
   * Email and password sign-in and sign-up, for an application without an identity provider. Off as
   * shipped: sign-in is the OIDC provider's. Turning it on needs no schema change; set
   * `emailAndPassword` in frontend/src/features/auth/deployment.ts to the same value.
   */
  emailAndPassword: false as boolean,
  /**
   * Every user has a personal space, a tenant of their own that is no organization (tenancy/owner
   * "Every user has a personal space"), and a request without an active organization acts in it.
   * Off: a request needs an organization (the active one, or the user's only membership), and
   * without one it answers 403 `NO_TENANT`; new sessions start in the earliest membership.
   */
  personalSpaces: true as boolean,
  /** better-auth's `allowUserToCreateOrganization`: a user who creates one becomes its `owner`. */
  allowUserToCreateOrganization: true as boolean,
  /**
   * The admission strategy for a signed-in user who is a member of no organization. As shipped,
   * nobody is admitted: the user acts in their personal space. A deployment whose users share one
   * organization uses `joinDefaultTenant(store)` and runs the default organization's seed.
   */
  admission: (_store: TenancyStore): TenantAdmission => noAdmission,
  /**
   * better-auth paths this deployment switches off (answered 404 by the auth handler). None as
   * shipped: organizations are teams people create or are invited to, so their member and invitation
   * listings show only people a member works with, and leaving one returns the user to their personal
   * space. A deployment where every user joins one shared organization lists
   * `/organization/list-members`, `/organization/get-full-organization`,
   * `/organization/get-active-member-role`, `/organization/get-active-member`,
   * `/organization/list-invitations` (a directory of every user otherwise) and `/organization/leave`.
   */
  disabledPaths: [] as readonly string[],
};
