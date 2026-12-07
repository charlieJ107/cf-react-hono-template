import { getLogger } from "@logtape/logtape";
import type { Env } from "../config/env.js";
import { serializeError } from "../http/log-error.js";

// The cipher of stored secrets (secrets/cipher, docs/secrets/design.md): seals a text that the
// application must later hand back unchanged to an outside system, and opens it again. It stores
// nothing; each consumer keeps the sealed values in its own rows. Web Crypto only.

const log = getLogger(["app", "secrets", "cipher"]);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** A purpose: a lowercase name, `/v`, and a number (`upstream-credentials/v1`). */
export const PURPOSE_PATTERN = /^[a-z][a-z0-9-]{0,47}\/v[1-9][0-9]{0,3}$/;

/** A UTF-16 surrogate without its pair (`String.prototype.isWellFormed` is ES2024; the core layer is ES2023). */
const UNPAIRED_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** A better-auth secret and the version it is stored under: its number as text, or `legacy`. */
export type Secret = { version: string; value: string };

/** What a consumer stores for one secret. `iv` has 12 bytes. */
export type Sealed = { ciphertext: Uint8Array; iv: Uint8Array; keyVersion: string };

/**
 * Seals and opens the secrets of one purpose. Obtained only from `Secrets.use`. Neither method logs,
 * and no error it raises carries plaintext, ciphertext or key material.
 */
export type Cipher = {
  /**
   * Encrypts under the newest secret (AES-256-GCM, UTF-8). Every call draws a new IV. Rejects with
   * `TypeError`, whose message does not contain the text, for a text with an unpaired surrogate:
   * UTF-8 cannot represent it, so it could not be opened to the same text.
   */
  seal: (plaintext: string) => Promise<Sealed>;
  /**
   * The exact text that was sealed. Rejects with `SecretUnreadableError`, never with another error,
   * when the version has no configured secret or the value was altered or sealed under another
   * purpose, salt or secret.
   */
  open: (sealed: Sealed) => Promise<string>;
  /** True when `keyVersion` is not the newest secret's version: the row should be re-encrypted. */
  stale: (keyVersion: string) => boolean;
};

/**
 * A sealed value that cannot be opened. Carries neither plaintext, ciphertext nor key material; its
 * message names the purpose and the version only.
 */
export class SecretUnreadableError extends Error {
  readonly purpose: string;
  readonly keyVersion: string;
  constructor(purpose: string, keyVersion: string) {
    super(`A secret of purpose "${purpose}" sealed under version "${keyVersion}" cannot be opened.`);
    this.name = "SecretUnreadableError";
    this.purpose = purpose;
    this.keyVersion = keyVersion;
  }
}

/** A consumer of the cipher: its purpose and the re-encryption of its own rows. */
export type SecretConsumer = {
  /**
   * Matches `PURPOSE_PATTERN`; its UTF-8 bytes are the HKDF info. Permanent: every row sealed under
   * it becomes unreadable if it changes. A new derivation is a new purpose (`…/v2`) and a migration
   * of the consumer's own rows.
   */
  purpose: string;
  /**
   * Rewrites every row of this consumer whose version is stale, without changing anything but
   * ciphertext, IV and version. A row that does not open is left as it is and not counted.
   * Running it twice in a row rewrites nothing the second time.
   */
  reencrypt: (cipher: Cipher) => Promise<number>;
};

/** The consumers of a deployment's secrets, and the re-encryption of all of them. */
export type Secrets = {
  /**
   * The only way to obtain a cipher: once per purpose, at assembly. Throws `Error` for a purpose
   * outside `PURPOSE_PATTERN` or one already used on this `Secrets` (programming errors).
   */
  use: (consumer: SecretConsumer) => Cipher;
  /**
   * Runs every consumer's re-encryption, one after another in the order of their `use` calls, each
   * with its own cipher. One entry per consumer. When a consumer rejects, the others still run and
   * this then rejects with the first rejection; rows already rewritten stay rewritten.
   */
  reencrypt: () => Promise<{ purpose: string; reencrypted: number }[]>;
};

/**
 * The secrets the cipher derives keys from, newest first: the entries of `BETTER_AUTH_SECRETS` in
 * their order, then `{ version: "legacy", value: BETTER_AUTH_SECRET }`. With `BETTER_AUTH_SECRETS`
 * set, `BETTER_AUTH_SECRET` serves only version `legacy`.
 */
