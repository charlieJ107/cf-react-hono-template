# 设计 — `secrets`

> 存储密钥加密器的持久设计。契约：`openspec/specs/secrets/cipher`。
> 英文原文：[design.md](design.md)。

## 1. 用途

应用保存的有些密钥以后必须原样交还给外部系统：用户为第三方服务填入的 API token、webhook 的签名密钥。它们不能只存哈希，要加密保存、使用时解开。`backend/src/secrets/` 是这种加密的唯一实现：把一段文本封存（seal）、再解开（open），并在部署的密钥轮换之后重新加密。

它只做加解密。没有表，不认识所有者（租户、用户或平台），也不认识任何功能。每个使用方把封存的值放在自己的行里，所以一个密钥属于它所在那一行的所有者；删除一个使用方模块，它的密钥随它的表一起消失。

模板带着这个加密器，但没有使用方：还没有任何表存着封存的值，重新加密返回空列表。第一个要存这类密钥的功能成为第一个使用方（§6）。

它和 `tenancy/` 一样是核心层文件夹，不是能力模块：只用 Web Crypto，不引用 `modules/`、`infra/`、`runtime/` 下的任何东西，也不读环境变量；密钥和 salt 由调用方传入。

## 2. 文件

| 文件 | 内容 |
|---|---|
| `backend/src/secrets/cipher.ts` | `createSecrets`、`Secrets`、`Cipher`、`Sealed`、`Secret`、`SecretConsumer`、`SecretUnreadableError`、`secretsOf` 和 `PURPOSE_PATTERN`。 |
| `backend/src/secrets/index.ts` | 这个文件夹的导出。 |
| `backend/src/secrets/deployment.ts` | `SECRET_SALT`，部署的 salt，别的什么都没有。新的部署只替换这一个文件。 |
| `backend/src/routes/admin-secrets.ts` | `POST /api/admin/secrets/reencrypt`。 |

## 3. 封存与解开

`seal(text)` 用最新的密钥和一个新的随机 12 字节 IV，以 AES-256-GCM 加密文本的 UTF-8，返回 `{ ciphertext, iv, keyVersion }`。使用方保存这三个值；解开时不需要别的。`open(sealed)` 返回原样的文本。含孤立代理项（例如单独的 `\ud83d`）的文本会被 `seal` 以 `TypeError` 拒绝：UTF-8 无法表示它，解开后就不会是同一段文本。

解不开的值会被报告，从不猜测：存储的版本没有配置密钥、密文或 IV 被改过、或者值是在另一个 purpose、salt 或密钥下封存的，`open` 都以 `SecretUnreadableError` 拒绝。这个错误只说出 purpose 和版本。加密器在封存和解开时不写日志；它的错误和日志记录都不带明文、密文或密钥材料。

解不开的值怎么处理由使用方决定：例如每行只记一次日志，并把需要这个密钥的东西视为不可用。

## 4. 密钥、purpose 与 salt

每把密钥用 HKDF-SHA-256 从一个 better-auth 密钥、部署的 salt 和使用方的 purpose（作为 info）派生。派生出的密钥按 purpose 和版本缓存；派生失败的不留在缓存里。

- **密钥。** `secretsOf(env)` 按新到旧列出：先是 `BETTER_AUTH_SECRETS` 的各项（保持顺序），再是作为版本 `legacy` 的 `BETTER_AUTH_SECRET`。设置了 `BETTER_AUTH_SECRETS` 时，`BETTER_AUTH_SECRET` 只用于 `legacy`。
- **Purpose。** 形如 `api-tokens/v1` 的文本（`^[a-z][a-z0-9-]{0,47}/v[1-9][0-9]{0,3}$`）。每个 purpose 有自己的密钥，所以复制到另一个使用方表里的值解不开。purpose 和在它下面封存的行一样持久：需要新派生方式的使用方换一个新 purpose（`…/v2`）并迁移自己的行。除了密钥版本，加密器没有别的版本逻辑。
- **Salt。** 部署代码里的一个常量（`secrets/deployment.ts`），在存下第一个密钥之前选定一次。它不是秘密，也不是环境变量：变量会招致修改，而修改它会让每个使用方存的每个密钥都解不开。随模板发布的值是 `cf-react-hono-template`；项目在第一次部署之前把它换成自己的值。

