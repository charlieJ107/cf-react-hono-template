import { z } from "zod";
import { AppError } from "../../http/errors.js";
import type { Owner } from "../../tenancy/owner.js";

/**
 * The settings capability module (settings/store; docs/settings/design.md). A module declares the
 * settings a user can choose as one namespace of typed members with defaults in code
 * (`defineSettings`); storage holds only what a user changed. This module knows no namespace by
 * itself and imports no other module: the definitions are handed to `createSettings` by whoever
 * composes the app (backend/src/settings-registry.ts).
 */

/** A member of a namespace: a zod schema with `.default(...)`. */
export type SettingsMember = z.ZodDefault<z.ZodType>;
/** The members of a namespace, by key. */
export type SettingsShape = Record<string, SettingsMember>;

/** The scopes an override can belong to. Only `user` exists; its subject is the user id. */
export type SettingsScope = "user";

const NAMESPACE = /^[a-z][a-z0-9-]{0,31}$/;
const MEMBER_KEY = /^[a-zA-Z][a-zA-Z0-9]{0,63}$/;

/** How one member is read and written, found once when the definition is created. */
type MemberRule = {
  /** The member's type without its default: what a stored value and a patch value must fit. */
  type: z.ZodType;
  /** Gives the default; a fresh value on every call. */
  fallback: () => unknown;
};

/** One namespace of settings, as `defineSettings` returns it. */
export interface SettingsDefinition<N extends string = string, S extends SettingsShape = SettingsShape> {
  readonly namespace: N;
  readonly shape: S;
  /** @internal The rule of each member; read by this module only. */
  readonly rules: Readonly<Record<string, MemberRule>>;
}

/** The resolved values of a namespace: every member present, with its output type. */
export type Values<D extends SettingsDefinition> = D extends SettingsDefinition<string, infer S> ? { [K in keyof S]: z.output<S[K]> } : never;
/** A change of a namespace: any subset of its members; `null` resets a member to its default. */
export type Patch<D extends SettingsDefinition> = { [K in keyof Values<D>]?: Values<D>[K] | null };
/** One namespace as a client sees it. `overridden` is sorted and lists the members with a valid stored value. */
export type NamespaceView<D extends SettingsDefinition> = { values: Values<D>; overridden: Array<keyof Values<D> & string> };

/** Every registered namespace, by name. */
export type SettingsView<R extends readonly SettingsDefinition[]> = { [D in R[number] as D["namespace"]]: NamespaceView<D> };
/** A change of any subset of the registered namespaces. */
export type SettingsPatch<R extends readonly SettingsDefinition[]> = { [D in R[number] as D["namespace"]]?: Patch<D> };

/**
 * Declares a namespace. Every member needs `.default(...)` (enforced by the type). Throws when the
 * namespace or a member key does not match its pattern, and when a member that accepts `null` has
 * a default other than `null`: `null` in a patch means "reset", so such a member could never be
 * set to `null` as a choice of its own (settings/store; design D5). Detection uses probes on the
 * schema (`parse(undefined)` gives the default, `safeParse(null)` tells whether `null` fits), not
 * zod internals.
 */
export function defineSettings<N extends string, S extends SettingsShape>(namespace: N, shape: S): SettingsDefinition<N, S> {
  if (!NAMESPACE.test(namespace)) throw new Error(`Settings namespace "${namespace}" does not match ${NAMESPACE}.`);
  const rules: Record<string, MemberRule> = {};
  for (const [key, member] of Object.entries(shape)) {
    if (!MEMBER_KEY.test(key)) throw new Error(`Settings member "${namespace}.${key}" does not match ${MEMBER_KEY}.`);
    const fallback = () => member.parse(undefined);
    if (member.safeParse(null).success && fallback() !== null) {
      throw new Error(`Settings member "${namespace}.${key}" accepts null, so its default must be null.`);
    }
    rules[key] = { type: member.unwrap(), fallback };
  }
  return { namespace, shape, rules };
}

/** Stored overrides of one subject: namespace → member → value, as stored (not checked). */
export type StoredOverrides = Record<string, Record<string, unknown>>;
/** The change of one namespace's row: members to store and members whose override to remove. */
export type NamespaceChange = { namespace: string; set: Record<string, unknown>; reset: string[] };

/**
 * Storage of overrides (infra/postgres/settings.ts on Node, infra/sqlite/settings.ts on
 * Cloudflare D1; an in-memory one in tests). One row per
 * (scope, tenant, subject, namespace) holding only the overridden members. Rows are soft-deleted like every
 * table; nothing here deletes one, and a soft-deleted row reads as absent.
 */
export interface SettingsRepository {
  /**
   * Every stored namespace of the subject: for scope `user`, the owner's user id within the owner's
   * tenant. A subject with nothing stored reads `{}`.
   */
  read(scope: SettingsScope, owner: Owner): Promise<StoredOverrides>;
  /**
   * Applies the changes atomically: per namespace, the stored members become (stored ∪ set) − reset,
   * creating the row when it is absent; members not named stay as they are. Two concurrent calls
   * that name different members of one namespace both take effect. Returns what `read` returns
   * after the change, read in the same transaction.
   */
  patch(scope: SettingsScope, owner: Owner, changes: NamespaceChange[]): Promise<StoredOverrides>;
}

