import { describe, expect, it } from "vitest";
import { holdsUnstorable, storable, storableText, unstorablePath } from "./storable.js";

// Escapes only: no source file holds U+0000 or a lone surrogate.
const NUL = "a\u0000b", LONE = "a\ud83db", R = "\ufffd";

describe("storable", () => {
  it("replaces U+0000 and unpaired surrogates in values and keys with U+FFFD", () => {
    expect(storable(NUL)).toBe("a" + R + "b");
    expect(storable(LONE)).toBe("a" + R + "b");
    expect(storable("\ude00x\ud83d")).toBe(R + "x" + R);
    expect(storable("\ud83d\ud83d\ude00")).toBe(R + "\ud83d\ude00");
    expect(storable({ [NUL]: LONE, [LONE]: [NUL] })).toEqual({ ["a" + R + "b"]: ["a" + R + "b"] });
  });

  it("keeps surrogate pairs, other control characters, U+FFFE and U+FFFF", () => {
    const kept = "\ud83d\ude00 \u0001\u001f\u007f\t\n \ufffe\uffff " + R;
    expect(storableText(kept)).toBe(kept);
    expect(holdsUnstorable(kept)).toBe(false);
  });

  it("returns a value without either character as itself", () => {
    const clean = { a: [1, "x", { b: null, c: true }], d: "\ud83d\ude00" };
    expect(storable(clean)).toBe(clean);
    expect(storable(clean)).toEqual({ a: [1, "x", { b: null, c: true }], d: "\ud83d\ude00" });
  });

  it("returns Uint8Array, URL and Date members as the same object", () => {
    const bytes = new Uint8Array([0, 1, 2]), url = new URL("https://example.test/a"), date = new Date(0);
    const out = storable({ text: NUL, bytes, url, date, parts: [{ data: bytes }] });
    expect(out.text).toBe("a" + R + "b");
    expect(out.bytes).toBe(bytes);
    expect(out.url).toBe(url);
    expect(out.date).toBe(date);
    expect(out.parts[0].data).toBe(bytes);
  });

  it("walks nested arrays and objects and leaves the input unchanged", () => {
    const input = { a: [{ b: [[NUL]] }], untouched: { c: "d" } };
    const out = storable(input);
    expect(out).toEqual({ a: [{ b: [["a" + R + "b"]] }], untouched: { c: "d" } });
    expect(input.a[0].b[0][0]).toBe(NUL);
    expect(out.untouched).toBe(input.untouched);
  });

  it("keeps an own __proto__ key as an own key of the copy, for plain and null-prototype objects", () => {
    const FFFD = String.fromCharCode(0xfffd);
    const polluted = storable(JSON.parse('{"__proto__":{"polluted":true},"text":"a\\u0000b"}') as Record<string, unknown>);
    expect(Object.keys(polluted)).toEqual(["__proto__", "text"]);
    expect(Object.getPrototypeOf(polluted)).toBe(Object.prototype);
    expect(JSON.stringify(polluted)).toBe('{"__proto__":{"polluted":true},"text":"a' + FFFD + 'b"}');
    const nested = storable(JSON.parse('{"__proto__":{"t":"\\u0000"}}') as Record<string, unknown>);
    expect(JSON.stringify(nested)).toBe('{"__proto__":{"t":"' + FFFD + '"}}');
    expect(Object.getPrototypeOf(nested)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const bare = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(bare, "__proto__", { value: NUL, enumerable: true, writable: true, configurable: true });
    const out = storable(bare);
    expect(Object.getPrototypeOf(out)).toBeNull();
    expect(Object.keys(out)).toEqual(["__proto__"]);
    expect(Object.getOwnPropertyDescriptor(out, "__proto__")!.value).toBe("a" + R + "b");
  });

  it("pairs surrogates by adjacency", () => {
    const high = "\ud83d", low = "\ude00", pair = high + low;
    const cases: Array<[string, string]> = [
      [high + high + low, R + pair],
      [high + low + low, pair + R],
      [low + high, R + R],
      [high + "\u0000" + low, R + R + R],
    ];
    for (const [input, expected] of cases) {
      expect(storableText(input)).toBe(expected);
      expect(holdsUnstorable(storableText(input))).toBe(false);
    }
  });

  it("does not mutate a frozen input and keeps undefined array members", () => {
    const input = Object.freeze({ list: Object.freeze([undefined, NUL, 1]) });
    const out = storable(input);
    expect(input.list).toEqual([undefined, NUL, 1]);
    expect(out.list).toEqual([undefined, "a" + R + "b", 1]);
    expect(out.list.length).toBe(3);
    expect(0 in out.list).toBe(true);
  });

  it("names the path of the first string or key that holds either character", () => {
    expect(unstorablePath({ a: ["ok", { b: LONE }] })).toEqual(["a", 1, "b"]);
    expect(unstorablePath({ a: { [NUL]: "ok" } })).toEqual(["a", NUL]);
    expect(unstorablePath(NUL)).toEqual([]);
    expect(unstorablePath({ a: ["\ud83d\ude00", 1, null] })).toBeNull();
  });
});
