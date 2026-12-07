/**
 * The two kinds of UTF-16 code unit a JavaScript string may hold but Postgres `text` (and so every
 * string inside `jsonb`) cannot: U+0000, and a surrogate (U+D800–U+DFFF) that is not part of a
 * high-low pair. U+0000 is found with string methods and the surrogates with a pattern without the
 * `u` flag, so it matches single code units (a pattern holding U+0000 would be a control character
 * in a regular expression). Escapes only, so no source file holds either character.
 * `String.prototype.isWellFormed` / `toWellFormed` are ES2024 and outside the core layer's `lib`
 * (ES2023), hence the pattern.
 */
const NUL = "\u0000";
const loneSurrogate = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const loneSurrogates = new RegExp(loneSurrogate.source, "g");
const REPLACEMENT = "\ufffd";

/** True when `text` holds U+0000 or an unpaired surrogate. */
export const holdsUnstorable = (text: string) => text.includes(NUL) || loneSurrogate.test(text);

/** `text` with every U+0000 and every unpaired surrogate replaced by U+FFFD; the same string when it holds neither. */
export const storableText = (text: string) =>
  holdsUnstorable(text) ? text.replaceAll(NUL, REPLACEMENT).replace(loneSurrogates, REPLACEMENT) : text;

const isPlainObject = (value: object): value is Record<string, unknown> => {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

/**
 * The stored form of a JSON-like value (chat/messages "Stored messages hold only characters
 * Postgres text can hold"; tools/execution; chat/context): every U+0000 and every unpaired
 * surrogate, in every string value and every object key, is U+FFFD, and nothing else changes.
 *
 * Arrays and plain objects are walked; every other value (numbers, booleans, null, `Uint8Array`,
 * `URL`, `Date`, class instances) is returned as the same object, so file bytes in a
 * `ModelMessage` are never copied or corrupted. Copy on write: a value that holds neither
 * character is returned as itself (so prompt caching and identity checks are unaffected), and a
 * changed value shares every unchanged subtree with its input. One code unit is replaced by one
 * code unit, but U+FFFD takes three UTF-8 bytes where U+0000 took one; callers that bound a size
 * measure after this call. The projection is not reversible: the original is kept where it was
 * produced (the Run), and when two keys of one object map to the same replaced key, the later wins.
 */
export function storable<T>(value: T): T {
  return walk(value) as T;
}

function walk(value: unknown): unknown {
  if (typeof value === "string") return storableText(value);
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    let copy: unknown[] | undefined;
    for (let i = 0; i < value.length; i++) {
      const item = walk(value[i]);
      if (item !== value[i]) (copy ??= value.slice())[i] = item;
    }
    return copy ?? value;
  }
  if (!isPlainObject(value)) return value;
  let changed = false;
  const entries = Object.entries(value).map(([key, item]) => {
    const k = storableText(key), v = walk(item);
    if (k !== key || v !== item) changed = true;
    return [k, v] as const;
  });
  if (!changed) return value;
  const copy: Record<string, unknown> = Object.getPrototypeOf(value) === null ? Object.create(null) as Record<string, unknown> : {};
  // Defined, not assigned: `copy[key] = item` with the key `__proto__` (an own key after
  // JSON.parse, which a model can write in a tool call) would set the copy's prototype instead of
  // an own property, dropping the key and changing more than the two characters.
  for (const [key, item] of entries) Object.defineProperty(copy, key, { value: item, enumerable: true, writable: true, configurable: true });
  return copy;
}

/**
 * Path of the first string value or object key in `value` that holds U+0000 or an unpaired
 * surrogate, or null. A key reports the path of the object that holds it plus the key itself.
 */
export function unstorablePath(value: unknown, path: Array<string | number> = []): Array<string | number> | null {
  if (typeof value === "string") return holdsUnstorable(value) ? path : null;
  if (value === null || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = unstorablePath(value[i], [...path, i]);
      if (found) return found;
    }
    return null;
  }
  if (!isPlainObject(value)) return null;
  for (const [key, item] of Object.entries(value)) {
    if (holdsUnstorable(key)) return [...path, key];
    const found = unstorablePath(item, [...path, key]);
    if (found) return found;
  }
  return null;
}
