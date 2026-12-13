import type { SettingsResponse } from "backend/app";
import useSWR, { mutate } from "swr";
import { toast } from "sonner";
import { api, request } from "@/api/client";

/**
 * Data access of the settings (settings/http-api, settings/console). One SWR key for every place
 * that shows or changes a setting, so a change made in one shows in the others without a reload
 * (settings/console "Every view of a setting shows the same value"). Features select from it:
 * `useSettings().data?.settings.<namespace>`.
 */
export const SETTINGS_KEY = "/api/settings";

/** The body of `PATCH /api/settings`: any subset of members per namespace; `null` resets a member. */
export type SettingsPatchBody = Parameters<typeof api.settings.$patch>[0]["json"];

export const useSettings = () => useSWR(SETTINGS_KEY, () => request(api.settings.$get()));

/**
 * What the cache shows while a patch is in flight: a set member takes its new value and is
 * overridden; a reset member is no longer overridden and keeps the value shown until the response
 * brings its default, which the client does not know.
 */
function applied(current: SettingsResponse, patch: SettingsPatchBody): SettingsResponse {
  const settings: Record<string, { values: Record<string, unknown>; overridden: string[] }> = structuredClone(current.settings);
  for (const [namespace, members] of Object.entries(patch as Record<string, Record<string, unknown> | undefined>)) {
    const view = settings[namespace];
    if (!view || !members) continue;
    for (const [key, value] of Object.entries(members)) {
      if (value === undefined) continue;
      if (value !== null) view.values[key] = value;
      view.overridden = value === null ? view.overridden.filter((name) => name !== key) : [...new Set([...view.overridden, key])].sort();
    }
  }
  return { settings } as SettingsResponse;
}

/**
 * Changes settings (settings/console "A control saves when it changes"): the cache shows the change
 * at once, the server's answer replaces it, and a failure restores what was shown before and
 * rejects, so the caller can say the setting was not saved.
 */
export async function patchSettings(patch: SettingsPatchBody) {
  await mutate<SettingsResponse>(SETTINGS_KEY, request(api.settings.$patch({ json: patch })), {
    optimisticData: (current) => (current ? applied(current, patch) : current!),
    rollbackOnError: true, populateCache: true, revalidate: false,
  });
}

/** `patchSettings` for a control: a failure is reported as a toast saying the setting was not saved. */
export async function saveSettings(patch: SettingsPatchBody) {
  try {
    await patchSettings(patch);
  } catch (error) {
    toast.error("The setting was not saved.", { description: error instanceof Error ? error.message : undefined });
  }
}