export function secretsOf(env: Pick<Env, "BETTER_AUTH_SECRET" | "BETTER_AUTH_SECRETS">): Secret[] {
  const versioned = (env.BETTER_AUTH_SECRETS ?? []).map(({ version, value }) => ({ version: String(version), value }));
  return [...versioned, { version: "legacy", value: env.BETTER_AUTH_SECRET }];
}

/**
 * The cipher of a deployment. `secrets` is newest first and not empty (`secretsOf`). `salt` is the
 * deployment's constant (`secrets/deployment.ts`), not empty, chosen once: changing it makes every
 * stored secret unreadable. Keys are HKDF-SHA-256 of the secret, this salt and the purpose as info.
 */
export function createSecrets(input: { secrets: Secret[]; salt: string }): Secrets {
  const { secrets, salt } = input;
  const newest = secrets[0];
  if (!newest) throw new Error("createSecrets needs at least one secret.");
  if (salt === "") throw new Error("createSecrets needs a salt.");
  const saltBytes = encoder.encode(salt);
  // Derived keys by purpose and version. A rejected derivation is not kept.
  const keys = new Map<string, Promise<CryptoKey>>();

  function keyFor(purpose: string, version: string): Promise<CryptoKey> | null {
    const secret = secrets.find((item) => item.version === version);
    if (!secret) return null;
    const cacheKey = `${purpose}\u0000${version}`;
    let key = keys.get(cacheKey);
    if (!key) {
      key = crypto.subtle.importKey("raw", encoder.encode(secret.value), "HKDF", false, ["deriveKey"]).then((material) =>
        crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: saltBytes, info: encoder.encode(purpose) }, material,
          { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
      keys.set(cacheKey, key);
      key.catch(() => keys.delete(cacheKey));
    }
    return key;
  }

  function cipherFor(purpose: string): Cipher {
    return {
      async seal(plaintext) {
        // UTF-8 has no form for an unpaired surrogate: the encoder would write U+FFFD and `open`
        // would return another text. The message never quotes the text.
        if (UNPAIRED_SURROGATE.test(plaintext)) throw new TypeError("A text with an unpaired surrogate cannot be sealed.");
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFor(purpose, newest.version)!, encoder.encode(plaintext)));
        return { ciphertext, iv, keyVersion: newest.version };
      },
      async open(sealed) {
        const key = keyFor(purpose, sealed.keyVersion);
        if (!key) throw new SecretUnreadableError(purpose, sealed.keyVersion);
        try {
          // pg returns Buffer for bytea; Web Crypto's types want an ArrayBuffer-backed view.
          return decoder.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.iv as Uint8Array<ArrayBuffer> }, await key, sealed.ciphertext as Uint8Array<ArrayBuffer>));
        } catch {
          throw new SecretUnreadableError(purpose, sealed.keyVersion);
        }
      },
      stale: (keyVersion) => keyVersion !== newest.version,
    };
  }

  const consumers: { purpose: string; reencrypt: SecretConsumer["reencrypt"]; cipher: Cipher }[] = [];
  return {
    use(consumer) {
      if (!PURPOSE_PATTERN.test(consumer.purpose)) throw new Error(`"${consumer.purpose}" is not a purpose (${String(PURPOSE_PATTERN)}).`);
      if (consumers.some((item) => item.purpose === consumer.purpose)) throw new Error(`Purpose "${consumer.purpose}" is already used.`);
      const cipher = cipherFor(consumer.purpose);
      consumers.push({ purpose: consumer.purpose, reencrypt: consumer.reencrypt, cipher });
      return cipher;
    },
    async reencrypt() {
      const results: { purpose: string; reencrypted: number }[] = [];
      let failure: { error: unknown } | null = null;
      for (const consumer of consumers) {
        try {
          results.push({ purpose: consumer.purpose, reencrypted: await consumer.reencrypt(consumer.cipher) });
        } catch (error) {
          // Logged here so that a rejection after the first is not lost; the first also reaches the caller.
          log.error("Re-encryption of purpose {purpose} failed.", { purpose: consumer.purpose, error: serializeError(error) });
          failure ??= { error };
        }
      }
      if (failure) throw failure.error;
      return results;
    },
  };
}
