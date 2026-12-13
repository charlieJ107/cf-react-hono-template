import { describe, expect, it, vi } from "vitest";
import { captureLogs } from "../../test/logs.js";
import { createSecrets, SecretUnreadableError, secretsOf, type Cipher, type Sealed, type Secret } from "./index.js";

const old = "old-secret-at-least-32-characters-long";
const fresh = "new-secret-at-least-32-characters-long";
const legacy = "legacy-secret-at-least-32-characters-long";
const salt = "test-salt";

/** A cipher of one purpose, with a re-encryption that is never called. */
function cipherOf(secrets: Secret[], purpose = "test/v1", saltValue = salt): Cipher {
  return createSecrets({ secrets, salt: saltValue }).use({ purpose, reencrypt: async () => 0 });
}

describe("A secret is sealed as ciphertext, IV and secret version", () => {
  it("round-trips a text with a 12-byte IV and no plaintext in the ciphertext", async () => {
    const cipher = cipherOf([{ version: "1", value: old }]);
    const sealed = await cipher.seal("sk-test-abcdwxyz");
    expect(Object.keys(sealed).sort()).toEqual(["ciphertext", "iv", "keyVersion"]);
    expect(sealed.iv).toHaveLength(12);
    expect(sealed.keyVersion).toBe("1");
    expect(new TextDecoder().decode(sealed.ciphertext)).not.toContain("abcd");
    expect(await cipher.open(sealed)).toBe("sk-test-abcdwxyz");
  });

  it("draws a new IV for every seal", async () => {
    const cipher = cipherOf([{ version: "1", value: old }]);
    const [a, b] = [await cipher.seal("same"), await cipher.seal("same")];
    expect(a.iv).not.toEqual(b.iv);
    expect(a.ciphertext).not.toEqual(b.ciphertext);
    expect([await cipher.open(a), await cipher.open(b)]).toEqual(["same", "same"]);
  });

  it("encrypts the text as UTF-8", async () => {
    const cipher = cipherOf([{ version: "1", value: old }]);
    const text = "密钥-キー-🔑-end";
    expect(await cipher.open(await cipher.seal(text))).toBe(text);
  });

  it("refuses a text with an unpaired surrogate without quoting it, and keeps U+0000", async () => {
    const cipher = cipherOf([{ version: "1", value: old }]);
    for (const text of ["sk-secret-\ud83d", "\udc00-sk-secret", "sk-\ud83d-secret😀"]) {
      const error = await cipher.seal(text).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).not.toContain("secret-");
    }
    const zero = "a\u0000b";
    expect(await cipher.open(await cipher.seal(zero))).toBe(zero);
  });
});

describe("Sealing follows the better-auth secret versions", () => {
  it("orders BETTER_AUTH_SECRETS newest first, with BETTER_AUTH_SECRET as legacy", () => {
    expect(secretsOf({ BETTER_AUTH_SECRET: legacy, BETTER_AUTH_SECRETS: undefined })).toEqual([{ version: "legacy", value: legacy }]);
    expect(secretsOf({ BETTER_AUTH_SECRET: legacy, BETTER_AUTH_SECRETS: [{ version: 2, value: fresh }, { version: 1, value: old }] })).toEqual([
      { version: "2", value: fresh }, { version: "1", value: old }, { version: "legacy", value: legacy }]);
  });

  it("keeps old versions readable after rotation and seals under the newest", async () => {
    const before = cipherOf([{ version: "1", value: old }]);
    const kept = await before.seal("sk-old");
    const after = cipherOf([{ version: "2", value: fresh }, { version: "1", value: old }]);
    expect(await after.open(kept)).toBe("sk-old");
    expect(after.stale(kept.keyVersion)).toBe(true);
    const added = await after.seal("sk-new");
    expect(added.keyVersion).toBe("2");
    expect(after.stale(added.keyVersion)).toBe(false);
  });

  it("uses BETTER_AUTH_SECRET as version legacy", async () => {
    const sealed = await cipherOf(secretsOf({ BETTER_AUTH_SECRET: legacy, BETTER_AUTH_SECRETS: undefined })).seal("sk-legacy");
    expect(sealed.keyVersion).toBe("legacy");
    const later = cipherOf(secretsOf({ BETTER_AUTH_SECRET: legacy, BETTER_AUTH_SECRETS: [{ version: 3, value: fresh }] }));
    expect(await later.open(sealed)).toBe("sk-legacy");
    expect(later.stale("legacy")).toBe(true);
  });
});

