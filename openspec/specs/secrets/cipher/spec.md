# secrets/cipher Specification

## Purpose
Defines how the application encrypts secrets it must later hand back unchanged to an outside system: sealing and opening under keys derived per purpose from the deployment's versioned better-auth secrets, the registration of each consumer with the re-encryption of its own rows, and the administrator route that re-encrypts after a rotation. It stores nothing itself.

## Requirements

### Requirement: A secret is sealed as ciphertext, IV and secret version
Sealing a text SHALL return AES-256-GCM ciphertext, a random 12-byte IV and the version of the secret used, and nothing else. The key SHALL be derived with HKDF-SHA-256 from that secret, the deployment's salt and the consumer's purpose as info. Opening a sealed value SHALL return the exact text. The cipher stores nothing; the consumer keeps the three values in its own rows.

#### Scenario: Shape
- **WHEN** a module uses the cipher
- **THEN** these are its types, and `createSecrets` is the only constructor

```ts
/** A better-auth secret and the version it is stored under: its number as text, or "legacy". */
type Secret = { version: string; value: string };

/** What a consumer stores for one secret. `iv` has 12 bytes. */
type Sealed = { ciphertext: Uint8Array; iv: Uint8Array; keyVersion: string };

type Cipher = {
  /**
   * Encrypts under the newest secret. Every call draws a new IV. Rejects with TypeError, whose
   * message does not contain the text, for a text with an unpaired surrogate.
   */
  seal(plaintext: string): Promise<Sealed>;
  /** Rejects with SecretUnreadableError; never with another error for a bad value. */
  open(sealed: Sealed): Promise<string>;
  /** True when `keyVersion` is not the newest secret's version. */
  stale(keyVersion: string): boolean;
};

/** Carries neither plaintext, ciphertext nor key material; its message names the purpose and the version only. */
class SecretUnreadableError extends Error { readonly purpose: string; readonly keyVersion: string }

/** `secrets` is newest first and not empty; `salt` is the deployment's constant, not empty. */
function createSecrets(input: { secrets: Secret[]; salt: string }): Secrets;
```

#### Scenario: Round trip
- **WHEN** a consumer seals `sk-test-abcdwxyz` and opens the result
- **THEN** it gets `sk-test-abcdwxyz`, the IV has 12 bytes, and the ciphertext does not contain the text

#### Scenario: Two seals of one text
- **WHEN** the same text is sealed twice
- **THEN** the two results differ in IV and ciphertext, and both open to the text

#### Scenario: Characters outside ASCII
- **WHEN** a text with CJK characters and an emoji is sealed and opened
- **THEN** the opened text equals the original (the text is encrypted as UTF-8)

#### Scenario: Text that is not well-formed
- **WHEN** a text holding an unpaired surrogate (for example a lone `\ud83d`) is sealed
- **THEN** `seal` rejects with `TypeError` and returns no value, because UTF-8 cannot represent it and the opened text would differ from the original

#### Scenario: Text with U+0000
- **WHEN** a text holding U+0000 is sealed and opened
- **THEN** the opened text equals the original

### Requirement: Sealing follows the better-auth secret versions
New ciphertext SHALL use the first entry of `BETTER_AUTH_SECRETS`, or `BETTER_AUTH_SECRET` (version `legacy`) when `BETTER_AUTH_SECRETS` is unset. Opening SHALL use the secret of the version stored with the ciphertext; when `BETTER_AUTH_SECRETS` is set, `BETTER_AUTH_SECRET` serves only version `legacy`. `stale` SHALL be true for every version but the newest.

#### Scenario: Shape
- **WHEN** the runtime builds the secrets from the environment
- **THEN** it uses

```ts
/** Newest first: the entries of BETTER_AUTH_SECRETS in their order, then { version: "legacy", value: BETTER_AUTH_SECRET }. */
function secretsOf(env: Pick<Env, "BETTER_AUTH_SECRET" | "BETTER_AUTH_SECRETS">): Secret[];
```

#### Scenario: Rotation
- **WHEN** `BETTER_AUTH_SECRETS` changes from `1:old` to `2:new,1:old`
- **THEN** values sealed before still open with version 1 and report `stale` true, and new values carry version `2` and report `stale` false

#### Scenario: Legacy secret
- **WHEN** `BETTER_AUTH_SECRETS` is unset and a value is sealed, and later `BETTER_AUTH_SECRETS=3:new` is set
- **THEN** the value carries version `legacy` and still opens

### Requirement: A value that cannot be opened is reported, never guessed
Opening SHALL reject with `SecretUnreadableError` when the stored version has no configured secret, when the ciphertext or IV was altered, or when the value was sealed under another purpose, salt or secret. Neither the error nor any log record written by the cipher SHALL contain plaintext, ciphertext or key material.

#### Scenario: Version no longer configured
- **WHEN** a value sealed under version `1` is opened while only version `2` is configured
- **THEN** `open` rejects with `SecretUnreadableError` whose `keyVersion` is `1`