/** Reading and changing the settings of the registered namespaces (settings/store). */
export interface Settings<R extends readonly SettingsDefinition[]> {
  /** The registered definitions, in registration order. */
  readonly definitions: R;
  /** The resolved values of one registered namespace for a user. */
  get<D extends R[number]>(owner: Owner, definition: D): Promise<Values<D>>;
  /** Every registered namespace for a user. */
  view(owner: Owner): Promise<SettingsView<R>>;
  /**
   * Applies a patch to any subset of namespaces atomically and returns the view after it. Rejects
   * with AppError 400 INVALID_REQUEST, its issues carrying the path, when the patch names an
   * unknown namespace or member or gives a value that fails the member's type; nothing is stored then.
   */
  patch(owner: Owner, patch: SettingsPatch<R>): Promise<SettingsView<R>>;
}

/**
 * The schema of a patch over the registry: strict at every level, each member its own type made
 * nullable and optional. Built from each member's inner type, not by `.partial()` on the
 * definition's object, which would apply the defaults to absent members.
 * With `nonEmpty`, a body that names no member at all (`{}`, `{ notifications: {} }`) is refused too.
 * The cast states the type zod cannot infer from a generated shape, so that Hono RPC keeps the
 * per-namespace types (docs/settings/design.md §5).
 */
export function patchSchema<R extends readonly SettingsDefinition[]>(definitions: R, options: { nonEmpty?: boolean } = {}) {
  const namespaces: Record<string, z.ZodType> = {};
  for (const definition of definitions) {
    const members: Record<string, z.ZodType> = {};
    for (const [key, rule] of Object.entries(definition.rules)) members[key] = rule.type.nullable().optional();
    const object = z.strictObject(members);
    namespaces[definition.namespace] = (options.nonEmpty
      ? object.refine((value) => Object.keys(value).length > 0, "Name at least one member.")
      : object).optional();
  }
  const body = z.strictObject(namespaces);
  return (options.nonEmpty ? body.refine((value) => Object.keys(value).length > 0, "Name at least one namespace.") : body) as unknown as
    z.ZodType<SettingsPatch<R>, SettingsPatch<R>>;
}

/**
 * The settings module over a repository and the registered definitions. Throws when two definitions
 * share a namespace.
 *
 * Reads resolve member by member (design D3): a stored value that fits the member's current type
 * is the value and the member is overridden; anything else (nothing stored, or a value that no
 * longer fits) is the default. One bad member therefore never fails a read or hides the others.
 * Stored keys and namespaces no definition knows are ignored and left stored, so a rolled-back
 * deployment does not lose what a newer one stored. A read never writes.
 */
export function createSettings<const R extends readonly SettingsDefinition[]>({ repository, definitions }: {
  repository: SettingsRepository; definitions: R;
}): Settings<R> {
  const byNamespace = new Map<string, SettingsDefinition>();
  for (const definition of definitions) {
    if (byNamespace.has(definition.namespace)) throw new Error(`Two settings definitions use the namespace "${definition.namespace}".`);
    byNamespace.set(definition.namespace, definition);
  }
  const schema = patchSchema(definitions);

  const resolve = (definition: SettingsDefinition, stored: Record<string, unknown> | undefined) => {
    const values: Record<string, unknown> = {};
    const overridden: string[] = [];
    for (const [key, rule] of Object.entries(definition.rules)) {
      const parsed = stored && Object.hasOwn(stored, key) ? rule.type.safeParse(stored[key]) : null;
      if (parsed?.success) {
        values[key] = parsed.data;
        overridden.push(key);
      } else values[key] = rule.fallback();
    }
    return { values, overridden: overridden.sort() };
  };
  const view = (stored: StoredOverrides) =>
    Object.fromEntries(definitions.map((definition) => [definition.namespace, resolve(definition, stored[definition.namespace])])) as SettingsView<R>;

  return {
    definitions,
    async get(owner, definition) {
      const registered = byNamespace.get(definition.namespace);
      if (registered !== definition) throw new Error(`The settings namespace "${definition.namespace}" is not registered.`);
      return resolve(registered, (await repository.read("user", owner))[definition.namespace]).values as Values<typeof definition>;
    },
    async view(owner) {
      return view(await repository.read("user", owner));
    },
    async patch(owner, patch) {
      const parsed = schema.safeParse(patch);
      if (!parsed.success) throw new AppError(400, "INVALID_REQUEST", "Invalid settings patch.", parsed.error.issues);
      const changes: NamespaceChange[] = [];
      for (const [namespace, members] of Object.entries(parsed.data as Record<string, Record<string, unknown> | undefined>)) {
        if (!members) continue;
        const change: NamespaceChange = { namespace, set: {}, reset: [] };
        for (const [key, value] of Object.entries(members)) {
          if (value === undefined) continue;
          if (value === null) change.reset.push(key);
          else change.set[key] = value;
        }
        if (Object.keys(change.set).length || change.reset.length) changes.push(change);
      }
      return view(changes.length ? await repository.patch("user", owner, changes) : await repository.read("user", owner));
    },
  };
}