describe("A value that cannot be opened is reported, never guessed", () => {
  it("rejects a version that is no longer configured, naming the version", async () => {
    const sealed = await cipherOf([{ version: "1", value: old }]).seal("sk-secret-value");
    const error = await cipherOf([{ version: "2", value: fresh }]).open(sealed).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SecretUnreadableError);
    expect(error).toMatchObject({ purpose: "test/v1", keyVersion: "1" });
    expect(JSON.stringify({ message: (error as Error).message, ...(error as object) })).not.toContain("sk-secret-value");
    expect((error as Error).message).not.toContain(old);
  });

  it("rejects an altered ciphertext or IV", async () => {
    const cipher = cipherOf([{ version: "1", value: old }]);
    const sealed = await cipher.seal("sk-1");
    const flip = (bytes: Uint8Array) => { const copy = new Uint8Array(bytes); copy[0]! ^= 1; return copy; };
    await expect(cipher.open({ ...sealed, ciphertext: flip(sealed.ciphertext) })).rejects.toBeInstanceOf(SecretUnreadableError);
    await expect(cipher.open({ ...sealed, iv: flip(sealed.iv) })).rejects.toBeInstanceOf(SecretUnreadableError);
    await expect(cipher.open({ ...sealed, iv: new Uint8Array(0) })).rejects.toBeInstanceOf(SecretUnreadableError);
  });

  it("rejects a value sealed under another secret of the same version", async () => {
    const sealed = await cipherOf([{ version: "1", value: old }]).seal("sk-1");
    await expect(cipherOf([{ version: "1", value: fresh }]).open(sealed)).rejects.toBeInstanceOf(SecretUnreadableError);
  });

  it("logs nothing when sealing, opening or failing to open", async () => {
    const logs = await captureLogs();
    const cipher = cipherOf([{ version: "1", value: old }]);
    const sealed = await cipher.seal("sk-secret-value");
    await cipher.open(sealed);
    await cipherOf([{ version: "2", value: fresh }]).open(sealed).catch(() => null);
    expect(logs.filter((log) => log.category.startsWith("app.secrets"))).toEqual([]);
  });
});

describe("Each purpose has its own key", () => {
  it("does not open a value of another purpose of the same deployment", async () => {
    const secrets = createSecrets({ secrets: [{ version: "1", value: old }], salt });
    const credentials = secrets.use({ purpose: "upstream-credentials/v1", reencrypt: async () => 0 });
    const other = secrets.use({ purpose: "other/v1", reencrypt: async () => 0 });
    const sealed = await credentials.seal("sk-1");
    await expect(other.open(sealed)).rejects.toMatchObject({ name: "SecretUnreadableError", purpose: "other/v1" });
    expect(await credentials.open(sealed)).toBe("sk-1");
  });

  it("does not open a value of another deployment's salt", async () => {
    const sealed = await cipherOf([{ version: "1", value: old }], "test/v1", "a").seal("sk-1");
    await expect(cipherOf([{ version: "1", value: old }], "test/v1", "b").open(sealed)).rejects.toBeInstanceOf(SecretUnreadableError);
  });
});

