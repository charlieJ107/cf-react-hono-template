/**
 * Every settings namespace of the app, in the order the Settings page lists them (settings/store).
 * The single place that names them: a module's settings are added and removed with its line here,
 * and the list gives `/api/settings` its RPC types.
 */
export const settingsDefinitions = [] as const;
export type SettingsDefinitions = typeof settingsDefinitions;
