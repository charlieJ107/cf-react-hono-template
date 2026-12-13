# 设计 — cf-react-hono-template

> 中文镜像：[英文原文](design.md)。

> 长期文档层。模板的架构：形态、边界、模块表和已否决的方案。在[理念](philosophy.zh-CN.md)之下服务于[需求](requirements.zh-CN.md)。命令和日常约定在 [`AGENTS.md`](../AGENTS.md)；操作步骤在[运维手册](backend/runbook.zh-CN.md)。

---

## 1. 整体形态

```text
浏览器 ── React SPA (frontend/) ── 带类型的 Hono RPC 客户端 ──▶ /api/*

                         backend/src
        ┌────────────────────────────────────────────────────┐
        │ 核心层（只用 Web 标准 API）                         │
        │   app.ts  createApp(deps)                          │
        │   routes/  http/  config/  auth/  tenancy/         │
        │   secrets/  modules/                               │
        └───────────────▲───────────────────▲────────────────┘
                        │ deps              │ deps
        runtime/cloudflare/entry.ts   runtime/node/api.ts
          Worker，D1 绑定               Node 服务器，pg 连接池
          infra/d1、infra/sqlite        infra/postgres
```

一个仓库，两个 npm workspace。`frontend/` 是 React 单页应用。`backend/` 是 Hono API，它的核心层不认识任何平台；每个平台一个运行时，负责构造驱动并交给 `createApp`。生产环境里两个目标都从同一个源提供构建好的 SPA 和 API。

## 2. 分层

| 层 | 目录 | 可以使用 |
|---|---|---|
| 核心层 | `src/app.ts`、`src/settings-registry.ts`、`src/{routes,http,config,auth,tenancy,secrets,modules}` | Web 标准 API、Hono、Kysely 的查询构造器、zod、better-auth、LogTape。不能用 `infra/`、`runtime/`、`node:*`、Workers 绑定和 `process`。 |
| Infra | `src/infra/postgres`、`src/infra/d1`、`src/infra/sqlite` | 驱动，以及各自针对一种数据库的存储实现。实现核心层声明的接口。 |
| Runtime | `src/runtime/cloudflare`、`src/runtime/node` | 自己平台的一切。读取配置、构造 infra、调用 `createApp(deps)`、提供服务。 |

依赖只有一个方向：runtime → infra → 核心层。核心层通过 `AppDeps`（`app.ts`）和函数参数拿到它需要的东西，从不自己构造驱动。

这条边界有两道检查：

- **编译器。** 后端是四个 TypeScript 项目（`tsconfig.json` 只做 references）。`tsconfig.core.json` 用 `lib: ["ES2023", "WebWorker"]` 和 `types: []` 编译核心层，所以 Node 或 Workers 的全局对象在那里通不过类型检查。`tsconfig.node.json` 把 Node 运行时构建到 `dist/`。`tsconfig.cloudflare.json` 对照生成的 Worker 类型（`worker-configuration.d.ts`）检查 Worker 入口和 D1 dialect；Worker 本身由 Vite 打包。`tsconfig.tools.json` 检查 CLI 入口、迁移、seed 和测试。
- **Linter。** `no-restricted-imports` 禁止核心层引用 `infra/`、`runtime/` 和 `node:*`，并给 `modules/` 下的每个模块一个它可以引用的兄弟模块的允许列表（§12）。

`tenancy/store.ts` 虽然执行 SQL，却在核心层：它只在传入的 `db` 上用 Kysely 的构造器，而认证配置（与 better-auth CLI 共用的核心代码）需要它。

## 3. 运行时

### 3.1 Cloudflare Workers

`runtime/cloudflare/entry.ts` 是 Worker 的 `fetch` 处理函数，由 `backend/wrangler.jsonc` 配置。

- 绑定只在请求里才存在，所以应用在每个 isolate 的第一个请求时组装，并在这个 isolate 里保留。
- 配置是 Worker 的变量和 secret（`wrangler.jsonc` 的 `vars`、`wrangler secret put`、开发时的 `backend/.dev.vars`），由和 Node 相同的 `parseEnv` 校验。
- 数据库是 D1 绑定 `DB`，经 `infra/d1/dialect.ts`。
- 静态资源由平台提供（`wrangler.jsonc` 的 `assets`，带单页回退）。只有 `/api/*` 先到 Worker。
- 日志是 console 上每行一个 JSON 对象，由 Workers Logs 收集。日志上下文用到 `node:async_hooks`；兼容日期 2026-08-04 起 Node.js 兼容默认开启，所以 `wrangler.jsonc` 不设 `nodejs_compat` 标志。
- 构建和开发都经过带 Cloudflare 插件的 Vite（`frontend/vite.config.cloudflare.ts`）：一个进程同时提供 SPA 并运行 Worker，一次构建同时产出两者。

