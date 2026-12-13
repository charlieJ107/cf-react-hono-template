# Design — `secrets`

> Durable design of the cipher of stored secrets. Contract: `openspec/specs/secrets/cipher`.
> Chinese mirror: [design.zh-CN.md](design.zh-CN.md).

## 1. What it is for

Some secrets the application keeps must later be handed back unchanged to an outside system: an
API token a user entered for a third-party service, a webhook's signing secret. They cannot be hashed; they are stored
encrypted and opened when used. `backend/src/secrets/` is the one implementation of that
encryption: it seals a text and opens it again, and re-encrypts after the deployment's secret has
been rotated.

It only encrypts and decrypts. It has no table, knows no owner (tenant, user or platform) and no
feature. Each consumer keeps the sealed values in its own rows, so a secret belongs to whoever owns
the row it sits in, and removing a consumer module removes its secrets with its table.

The template ships the cipher without a consumer: no table holds a sealed value yet, and
re-encryption answers an empty list. The first feature that stores such a secret becomes the first
consumer (§6).

It is a core-layer folder like `tenancy/`, not a capability module: it uses Web Crypto only,
imports nothing under `modules/`, `infra/` or `runtime/`, and does not read the environment; its
secrets and salt are passed in.

## 2. Files

| File | What it holds |
|---|---|
| `backend/src/secrets/cipher.ts` | `createSecrets`, `Secrets`, `Cipher`, `Sealed`, `Secret`, `SecretConsumer`, `SecretUnreadableError`, `secretsOf` and `PURPOSE_PATTERN`. |
| `backend/src/secrets/index.ts` | The folder's exports. |
| `backend/src/secrets/deployment.ts` | `SECRET_SALT`, the deployment's salt, and nothing else. A new deployment replaces this one file. |
| `backend/src/routes/admin-secrets.ts` | `POST /api/admin/secrets/reencrypt`. |

## 3. Sealing and opening

`seal(text)` encrypts the text as UTF-8 with AES-256-GCM under the newest secret and a new random
12-byte IV, and returns `{ ciphertext, iv, keyVersion }`. The consumer stores the three values;
nothing else is needed to open them. `open(sealed)` returns the exact text. A text with an
unpaired surrogate (a lone `\ud83d`) is refused by `seal` with a `TypeError`: UTF-8 cannot
represent it, so it could not be opened to the same text.

A value that cannot be opened is reported, never guessed: `open` rejects with
`SecretUnreadableError` when the stored version has no configured secret, when the ciphertext or
IV was altered, or when the value was sealed under another purpose, salt or secret. The error
names the purpose and the version only. The cipher logs nothing when it seals or opens; neither
its errors nor its log records carry plaintext, ciphertext or key material.

What the consumer does with an unreadable value is its own decision: for example, log once per
row and treat whatever needs the secret as unavailable.

## 4. Keys, purposes and the salt

Each key is derived with HKDF-SHA-256 from a better-auth secret, the deployment's salt, and the
consumer's purpose as info. Derived keys are cached per purpose and version; a rejected derivation
is not kept.

- **Secrets.** `secretsOf(env)` lists them newest first: the entries of `BETTER_AUTH_SECRETS` in
  their order, then `BETTER_AUTH_SECRET` as version `legacy`. With `BETTER_AUTH_SECRETS` set,
  `BETTER_AUTH_SECRET` serves only `legacy`.
- **Purpose.** A text like `api-tokens/v1` (`^[a-z][a-z0-9-]{0,47}/v[1-9][0-9]{0,3}$`).
  Each purpose has its own key, so a value copied into another consumer's table does not open. A
  purpose is as durable as the rows sealed under it: a consumer that needs a new derivation takes
  a new purpose (`…/v2`) and migrates its own rows. The cipher has no version logic beyond the
  secret version.
- **Salt.** A constant in the deployment's code (`secrets/deployment.ts`), chosen once before the
  first secret is stored. It is not secret and not an environment variable: a variable invites
  changing it, and changing it makes every stored secret of every consumer unreadable. The
  value shipped is `cf-react-hono-template`; a project replaces it with one of its own before its
  first deployment.

## 5. Consumers and re-encryption

`Secrets.use({ purpose, reencrypt })` is the only way to obtain a cipher. The consumer names its
purpose and hands over a function that rewrites its own stale rows under the newest secret and
resolves with the number rewritten. Because the function is an argument of the only call that
returns a cipher, no module can hold a cipher without taking part in re-encryption. `use` throws
for a purpose outside the pattern or one already used: these are programming errors found at
startup. The function receives its cipher as an argument, because it is written before the cipher
exists.

A consumer's re-encryption rewrites every row whose version is stale (`cipher.stale`), changing
nothing but ciphertext, IV and version; it leaves a row that does not open as it is and does not
count it; run twice, it rewrites nothing the second time. The cipher cannot check another
module's table, so each consumer's own spec states its re-encryption and its tests cover rotation.

`Secrets.reencrypt()` runs every consumer, one after another in the order of their `use` calls,
each with its own cipher, and resolves with one `{ purpose, reencrypted }` per consumer. When a
consumer rejects, the others still run; each rejection is logged with its purpose, and
`reencrypt` then rejects with the first one. Rows already rewritten stay rewritten.

`POST /api/admin/secrets/reencrypt` (platform `admin` role, no body) runs it and answers
`{ reencrypted, consumers }`, where `reencrypted` is the sum. A rejection answers 500
`INTERNAL_ERROR`, with the cause in the log only. The template has no page for it; an
administrator calls the route directly.

Rotation, end to end: put the new secret first in `BETTER_AUTH_SECRETS` and keep the old ones
after it; every existing value still opens and reports `stale`; call the re-encrypt route; once
every consumer reports nothing stale, the old secret can be removed.

## 6. Assembly

Each runtime (`runtime/cloudflare/entry.ts`, `runtime/node/api.ts`) builds one `Secrets` from the
environment and the salt and passes it to `createApp`. A consumer a project adds calls `use` once,
in both runtime files; `tokens` below stands for such a consumer:

```ts
const secrets = createSecrets({ secrets: secretsOf(env), salt: SECRET_SALT });
const cipher = secrets.use({ purpose: TOKENS_PURPOSE, reencrypt: (c) => reencryptTokens(repository, c) });
const tokens = createTokens({ repository, cipher });
// createApp({ …, secrets })
```

Each consumer exports its purpose constant and its re-encryption function, so the runtime does
not retype them. Tests build their own `Secrets` with a test salt, as `secrets/cipher.test.ts`
does. The cipher uses Web Crypto only, so it behaves the same on Workers and on Node; where the
sealed values live (Postgres `bytea`, SQLite `blob`) is the consumer's storage.

## 7. What it does not do

- **Store secrets.** A shared secrets table was rejected: it would have to model owners (platform
  rows without a tenant, user rows with one), a consumer deleting a row would have to delete the
  secret too, and a removed module would leave its secrets behind.
- **Hashed credentials.** A credential that is only compared, never handed back (a token
  the application itself issued), is stored as a hash by its module, not sealed.
- **Bind a ciphertext to its row.** AES-GCM could take the row id as additional authenticated
  data, so that a ciphertext copied to another row of the same table fails to open. That defends
  against someone who can write to the database, which this cipher does not claim (it claims that
  a leaked database does not reveal plaintext). Existing rows have none, so adding it for a
  consumer means rewriting its rows. An optional argument on `seal` and `open` can be added
  without changing existing callers, when a consumer whose rows belong to different users needs it.
- **A separate root secret.** The better-auth secret is the root of every stored secret; leaking
  it together with the database reveals them. A separate root is a deployment decision.