describe("A cipher is obtained only together with a re-encryption", () => {
  it("refuses a purpose used twice", () => {
    const secrets = createSecrets({ secrets: [{ version: "1", value: old }], salt });
    secrets.use({ purpose: "a/v1", reencrypt: async () => 0 });
    expect(() => secrets.use({ purpose: "a/v1", reencrypt: async () => 0 })).toThrow(Error);
  });

  it("refuses a purpose outside the pattern", () => {
    const secrets = createSecrets({ secrets: [{ version: "1", value: old }], salt });
    for (const purpose of ["Upstream Credentials", "a", "a/v0", "a/v", "1a/v1", "a/v12345", `${"a".repeat(49)}/v1`]) {
      expect(() => secrets.use({ purpose, reencrypt: async () => 0 })).toThrow(Error);
    }
    expect(() => secrets.use({ purpose: `${"a".repeat(48)}/v9999`, reencrypt: async () => 0 })).not.toThrow();
  });

  it("refuses to be created without a secret or a salt", () => {
    expect(() => createSecrets({ secrets: [], salt })).toThrow(Error);
    expect(() => createSecrets({ secrets: [{ version: "1", value: old }], salt: "" })).toThrow(Error);
  });
});

describe("Re-encryption runs every consumer", () => {
  /** A consumer over an in-memory table: it rewrites its stale rows, like a real one. */
  function table(rows: Sealed[]) {
    return async (cipher: Cipher) => {
      let count = 0;
      for (const [index, row] of rows.entries()) {
        if (!cipher.stale(row.keyVersion)) continue;
        const plaintext = await cipher.open(row).catch(() => null);
        if (plaintext === null) continue;
        rows[index] = await cipher.seal(plaintext);
        count += 1;
      }
      return count;
    };
  }

  it("re-encrypts two consumers after a rotation, in the order of use", async () => {
    const before = createSecrets({ secrets: [{ version: "1", value: old }], salt });
    const a = before.use({ purpose: "a/v1", reencrypt: async () => 0 });
    const rowsA = [await a.seal("a-1"), await a.seal("a-2")];
    const rowsB: Sealed[] = [];
    const after = createSecrets({ secrets: [{ version: "2", value: fresh }, { version: "1", value: old }], salt });
    const cipherA = after.use({ purpose: "a/v1", reencrypt: table(rowsA) });
    after.use({ purpose: "b/v1", reencrypt: table(rowsB) });
    expect(await after.reencrypt()).toEqual([{ purpose: "a/v1", reencrypted: 2 }, { purpose: "b/v1", reencrypted: 0 }]);
    expect(rowsA.map((row) => row.keyVersion)).toEqual(["2", "2"]);
    expect(await Promise.all(rowsA.map((row) => cipherA.open(row)))).toEqual(["a-1", "a-2"]);
    expect(await after.reencrypt()).toEqual([{ purpose: "a/v1", reencrypted: 0 }, { purpose: "b/v1", reencrypted: 0 }]);
  });

  it("runs the other consumers when one fails, then rejects with the first rejection", async () => {
    const logs = await captureLogs();
    const before = createSecrets({ secrets: [{ version: "1", value: old }], salt });
    const rowsB = [await before.use({ purpose: "b/v1", reencrypt: async () => 0 }).seal("b-1")];
    const after = createSecrets({ secrets: [{ version: "2", value: fresh }, { version: "1", value: old }], salt });
    const first = new Error("a failed");
    after.use({ purpose: "a/v1", reencrypt: () => Promise.reject(first) });
    const b = vi.fn(table(rowsB));
    after.use({ purpose: "b/v1", reencrypt: b });
    after.use({ purpose: "c/v1", reencrypt: () => Promise.reject(new Error("c failed")) });
    await expect(after.reencrypt()).rejects.toBe(first);
    expect(b).toHaveBeenCalledTimes(1);
    expect(rowsB[0]!.keyVersion).toBe("2");
    // Every rejection is logged with its purpose, so the one after the first is not lost.
    expect(logs.filter((log) => log.category === "app.secrets.cipher").map((log) => log.properties.purpose)).toEqual(["a/v1", "c/v1"]);
  });
});
