import { describe, expect, it } from "vitest";
import { z } from "zod";
import { memorySettingsRepository } from "../../../test/settings.js";
import { sample, settingsContract } from "../../../test/settings-contract.js";
import { ownerOf, TEST_TENANT } from "../../../test/tenancy.js";
import { createSettings, defineSettings, patchSchema } from "./index.js";

describe("settings/store", () => {
  it("passes the contract suite on the in-memory repository", async () => {
    const repository = memorySettingsRepository();
    await settingsContract({ repository, concurrent: repository, tenants: [TEST_TENANT, "tenant-2"] });
  });

  it("A nullable member with a non-null default: defineSettings throws", () => {
    expect(() => defineSettings("x", { model: z.string().nullable().default("a") })).toThrow(/accepts null, so its default must be null/);
    expect(() => defineSettings("x", { model: z.string().nullish().default("a") })).toThrow(/accepts null/);
    expect(() => defineSettings("x", { model: z.string().nullable().default(null), on: z.boolean().default(true) })).not.toThrow();
  });

  it("refuses a namespace or member key outside its pattern", () => {
    for (const namespace of ["", "Chat", "1chat", "chat_x", "a".repeat(33)]) expect(() => defineSettings(namespace, {})).toThrow(/namespace/);
    expect(() => defineSettings("a".repeat(32), {})).not.toThrow();
    for (const key of ["default-model", "1x", "a b", "x".repeat(65)]) expect(() => defineSettings("x", { [key]: z.boolean().default(true) })).toThrow(/member/);
  });

  it("Two definitions with one namespace: creating the settings module throws", () => {
    const twin = defineSettings("chat", { other: z.boolean().default(true) });
    expect(() => createSettings({ repository: memorySettingsRepository(), definitions: [sample, twin] })).toThrow(/namespace "chat"/);
  });

  it("A read never writes, and get refuses a definition that is not registered", async () => {
    const repository = memorySettingsRepository();
    const settings = createSettings({ repository, definitions: [sample] });
    await settings.view(ownerOf("u"));
    await settings.get(ownerOf("u"), sample);
    expect(repository.rows.size).toBe(0);
    // The type refuses an unregistered definition; the cast stands for a caller that got around it.
    const twin = defineSettings("chat", { memory: z.boolean().default(true) }) as unknown as typeof sample;
    await expect(settings.get(ownerOf("u"), twin)).rejects.toThrow(/not registered/);
  });

  it("A default is a fresh value on every read", async () => {
    const list = defineSettings("list", { items: z.array(z.string()).default(() => []) });
    const settings = createSettings({ repository: memorySettingsRepository(), definitions: [list] });
    (await settings.get(ownerOf("u"), list)).items.push("x");
    expect((await settings.get(ownerOf("u"), list)).items).toEqual([]);
  });

  it("patchSchema applies no default to an absent member, and with nonEmpty refuses {} and { chat: {} }", () => {
    const schema = patchSchema([sample]);
    expect(schema.parse({ chat: { memory: false } })).toEqual({ chat: { memory: false } });
    expect(schema.parse({})).toEqual({});
    const strict = patchSchema([sample], { nonEmpty: true });
    for (const body of [{}, { chat: {} }, { chat: { memory: 1 } }, { other: {} }]) expect(strict.safeParse(body).success).toBe(false);
    expect(strict.parse({ chat: { defaultModel: null } })).toEqual({ chat: { defaultModel: null } });
  });
});