### 3.2 Node

`runtime/node/api.ts` 是一个 Node 进程。

- 配置是 `process.env`（开发时来自根目录的 `.env`）。
- 数据库是经 `pg` 连接池访问的 Postgres（`infra/postgres/db.ts`）。
- 设置了 `STATIC_ROOT` 时，它从同一个源提供构建好的 SPA，并回退到 `index.html`；`Dockerfile` 构建的单一镜像就是这样做的。
- `NODE_ENV=production` 时日志是 JSON 行，否则每条记录一行可读文本，属性缩进列在下面。
- 收到 SIGTERM 或 SIGINT 时先关 HTTP 服务器，再关连接池。
- 开发时 Vite（`frontend/vite.config.ts`）在 5173 端口提供 SPA，并把 `/api` 代理到 3000 端口上的这个进程。

### 3.3 两者共有的

同一个 `createApp`，同样的路由，同样的认证配置，同一套契约测试。给 `AppDeps` 加的成员在两个运行时文件里都要构造；一种存储在每个数据库上各有一个实现。

## 4. 数据库

有两套迁移，每张表在两套里都存在。

| | Postgres（Node） | D1（Cloudflare） |
|---|---|---|
| 迁移 | `backend/db/migrations/*.ts`，kysely-ctl，记录在 `kysely_migration` | `backend/db/d1/*.sql`，由 `wrangler d1 migrations apply` 执行 |
| 认证表结构 | 经 `backend/auth.ts` 运行 `auth generate`，输出到 `db/sql/`，由迁移执行 | 经 `backend/auth.d1.ts` 运行 `auth generate`；输出保存为 `db/d1/` 下一个带编号的文件 |
| 默认组织（仅 `joinDefaultTenant`） | seed `db/seeds/…_default_organization.ts` | seed `db/d1-seeds/default_organization.sql` |
| JSON | `jsonb` | 存 JSON 的文本 |
| 时间 | `timestamptz` | ISO 8601 文本，由代码写入 |
| 事务 | 有 | 没有交互式事务 |

D1 是一次只能执行一条语句（或一个 batch）的 SQLite；事务不能跨语句保持打开，也没有行锁。模板不掩盖这一点（[理念](philosophy.zh-CN.md)第 2 条）：

- **D1 的 dialect 拒绝开始事务。** `infra/d1/dialect.ts` 抛出错误；悄悄的空操作会让代码以为自己有其实没有的原子性和隔离。
- **Better Auth 在 SQLite 上不用事务运行**（认证配置里的 `transaction: false`）。它的多语句写入在那里不是原子的。
- **设置在 SQLite 上按命名空间乐观写入。** `infra/sqlite/settings.ts` 读出一个命名空间的行，在代码里合并，只在存的值没有变时写回，最多重试八次，然后失败而不覆盖。改不同成员的并发 patch 都会生效，与 Postgres 相同。涉及多个命名空间的 patch 在 Postgres 上是一个事务，在 SQLite 上是一串各自独立的写入，所以中途失败时前面的命名空间已经改了（[settings 设计](settings/design.zh-CN.md) §4）。
- **租户的写入在两边相同。** 接纳时加成员是单条幂等语句（`on conflict … do nothing`）；两种数据库都不需要为它开事务。个人空间不写任何地方：它没有行。

需要多条语句一起成功的功能，在 D1 上要设计成单条语句或幂等的步骤，否则就写明它在那里的保证更弱。

SQLite 实现的测试在 CI 里对着真正的 D1 schema 跑：一个内存 SQLite 数据库（Node 自带的 `node:sqlite`）按顺序执行 `db/d1/` 的每个文件。这检查的是 SQL 和 schema，不是 D1 自己的行为。Postgres 实现由按需运行的脚本检查，它们在真实数据库上自己建的 schema 里工作（[`AGENTS.md`](../AGENTS.md)“测试”一节）。

每张所属数据表的每个键里，`tenant_id` 都在所有者列之前（[tenancy 设计](tenancy/design.zh-CN.md) §3）。迁移由人执行；没有任何东西自动执行它们。

