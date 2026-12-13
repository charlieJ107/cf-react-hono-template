import { settingsDefinitions } from "../src/settings-registry.js";
import type { Owner } from "../src/tenancy/owner.js";
import { createSettings, type SettingsRepository, type StoredOverrides } from "../src/modules/settings/index.js";

/**
 * An in-memory SettingsRepository with the semantics of the Postgres one (settings/store). Each
 * call yields once and then acts without yielding, so concurrent patches interleave as separate
 * statements would and each one applies atomically, like the row-locked upsert. `rows` is the
 * table: scope, tenant, subject and namespace to the stored members.
 */
export function memorySettingsRepository(): SettingsRepository & { rows: Map<string, Record<string, unknown>> } {
  const rows = new Map<string, Record<string, unknown>>();
  const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));
  const prefix = (scope: string, owner: Owner) => JSON.stringify([scope, owner.tenantId, owner.ownerId]).slice(0, -1) + ",";
  const read = (scope: string, owner: Owner): StoredOverrides => {
    const result: StoredOverrides = {};
    const start = prefix(scope, owner);
    for (const [key, value] of rows) if (key.startsWith(start)) result[JSON.parse(key)[3] as string] = structuredClone(value);
    return result;
  };
  return {
    rows,
    async read(scope, owner) {
      await tick();
      return read(scope, owner);
    },
    async patch(scope, owner, changes) {
      await tick();
      for (const { namespace, set, reset } of changes) {
        const key = JSON.stringify([scope, owner.tenantId, owner.ownerId, namespace]);
        const next = { ...rows.get(key), ...structuredClone(set) };
        for (const member of reset) delete next[member];
        rows.set(key, next);
      }
      return read(scope, owner);
    },
  };
}

/** The settings module of the app's registry over a fresh in-memory repository, for route tests. */
export function testSettings() {
  const repository = memorySettingsRepository();
  return { repository, settings: createSettings({ repository, definitions: settingsDefinitions }) };
}