## 5. 使用方与重新加密

`Secrets.use({ purpose, reencrypt })` 是拿到加密器的唯一方式。使用方说出自己的 purpose，并交出一个函数：用最新密钥重写自己的过期行，以重写的行数 resolve。因为这个函数是唯一返回加密器的调用的参数，任何模块都不可能持有加密器却不参与重新加密。purpose 不符合模式或已经用过时，`use` 抛出错误：这是启动时就会发现的编程错误。这个函数以参数形式收到自己的加密器，因为它写在加密器存在之前。

使用方的重新加密重写每一个版本过期（`cipher.stale`）的行，只改密文、IV 和版本；解不开的行保持原样、不计数；连续跑两次，第二次什么都不重写。加密器检查不了别的模块的表，所以每个使用方在自己的 spec 里写明它的重新加密，并由自己的测试覆盖轮换。

`Secrets.reencrypt()` 按 `use` 调用的顺序依次运行每个使用方，各用自己的加密器，以每个使用方一项 `{ purpose, reencrypted }` resolve。某个使用方拒绝时，其余照常运行；每个拒绝都带着 purpose 记一条日志，然后 `reencrypt` 以第一个拒绝 reject。已经重写的行保持重写后的样子。

`POST /api/admin/secrets/reencrypt`（平台 `admin` 角色，没有请求体）运行它，返回 `{ reencrypted, consumers }`，其中 `reencrypted` 是总数。拒绝时返回 500 `INTERNAL_ERROR`，原因只在日志里。模板没有它的页面；管理员直接调用这个路由。

完整的轮换过程：把新密钥放在 `BETTER_AUTH_SECRETS` 的最前面、旧的留在后面；所有已有的值照常能解开并报告 `stale`；调用重新加密的路由；等每个使用方都不再报告过期，就可以去掉旧密钥。

## 6. 组装

每个运行时（`runtime/cloudflare/entry.ts`、`runtime/node/api.ts`）用环境变量和 salt 建一个 `Secrets`，并把它传给 `createApp`。项目加的使用方在两个运行时文件里各调用一次 `use`；下面的 `tokens` 代表这样一个使用方：

```ts
const secrets = createSecrets({ secrets: secretsOf(env), salt: SECRET_SALT });
const cipher = secrets.use({ purpose: TOKENS_PURPOSE, reencrypt: (c) => reencryptTokens(repository, c) });
const tokens = createTokens({ repository, cipher });
// createApp({ …, secrets })
```

每个使用方导出自己的 purpose 常量和重新加密函数，运行时不用重抄一遍。测试用测试 salt 建自己的 `Secrets`，像 `secrets/cipher.test.ts` 那样。加密器只用 Web Crypto，所以在 Workers 和 Node 上行为相同；封存的值放在哪里（Postgres 的 `bytea`、SQLite 的 `blob`）是使用方存储的事。

## 7. 它不做的事

- **存储密钥。** 共用一张密钥表的方案被否决：这张表得为所有者建模（没有租户的平台行、有租户的用户行），使用方删一行时还得同时删掉密钥，被删除的模块会留下它的密钥。
- **哈希凭据。** 只比较、从不交还的凭据（应用自己签发的令牌）由它的模块存成哈希，不封存。
- **把密文绑定到行上。** AES-GCM 可以把行 id 作为附加认证数据，让复制到同一张表另一行的密文解不开。这防的是能写数据库的人，而这个加密器不声称防这个（它声称的是数据库泄露不暴露明文）。已有的行没有附加数据，所以给某个使用方加上它就要重写它的行。等某个行属于不同用户的使用方需要时，可以给 `seal` 和 `open` 加一个可选参数，不改变已有的调用方。
- **单独的根密钥。** better-auth 密钥是所有存储密钥的根；它和数据库一起泄露，就会暴露全部。单独的根密钥是部署层面的决定。