#### Scenario: Altered ciphertext
- **WHEN** one byte of a sealed value's ciphertext is changed and it is opened
- **THEN** `open` rejects with `SecretUnreadableError`

### Requirement: Each purpose has its own key
A cipher SHALL be bound to one purpose, a text matching `^[a-z][a-z0-9-]{0,47}/v[1-9][0-9]{0,3}$`, whose UTF-8 bytes are the HKDF info. A value sealed under one purpose SHALL NOT open under another. A purpose is as durable as the rows sealed under it: changing it makes them unreadable.

#### Scenario: Ciphertext moved between consumers
- **WHEN** a value sealed by the cipher of purpose `api-tokens/v1` is opened by the cipher of purpose `other/v1` of the same deployment
- **THEN** `open` rejects with `SecretUnreadableError`

#### Scenario: Another deployment's salt
- **WHEN** a value sealed with salt `a` is opened with the same secret and purpose and salt `b`
- **THEN** `open` rejects with `SecretUnreadableError`

### Requirement: A cipher is obtained only together with a re-encryption
`Secrets.use` SHALL be the only way to obtain a cipher, and SHALL require the consumer's purpose and a function that rewrites that consumer's stale rows under the newest secret and resolves with the number rewritten. It SHALL throw `Error` for a purpose outside the pattern and for a purpose used before on the same `Secrets`; both are programming errors found at startup, never request errors.

#### Scenario: Shape
- **WHEN** a module becomes a consumer
- **THEN** it calls `use` once, at assembly

```ts
type SecretConsumer = {
  purpose: string;
  /**
   * Rewrites every row of this consumer whose version is stale, without changing anything but
   * ciphertext, IV and version. A row that does not open is left as it is and not counted.
   * Running it twice in a row rewrites nothing the second time.
   */
  reencrypt: (cipher: Cipher) => Promise<number>;
};

type Secrets = {
  use(consumer: SecretConsumer): Cipher;
  /** One entry per consumer, in the order of their `use` calls. */
  reencrypt(): Promise<{ purpose: string; reencrypted: number }[]>;
};
```

#### Scenario: Same purpose twice
- **WHEN** `use` is called a second time with a purpose already used
- **THEN** it throws `Error` and returns no cipher

#### Scenario: Purpose outside the pattern
- **WHEN** `use` is called with purpose `Upstream Credentials`
- **THEN** it throws `Error`

### Requirement: Re-encryption runs every consumer
`Secrets.reencrypt` SHALL call the re-encryption of every consumer, one after another in the order of their `use` calls, each with its own cipher, and resolve with each consumer's count. When a consumer's function rejects, the remaining consumers SHALL still run, and `reencrypt` SHALL then reject with the first rejection; rows already rewritten stay rewritten.

#### Scenario: Two consumers after a rotation
- **WHEN** consumers `a/v1` and `b/v1` hold 2 and 0 stale rows and `reencrypt` is called
- **THEN** it resolves `[{ purpose: "a/v1", reencrypted: 2 }, { purpose: "b/v1", reencrypted: 0 }]`, and a second call resolves both counts as 0

#### Scenario: One consumer fails
- **WHEN** the function of `a/v1` rejects and `b/v1` holds 1 stale row
- **THEN** the row of `b/v1` is rewritten and `reencrypt` rejects with the rejection of `a/v1`

### Requirement: An administrator re-encrypts every consumer's secrets
`POST /api/admin/secrets/reencrypt` SHALL require the platform `admin` role, run `Secrets.reencrypt` and answer 200 with the total and each consumer's count. It takes no body. A rejection SHALL answer 500 `INTERNAL_ERROR`, with the cause in the log only.

#### Scenario: Shape
- **WHEN** an administrator calls the route
- **THEN** the response is

```ts
// POST /api/admin/secrets/reencrypt
// 200 { reencrypted: number; consumers: { purpose: string; reencrypted: number }[] }
//     `reencrypted` is the sum of the consumers' counts.
// 401 UNAUTHORIZED without a session; 403 FORBIDDEN without the admin role
// 500 INTERNAL_ERROR when a consumer's re-encryption rejected
```

#### Scenario: Not an administrator
- **WHEN** a signed-in user without the `admin` role calls the route
- **THEN** the response is 403 `FORBIDDEN` and no consumer's function was called

### Requirement: The cipher uses Web-standard APIs and knows no consumer
The cipher SHALL use only the Web Crypto API and other Web-standard APIs, SHALL NOT import any module under `modules/`, `infra/` or `runtime/`, and SHALL NOT read the environment itself: its secrets and salt are passed in. The salt is a constant in the deployment's code, chosen once per deployment; changing it makes every stored secret unreadable.

#### Scenario: Core layer
- **WHEN** the backend is built
- **THEN** the cipher's files compile under the core project (`ES2023` and `WebWorker` only, `types: []`) and pass the core layer's import restrictions