## 5. 认证与租户

Better Auth 是用户、会话、组织和成员关系的唯一存储。它的配置只有一个来源 `auth/options.ts`，两个运行时和 CLI 入口都用它，所以 `auth generate` 看到的表结构就是生产使用的表结构。插件：`admin`、`organization`、`apiKey`、`bearer`，以及在设置了 client id 和 secret 时对接 OIDC 提供商的 `genericOAuth`。

部署的选择是代码，不是环境变量：`auth/deployment.ts` 里有是否打开邮箱密码登录、用户是否有个人空间、用户能否创建组织、接纳策略和关闭的 organization 端点。前端镜像它要显示的那一项（`features/auth/deployment.ts`）。

租户是用户的个人空间或一个组织。每个已登录的请求在 `requireAuth` 里解析成一个所有者，即一个租户加一个用户（用户仍是活动组织的成员时用它，否则用个人空间）；路由只通过它访问所属数据。细节见 [tenancy 设计](tenancy/design.zh-CN.md)。

## 6. 密钥与配置

- 每个环境变量都在 `config/env.ts` 里由 `parseEnv(source)` 解析，它自己不读环境：Node 传入 `process.env`，Worker 传入它的 `env`。`DATABASE_URL` 在 schema 里是可选的，Node 运行时在启动时要求它。
- 应用必须交还给外部系统的密钥由 `secrets/` 封存（[secrets 设计](secrets/design.zh-CN.md)），密钥从 Better Auth 的 secret 和写在代码里的 salt 派生。模板里还没有它的使用方。
- 日志里不出现任何密钥。捕获到的错误在进入日志记录之前先被精简（`http/log-error.ts`）。

## 7. 前端

- React 19，React Router 8 只当路由库用（不用 framework mode，不用 loader）。`/` 是给未登录访客的落地页；其他页面都在 `RequireAuth` 之后，并懒加载 app shell。
- `src/app/` 放路由、品牌、导航注册表和设置分区列表；`src/features/<feature>/` 放各个功能；`src/api/` 放 RPC 客户端和 SWR 配置；`src/platform/` 放依赖宿主的东西。
- UI 是 shadcn（`base-vega`，Base UI）加 Tailwind CSS 4；生成的组件不手改。
- 会话来自 Better Auth 的客户端；其他数据来自以 API 路径为 key 的 SWR hook。

## 8. 前后端契约

- 前端从后端源码（`backend/app`）导入 `AppType`，调用 `hc<AppType>()`。没有生成的客户端，两者之间没有构建步骤。
- 请求用 zod 校验（`http/validate.ts`），它还拒绝含 U+0000 或孤立代理项的字符串。
- `/api` 下每个非 2xx 的 JSON 响应都是 `{ code, message, issues? }`。路由抛出 `AppError`，由 `onError` 转成响应。未预期的错误回答 `INTERNAL_ERROR`，并带着请求 id 记入日志。

## 9. 库的选择与锁定

| 选择 | 原因 | 离开的代价 |
|---|---|---|
| Hono | 不加改动地运行在 Workers 和 Node 上；它的 RPC 给客户端定型 | 路由和中间件要重写；它们后面的模块不用 |
| Kysely | 一个查询构造器覆盖 Postgres 和 SQLite／D1，没有 ORM 状态 | 存储实现要重写；它们很小，并且在接口后面 |
| Better Auth | 会话、OIDC、组织、API key，表结构可生成 | 它的表就是用户和租户数据；离开是一次数据迁移 |
| zod | 请求 schema、环境变量、设置定义 | 机械替换 |
| LogTape | 两个平台都能用，不依赖只有 Node 才有的 API | 机械替换 |
| shadcn／Base UI／Tailwind | 组件是仓库里的源码 | 除组件本身外没有 |

基础设施保持可替换：核心层没有平台 API，所以第三个运行时就是 `runtime/` 下的一个新目录，数据库不同时再加新的存储实现。

## 10. 已否决的方案

