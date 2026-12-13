import assert from "node:assert/strict";
import { z } from "zod";
import { createSettings, defineSettings, type SettingsRepository } from "../src/modules/settings/index.js";
import type { Owner } from "../src/tenancy/owner.js";

/**
 * The suite's own namespace with a boolean member and a nullable one. The settings module knows no
 * feature, so its tests declare what they need and import no feature's definition.
 */
export const sample = defineSettings("chat", {
  memory: z.boolean().default(true),
  defaultModel: z.string().min(1).max(200).nullable().default(null),
});

/**
 * settings/store, run against any SettingsRepository through the settings module: the in-memory
 * double and the SQLite adapter (vitest) and the Postgres adapter (backend/test/settings-postgres.ts).
 * `repository` and `concurrent` are the same storage reached through two connections (the double
 * passes itself twice). Subjects are fresh per run, so the suite can run against storage that is not
 * empty; the two tenants are organization tenant ids, which need no row in that storage.
 * Returns what it did, for the script's summary.
 */
export async function settingsContract({ repository, concurrent, tenants, races = 25 }: {
  repository: SettingsRepository; concurrent: SettingsRepository; tenants: readonly [string, string]; races?: number;
}) {
  const run = crypto.randomUUID().slice(0, 8);
  const own = (ownerId: string, tenantId = tenants[0]): Owner => ({ tenantId, ownerId });
  const a = own(`${run}-a`), b = own(`${run}-b`);
  const extra = defineSettings("extra", { count: z.number().int().min(0).default(0), label: z.string().nullable().default(null) });
  const probeWide = defineSettings("probe", { kept: z.boolean().default(false), later: z.string().default("x") });
  const probeNarrow = defineSettings("probe", { kept: z.boolean().default(false) });
  const probeChanged = defineSettings("probe", { kept: z.boolean().default(false), later: z.boolean().default(true) });
  const settings = createSettings({ repository, definitions: [sample, extra, probeWide] });
  const other = createSettings({ repository: concurrent, definitions: [sample, extra, probeWide] });
  const defaults = {
    chat: { values: { memory: true, defaultModel: null }, overridden: [] },
    extra: { values: { count: 0, label: null }, overridden: [] },
    probe: { values: { kept: false, later: "x" }, overridden: [] },
  };

  // Never changed: every default, nothing overridden, and the read stored nothing.
  assert.deepEqual(await settings.view(a), defaults);
  assert.deepEqual(await settings.get(a, sample), { memory: true, defaultModel: null });
  assert.deepEqual(await repository.read("user", a), {});

  // Set, then reset: overridden while set, the default and not listed after the reset.
  const set = await settings.patch(a, { chat: { memory: false } });
  assert.deepEqual(set.chat, { values: { memory: false, defaultModel: null }, overridden: ["memory"] });
  assert.deepEqual(await settings.view(a), set);
  assert.deepEqual(await settings.get(a, sample), { memory: false, defaultModel: null });
  const reset = await settings.patch(a, { chat: { memory: null } });
  assert.deepEqual(reset.chat, defaults.chat);
  // The row stays, with no member left in it.
  assert.deepEqual(await repository.read("user", a), { chat: {} });

  // A value equal to the default is an override; `overridden` is sorted.
  const equal = await settings.patch(a, { chat: { memory: true, defaultModel: "openai/gpt-5" } });
  assert.deepEqual(equal.chat, { values: { memory: true, defaultModel: "openai/gpt-5" }, overridden: ["defaultModel", "memory"] });
  // A patch changes only the members it names.
  const one = await settings.patch(a, { chat: { defaultModel: null } });
  assert.deepEqual(one.chat, { values: { memory: true, defaultModel: null }, overridden: ["memory"] });

  // Several namespaces in one patch, set and reset together.
  const several = await settings.patch(a, { chat: { memory: null, defaultModel: "m" }, extra: { count: 3, label: "x" } });
  assert.deepEqual(several.chat, { values: { memory: true, defaultModel: "m" }, overridden: ["defaultModel"] });
  assert.deepEqual(several.extra, { values: { count: 3, label: "x" }, overridden: ["count", "label"] });
  assert.deepEqual(several.probe, defaults.probe);

  // Invalid patches reject with 400 INVALID_REQUEST and the path, and store nothing, even when
  // another namespace of the same patch is valid.
  const before = await repository.read("user", a);
  const invalid: Array<[unknown, PropertyKey[]]> = [
    [{ nope: { x: 1 } }, []],
    [{ chat: { recall: true } }, ["chat"]],
    [{ chat: { memory: "no" } }, ["chat", "memory"]],
    [{ chat: { defaultModel: "" } }, ["chat", "defaultModel"]],
    [{ extra: { count: -1 }, chat: { memory: false } }, ["extra", "count"]],
    [{ chat: { memory: false }, nope: {} }, []],
  ];
  for (const [patch, path] of invalid) {
    await assert.rejects(settings.patch(a, patch as never), (error: { status: number; code: string; issues: Array<{ path: PropertyKey[] }> }) => {
      assert.equal(error.status, 400);
      assert.equal(error.code, "INVALID_REQUEST");
      assert.ok(error.issues.some((issue) => JSON.stringify(issue.path) === JSON.stringify(path)), JSON.stringify(error.issues));
      return true;
    });
  }
  assert.deepEqual(await repository.read("user", a), before);

  // Two users: A's change is not B's.
  await settings.patch(a, { chat: { memory: false } });
  assert.equal((await settings.get(b, sample)).memory, true);
  assert.deepEqual(await settings.view(b), defaults);
  await settings.patch(b, { extra: { count: 9 } });
  assert.equal((await settings.get(a, extra)).count, 3);

  // One user, two tenants: A's change in the first tenant is not A's in the second, and back.
  const elsewhere = own(a.ownerId, tenants[1]);
  assert.deepEqual(await settings.view(elsewhere), defaults);
  assert.deepEqual(await repository.read("user", elsewhere), {});
  await settings.patch(elsewhere, { chat: { defaultModel: "other" } });
  assert.deepEqual(await settings.get(elsewhere, sample), { memory: true, defaultModel: "other" });
  assert.deepEqual(await settings.get(a, sample), { memory: false, defaultModel: "m" });

  // Concurrent patches of different members of one namespace, through two connections, both take effect.
  for (let i = 0; i < races; i++) {
    const subject = own(`${run}-race-${i}`);
    await Promise.all([
      settings.patch(subject, { chat: { memory: false } }),
      other.patch(subject, { chat: { defaultModel: `model-${i}` } }),
    ]);
    assert.deepEqual(await settings.get(subject, sample), { memory: false, defaultModel: `model-${i}` });
  }

  // A stored value that no longer fits its member's type resolves to the default, is not
  // overridden, and the read succeeds with the other members intact.
  const c = own(`${run}-c`);
  await settings.patch(c, { probe: { kept: true, later: "y" } });
  const changed = createSettings({ repository, definitions: [sample, extra, probeChanged] });
  assert.deepEqual((await changed.view(c)).probe, { values: { kept: true, later: true }, overridden: ["kept"] });

  // A stored key or namespace no definition knows is ignored by reads and left stored, also by a
  // patch of the same namespace.
  const narrow = createSettings({ repository, definitions: [sample, probeNarrow] });
  assert.deepEqual(await narrow.view(c), { chat: defaults.chat, probe: { values: { kept: true }, overridden: ["kept"] } });
  await narrow.patch(c, { probe: { kept: false } });
  await settings.patch(c, { extra: { count: 1 } });
  await narrow.patch(c, { chat: { memory: false } });
  assert.deepEqual(await settings.view(c), {
    chat: { values: { memory: false, defaultModel: null }, overridden: ["memory"] },
    extra: { values: { count: 1, label: null }, overridden: ["count"] },
    probe: { values: { kept: false, later: "y" }, overridden: ["kept", "later"] },
  });

  // A default that changes in code reaches a user who never overrode the member, not one who did.
  const newDefault = createSettings({ repository, definitions: [defineSettings("chat", {
    memory: z.boolean().default(false), defaultModel: z.string().nullable().default(null) })] });
  assert.equal((await newDefault.get(b, newDefault.definitions[0])).memory, false);
  await settings.patch(b, { chat: { memory: true } });
  assert.equal((await newDefault.get(b, newDefault.definitions[0])).memory, true);

  return { races };
}
