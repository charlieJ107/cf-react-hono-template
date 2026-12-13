# 后端运维手册

> 中文镜像：[英文原文](runbook.md)。

怎样在两个目标上操作后端的数据库 schema：在 Cloudflare D1 和 Postgres 上执行迁移和 seed、给两边加一张表、修改 Better Auth 的表结构、第一个管理员，以及顺着日志追查一次故障。

模板有两套迁移，描述的是同样的表：

| | Cloudflare D1 | Postgres（Node） |
|---|---|---|
| 迁移 | `backend/db/d1/*.sql`，由 `wrangler d1 migrations apply` 按文件名顺序执行（`backend/wrangler.jsonc` 的 `migrations_dir`） | `backend/db/migrations/*.ts`，由 [kysely-ctl](https://github.com/kysely-org/kysely-ctl) 管理（配置：`backend/.config/kysely.config.ts`），只记录在 `kysely_migration` 表 |
| Seed | `backend/db/d1-seeds/default_organization.sql` | `backend/db/seeds/1792362343212_default_organization.ts` |
| 配置 | `backend/wrangler.jsonc`（绑定 `DB`）；`--remote` 需要先 `wrangler login` | 根目录 `.env` 的 `DATABASE_URL`；环境里已经设置的变量优先于文件 |

两边共同的规则：

- 迁移由人手动执行，在应用的新版本启动之前。CI、部署、应用和 Docker 镜像都不执行迁移。
- 默认组织（id 和 slug 都是 `default`）只有用 `joinDefaultTenant` 接纳用户的部署才需要。这样的部署用 seed 创建它，每个数据库在第一次迁移之后运行一次。再次运行不改变任何东西，组织被改名之后也一样。没有它时这个策略不接纳任何人并记一条警告（[tenancy 设计](../tenancy/design.zh-CN.md) §7）。使用模板默认选择时跳过这一步。
- 只在一次性的开发库里执行过、尚未发布的迁移可以修改或删除；重置开发库，从空库执行当前的迁移。已发布的迁移，或在任何非一次性环境里执行过的迁移，是冻结的：之后的 schema 变化要新建迁移。生成的 SQL 同样如此。

## D1

在仓库根目录运行（脚本在 `backend/` 里调用 `wrangler`）。

| 任务 | 命令 |
|---|---|
| 在本地开发库上执行待执行的迁移 | `npm run db:migrate:d1:local` |
| 在已部署的数据库上执行待执行的迁移 | `npm run db:migrate:d1:remote` |
| 创建默认组织（仅 `joinDefaultTenant`） | `npm run db:seed:d1:local` / `npm run db:seed:d1:remote` |
| 列出已执行和待执行的迁移 | 在 `backend/` 里 `npx wrangler d1 migrations list DB --local`（或 `--remote`） |
| 创建要部署的数据库（一次） | 在 `backend/` 里 `npx wrangler d1 create <name>`，再把返回的 id 填进 `backend/wrangler.jsonc` 的 `d1_databases[0].database_id` |
| 执行一条语句 | 在 `backend/` 里 `npx wrangler d1 execute DB --local --command "select …"`（或 `--remote`） |

- 本地数据库是 `backend/.wrangler/state` 下的文件，`wrangler d1 … --local` 和 Cloudflare 开发服务器（`npm run dev`）用的是同一份。它不需要 Cloudflare 账号。
- D1 的迁移没有 `down`。要重置本地数据库：停掉开发服务器，删除 `backend/.wrangler/state`，再重新执行迁移和 seed。已部署的数据库没有重置的办法。
- 新迁移是 `backend/db/d1/` 里下一个编号的文件（`0004_<name>.sql` 等），手写，或在 `backend/` 里用 `npx wrangler d1 migrations create DB <name>` 建一个空文件。文件名不以数字开头的文件会被测试的 schema 加载器忽略；`db/_generated.d1.sql` 是 better-auth 生成器的输出，不提交。

## Postgres

| 任务 | 命令 |
|---|---|
| 执行所有待执行的迁移 | `npm run db:migrate`（仓库根目录） |
| 创建默认组织（仅 `joinDefaultTenant`） | `npm run db:seed`（仓库根目录；它是唯一的 seed）。项目加了别的 seed 之后要单独运行它：`npm exec -w backend -- kysely seed:run --specific 1792362343212_default_organization` |
| 列出已执行／待执行的迁移 | `npx kysely migrate:list`（在 `backend/` 里） |
| 创建迁移 | `npx kysely migrate:make <name>`（在 `backend/` 里） |
| 回滚最后一个（仅限开发） | `npx kysely migrate:down`（在 `backend/` 里） |

- 开发库就是根目录 `.env` 里 `DATABASE_URL` 指向的那个库。
- 要重置它：把这个数据库清空（删掉重建，或删掉重建它的 schema），再运行 `npm run db:migrate` 和 seed。服务器上若还有别的数据库，它们的数据不在本应用的重置范围内。不要让凭据出现在命令输出和文档里。这不适用于生产数据库。
- 每个迁移的 `down` 删掉它的 `up` 建的东西，只用于一次性的数据库。

## 加一张表

一张表在同一次改动里加进两套迁移：

1. Postgres：在 `backend/` 里 `npx kysely migrate:make <name>`，然后写 `up` 和 `down`。
2. D1：在 `backend/db/d1/` 里加下一个编号的 `.sql` 文件，用 SQLite 的写法建同一张表：JSON 存成 `text`，时间存成由代码写入的 ISO 8601 `text`（D1 不能绑定 `Date`），布尔值存成 `integer`。
3. 所属数据表在所有者列之前有 `tenant_id text not null`，它出现在每个包含所有者列的键里，并带检查约束 `check (substr(tenant_id, 1, 9) <> 'personal:' or tenant_id = 'personal:' || <所有者列>)`；没有指向 `organization` 的外键（[tenancy 设计](../tenancy/design.zh-CN.md) §3）。把这张表加进 `backend/test/tenancy-postgres.ts` 的 `tenantNotNull` 或 `platformWide`，这个脚本遇到它不认识的表会失败。
4. 给两种数据库各写一个存储实现（`infra/postgres/`、`infra/sqlite/`），用同一套契约测试跑两者。SQLite 测试会自动加载 `db/d1/` 的每个文件。
5. 执行：`npm run db:migrate:d1:local` 和 `npm run db:migrate`。

在 D1 上，跨多条语句的写入不是原子的（[设计](../design.zh-CN.md) §4）：把它设计成单条语句或幂等的步骤。

## 修改 Better Auth 的表结构

Better Auth 决定它那些表的形状（`user`、`session`、`account`、`verification`、`apikey`、`organization`、`member`、`invitation`，以及插件加的列），但它**从不自己改数据库**：它的 `auth generate` 命令只产出“当前配置需要的”与“某个数据库已有的”之间的 SQL 差异。这份 SQL 在两套迁移里各成为一个迁移。

绝不要运行 `auth migrate`（它会绕过两套迁移）或 `auth init`（它生成的模块级单例不适合这个代码库）。

### 输入

- `backend/src/auth/options.ts`：`createAuthOptions()`，Better Auth 配置的唯一来源。两个运行时和两个 CLI 入口都用它，所以 CLI 看到的正是生产的插件集合。
- `backend/auth.ts`：Postgres 的 CLI 入口，CLI 自动发现它。它针对 `DATABASE_URL` 构造一个实例。
- `backend/auth.d1.ts`：SQLite 的 CLI 入口（`npm run auth:generate:d1 -w backend`）。它在一个用完即弃的本地 SQLite 文件上构造实例（`backend/.auth-schema.sqlite`，或 `AUTH_D1_SCHEMA_DB` 指定的路径），因为 D1 绑定在请求之外不存在。

应用代码不引用这两个入口。

配置的一次变化（一个插件、一个用户字段）要把下面**两个**流程都走一遍。

### 流程：Postgres

第 2–5 步在 `backend/` 里运行。

1. 修改 `createAuthOptions()`。
2. 确认开发库已在最新的迁移上：`npx kysely migrate:latest`。
3. 创建承载这次变化的迁移：`npx kysely migrate:make auth_<what>` → `db/migrations/<prefix>_auth_<what>.ts`。
4. 把 SQL 差异生成到**与该迁移同名的文件**里：

   ```bash
   npx auth generate --output db/sql/<prefix>_auth_<what>.sql --yes
   ```

   如果 CLI 回答 “Your schema is already up to date”，这次变化不需要 schema 迁移，删掉第 3 步建的迁移。
5. 让迁移原样执行这个文件（不要手抄 SQL），照 `db/migrations/*_auth_baseline.ts` 的写法：

   ```ts
   import { readFile } from 'node:fs/promises'
   import { type Kysely, sql } from 'kysely'

   const generatedSql = new URL('../sql/<prefix>_auth_<what>.sql', import.meta.url)

   export async function up(db: Kysely<any>): Promise<void> {
     await sql.raw(await readFile(generatedSql, 'utf8')).execute(db)
   }
   ```

   `down` 可选，要手写（生成的 SQL 没有回滚）。
6. 执行并确认：`npm run db:migrate`，然后再运行一次 `npx auth generate`，它必须报告 **“Your schema is already up to date.”**

kysely-ctl 会对迁移目录里每个非 TypeScript 文件发出警告，所以生成的 SQL 放在旁边的 `backend/db/sql/` 里，每个迁移一个同名文件。

### 流程：D1

在 `backend/` 里运行。生成器拿配置和那个用完即弃的 SQLite 文件比较，所以这个文件里要先有当前的 D1 schema。

1. 把当前的迁移加载进一个新的临时文件：

   ```bash
   rm -f .auth-schema.sqlite
   node --input-type=module -e 'import { DatabaseSync } from "node:sqlite"; import { readdirSync, readFileSync } from "node:fs"; const db = new DatabaseSync(".auth-schema.sqlite"); for (const f of readdirSync("db/d1").filter((n) => /^\d+_.*\.sql$/.test(n)).sort()) db.exec(readFileSync("db/d1/" + f, "utf8"));'
   ```

2. 生成差异：`npm run auth:generate:d1`。它写出 `db/_generated.d1.sql`，或回答 “Your schema is already up to date”（那就没有要加的东西）。
3. 把输出移成下一个编号的迁移 `db/d1/<number>_auth_<what>.sql`，加一行注释说明它是生成的、已冻结（参照 `0001_auth_baseline.sql`）。不要手改 SQL，也不要把生成的文件留在 `db/d1/` 里：`wrangler` 就是在这个目录里找迁移的。
4. 删掉 `.auth-schema.sqlite`，用 `npm run db:migrate:d1:local`（仓库根目录）执行，再运行 `npm test`：SQLite 测试会跑在新的 schema 上。

之后重复第 1–2 步，必须得到 “Your schema is already up to date.”

### 重新生成基线（仅限未发布时）

认证基线尚未发布时，插件的变化也可以改为重新生成基线。

- Postgres：让 `DATABASE_URL` 指向一个没有任何表的数据库（刚重置完的开发库），在 `backend/` 里运行：

  ```bash
  npx auth generate --output db/sql/1792362343211_auth_baseline.sql --yes
  ```

  迁移执行这个文件，然后补上生成器不产出的东西：`member ("organizationId", "userId")` 上的唯一索引 `member_organization_user`。
- D1：在 `backend/` 里删掉 `.auth-schema.sqlite`，让生成器从空文件开始，运行 `npm run auth:generate:d1`，用输出替换 `db/d1/0001_auth_baseline.sql` 里的语句，保留它开头的注释。唯一索引仍在 `0002_member_unique.sql` 里。

然后重置并迁移每个开发库，确认生成器报告 schema 已是最新。

## 第一个管理员

新部署没有管理员。在第一次登录之前把 `ADMIN_EMAIL` 设成第一个管理员的邮箱（写在 `.env` 里，或设为 Worker 的变量）：用这个邮箱创建的账号得到 `admin` 角色。已经存在的账号在下次登录时被提升；它的会话 cookie 把用户缓存五分钟，角色还没到时重新登录一次。用 OIDC 登录时，邮箱是提供商断言的那个。打开了邮箱密码登录时，任何人都能用这个邮箱注册，所以只提升邮箱已验证的账号：用 OIDC 登录，或先加上邮箱验证；模板的密码注册不验证邮箱，不会被提升。去掉这个变量不会收回角色；之后的管理员由已有管理员通过 Better Auth 的 admin API 设置。

## 从请求 id 追查故障

每个 `/api` 响应都带 `X-Request-Id`。客户端或前面的代理发来的 `X-Request-Id` 若是 1–255 个字母、数字、`_`、`-`、`=`，就用它；否则由服务器生成一个 UUID。处理这个请求期间写下的每条日志记录都有属性 `requestId`，值就是这个 id，请求启动的工作写下的记录也一样。

追查一次被报告的故障：

1. 从失败的响应里取 `X-Request-Id`（浏览器的网络面板；代理设置了这个头时，也可以看代理的日志）。
2. 找出带这个 `requestId` 的记录。
   - 生产环境的 Node：每行是一个 JSON 对象，例如 `docker logs <container> 2>&1 | grep '"requestId":"<id>"'`。
   - 开发环境的 Node：每条可读的记录把属性打印在消息行下面的几行里，`requestId` 在最前，所以搜索 `requestId: '<id>'`。
   - Cloudflare：每条记录是 Workers Logs 里的一行 JSON；在控制台里按 `requestId` 过滤，或在 `backend/` 里用 `npx wrangler tail` 实时查看。
3. `app.http` 记录给出方法、路径、状态码和耗时；未预期的 500 另有一条带错误及其堆栈的 `app.http` 记录。

Cloudflare 默认不设置 `X-Request-Id`（它发的是 `CF-Ray`）。在前面的某一层被配置成设置它之前，这个 id 是浏览器发来的那个（如果它发了），否则是服务器生成的。