- **用一个数据库抽象掩盖差别。** 在 Postgres 上是真事务、在 D1 上是空操作的事务辅助函数，会让在 D1 上错误的代码看起来是对的。否决：dialect 抛错，每种存储按数据库写明自己的保证。
- **Worker 连 Postgres（经连接池或 HTTP 驱动）而不用 D1。** 这样只有一种数据库，但 Cloudflare 部署就需要第二个服务商。D1 是首选目标，因为除了 Cloudflare 账号什么都不需要。更想在 Workers 上用 Postgres 的项目可以加一个运行时变体。
- **在启动时或部署里执行迁移。** 迁移失败或只执行了一半时会把应用一起带垮，而且 Workers 上没有“启动”。迁移由人执行。
- **用环境变量表达部署的认证选择。** 这会诱使人在生产环境里改不该随手改的东西（谁能创建组织、怎样接纳用户）。它们是一个文件里的常量。
- **共用的 secrets 表。** 见 [secrets 设计](secrets/design.zh-CN.md) §7。
- **生成的 API 客户端或 OpenAPI 步骤。** RPC 类型直接来自源码；生成器多出一个构建步骤，以及对同一批路由的第二份描述。
- **ESLint。** typescript-eslint 不支持 TypeScript 7；用带 type-aware 规则的 Oxlint。

## 11. 模块

列出的就是存在的全部。

| 部分 | 位置 | 是什么 | 文档／契约 |
|---|---|---|---|
| App | `src/app.ts` | `createApp(deps)`：挂载中间件和路由；导出 `AppType` | 本文档 |
| HTTP | `src/http/` | 错误、校验、`requireAuth`、`requireAdmin`、请求 id 和请求日志 | `observability/logging`、`tenancy/owner` |
| Config | `src/config/env.ts` | `parseEnv` | 本文档 §6 |
| Auth | `src/auth/` | Better Auth 配置、部署的选择、日志桥接 | 本文档 §5 |
| Tenancy | `src/tenancy/` | `Owner`、成员关系 store、接纳策略 | [tenancy](tenancy/design.zh-CN.md)；`tenancy/owner`、`tenancy/membership` |
| Secrets | `src/secrets/` | 存储密钥的加密器 | [secrets](secrets/design.zh-CN.md)；`secrets/cipher` |
| Settings | `src/modules/settings/`、`src/settings-registry.ts` | 声明的设置、解析、修改；没有登记任何命名空间 | [settings](settings/design.zh-CN.md)；`settings/store`、`settings/http-api`、`settings/console` |
| Messages | `src/modules/messages/storable.ts` | 把数据库文本列存不下的字符（U+0000、孤立代理项）从来自外部的值里替换掉 | 代码注释 |
| Routes | `src/routes/` | `GET /api/health`、`GET /api/me`、`GET`／`PATCH /api/settings`、`POST /api/admin/secrets/reencrypt`；Better Auth 在 `/api/auth/*` | 上面各 spec |
| Infra | `src/infra/` | `postgres/`（连接池、设置）、`d1/`（dialect）、`sqlite/`（设置） | 本文档 §4 |
| Runtimes | `src/runtime/` | `cloudflare/` 和 `node/` | 本文档 §3 |
| Frontend | `frontend/src/` | Shell、落地页、首页、个人资料、设置页、认证 | 本文档 §7 |

日志（`observability`）不是一个目录：它是每个部分都在用的 LogTape，由各运行时配置，契约在 `openspec/specs/observability/logging`。

## 12. 能力与功能

### 12.1 依赖只有一个方向

```text
项目加的功能                 （路由、页面；可以使用任何模块）
        │
模块                         （能力：settings 等；每个只引用它所建立在其上的模块）
        │
核心层目录                   （http、config、auth、tenancy、secrets）
```

- **能力模块**（`modules/<name>`）不认识任何功能。它暴露一个接口，声明自己需要的存储接口，并且是自己的表的唯一写入者。
- 一项功能之下的东西不引用它。`app.ts`、两个运行时文件、`settings-registry.ts`、测试依赖、前端的 `nav.ts`、`router.tsx` 和 `settings-sections.ts`，以及模块在 `.oxlintrc.json` 里的 override 是**组合点**：只有这些地方点名每项功能，每项一行。
- 因此移除一项功能就是删掉它的文件和它的那些行（[removing-a-feature.md](removing-a-feature.zh-CN.md)）。

### 12.2 接口需要第二个实现

接口声明在已有或确定会有两个实现的地方：存储有 Postgres 和 SQLite（以及测试用的内存实现）；运行时有 Cloudflare 和 Node。“以后也许用得上”的、背后只有一个实现的接口是发明出来的层（[理念](philosophy.zh-CN.md)第 2 条）。
