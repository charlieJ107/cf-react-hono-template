# AGENTS.md

cf-react-hono-template：一个全栈应用模板，新项目从它开始（GitHub 的 "Use this template"）。前端是 React SPA，后端是 Hono API，同一套代码部署到 **Cloudflare Workers + D1**（首选）或 **Node + Docker + Postgres**。模板不带任何业务功能：只有登录、租户、设置、密钥加密和日志这些每个应用都要的基础。
本文件只记录**已经确认**的约定；尚未拍板的设计不要写进来，也不要当作约定执行。

文档体系遵循 [`docs/coding.md`](docs/coding.md)（spec-driven development 工作约定），开工前先读它和 [`docs/README.md`](docs/README.md)。时间线层（每个任务的 proposal / 增量 spec / design / tasks / notes）由 OpenSpec 管理，放在 `openspec/`；它与 `coding.md` 的对应关系见 [`docs/workflow.md`](docs/workflow.md)。

## 从本模板开始新项目

新项目的第一个任务是把模板的占位值换成自己的。做完后删掉本节。

- **`SECRET_SALT`**（`backend/src/secrets/deployment.ts`）：模板里的值是 `cf-react-hono-template`。**在第一次部署之前**换成项目自己的值（任意字符串，不是秘密）。一旦存过任何密钥就永远不能再改，改了就解不开已存的密钥。
- **品牌**：`frontend/src/app/brand.ts`（名称、标语、logo）、`frontend/index.html` 的 `<title>`、`frontend/public/icon.svg` 与 `favicon.ico`（模板里是模板作者的图标，项目要换成自己的）。
- **包名**：根目录 `package.json` 的 `name` 和 `version`（同时改 `package-lock.json` 里对应的两处）。
- **Cloudflare**：`backend/wrangler.jsonc` 的 `name`（Worker 名）、`d1_databases[0].database_name` 和 `database_id`（模板里是全零的占位值；在 `backend/` 里运行 `npx wrangler d1 create <名字>`，把返回的 id 填进去）。改了 `wrangler.jsonc` 的绑定之后运行 `npm run cf-typegen -w backend` 重新生成 `backend/worker-configuration.d.ts`。只部署到 Node 的项目可以不管这一项。
- **租户选择**：`backend/src/auth/deployment.ts`（是否有个人空间、用户能否创建组织、接纳策略、关闭的 organization 端点），见下面“认证”一节。模板默认是一个也支持组织的消费者应用；所有用户共用一个组织的项目改用 `joinDefaultTenant` 并运行默认组织的 seed。
- **登录**：模板预置的 OIDC 提供商是 `auth.zhuoling.space`（providerId `zhuoling.space`，环境变量 `ZHUOLING_SPACE_CLIENT_ID`／`ZHUOLING_SPACE_CLIENT_SECRET`；两个变量没设时不注册这个提供商）。用别的提供商时改 `backend/src/auth/options.ts` 的 `genericOAuth` 配置和 `frontend/src/features/auth/auth-client.ts`（provider id、账号设置地址）。
- **邮箱密码登录（可选）**：没有身份提供商的应用把 `backend/src/auth/deployment.ts` 的 `emailAndPassword` 和 `frontend/src/features/auth/deployment.ts` 的 `emailAndPassword` 一起改成 `true`，落地页就多出登录／注册表单；不需要改表。注意：打开它之后，`ADMIN_EMAIL` 只提升邮箱已验证的账号（任何人都能用这个邮箱注册），而模板的注册不验证邮箱；第一个管理员要么用 OIDC 登录（提供商断言的邮箱已验证），要么由项目先加上邮箱验证。
- **OpenSpec 的语言**：模板带两套项目 schema，英文的 `zhuoling.space.en`（`openspec/config.yaml` 选中）和中文的 `zhuoling.space.zh`。要用中文写变更，用 `openspec/config.zh.yaml` 的内容替换 `openspec/config.yaml`（`docs/workflow.md` §6）。项目开始时选定一种。
- **许可证**：模板以 MPL-2.0 发布（根目录 `LICENSE`）。项目自己决定是否保留。
- **长期文档**：`docs/goal.md`、`docs/requirements.md`、`docs/philosophy.md`、`docs/design.md` 写的是模板；改写成项目自己的。`docs/decisions.md` 和 `docs/changelog.md` 是空的，从项目的第一条开始。根目录 `README.md` 同样改写。
- **只用一个部署目标的项目**可以删掉另一个：不用 Node 就删 `backend/src/runtime/node/`、`infra/postgres/`、`db/migrations/`、`db/seeds/`、`db/sql/`、`Dockerfile` 和对应脚本；不用 Cloudflare 就删 `runtime/cloudflare/`、`infra/d1/`、`infra/sqlite/`、`db/d1/`、`db/d1-seeds/`、`wrangler.jsonc`、`frontend/vite.config.cloudflare.ts` 和对应脚本。两者都保留时，每个改动都要让两边继续成立。

## 工作方式

- 一步一步推进：先说明要做什么、改哪些文件，得到确认后再动手；只做被要求的部分。
- 优先使用各工具官方 CLI 的默认产物（create-vite、create-hono、shadcn、kysely init、wrangler），再做有针对性的调整；不要凭空手写本该由 CLI 生成的配置。
- 只在被要求时提交（commit）或推送；不要运行 `git stash` 等会影响其他工作树的命令。
- 读取 `.env` 或 `backend/.dev.vars` 时只看需要的变量，不要整体打印（里面有 secret）。
- Feature 及以上的任务走 OpenSpec：`/opsx:propose`（只产出规划文档，用户确认后才实现）→ `/opsx:apply` → `/opsx:archive`；Quick-fix 不建 change。改动完成前 `npx openspec validate --all --strict --no-interactive` 必须通过（与 lint / build / test 一起，CI 同样运行）。`openspec/` 下的产物用 `openspec/config.yaml` 选定的语言书写，不做另一种语言的镜像；`.claude/commands/opsx/` 与 `.claude/skills/openspec-*/`（以及 `.agents/`、`.cursor/`、`.gemini/`、`.github/prompts/`、`.github/skills/` 下的同类文件）由 `openspec update` 生成，不手改。

## Git 与 GitHub 协作

- 协作规范见 [`CONTRIBUTING.md`](CONTRIBUTING.md)（[中文镜像](CONTRIBUTING.zh-CN.md)）：提交消息使用小写 `[type]` 前缀（如 `[docs]`），分支与 PR 按变更类型命名；GitHub 协作内容使用英文。
- 默认分支是 `master`。代码及可执行配置走 Issue → 类型分支 → Draft PR → 本地验证与 CI → 人类审核当前 head SHA → 合并；纯文档及非可执行 Issue／PR 模板可走简化流程。提交、推送及外部协作操作仍遵循用户授权。
- Issue 收集问题和最终解决结论；PR 记录方案、进度、验证与评审。SDD 契约和阶段文档继续按 `docs/coding.md` 维护，由 PR 引用。文档获批不等于实现完成。

## 仓库结构

npm workspaces（Node ≥ 24，npm 自带）：

```
.env / .env.example            Node 运行时、kysely-ctl 和 better-auth CLI 的环境变量（根目录）
backend/.dev.vars(.example)    Cloudflare 开发服务器里 Worker 的变量
backend/wrangler.jsonc         Worker 的配置（入口、静态资源、D1 绑定、非秘密变量）
docs/                          文档（见 docs/README.md）
openspec/                      OpenSpec：契约（specs/）和每个任务的 change
frontend/                      React SPA（Vite）
backend/                       Hono API；src/runtime/cloudflare 和 src/runtime/node 是两个运行时
```

- 依赖统一提升到根目录 `node_modules` 与 `package-lock.json`；给某个 workspace 装依赖用 `npm i -w <frontend|backend> <pkg>`，仓库级工具（oxlint、concurrently、vitest、openspec）装在根目录。在 Windows 上加依赖可能丢掉 lockfile 里其他平台的可选依赖，导致 Linux 上 `npm ci` 失败；出现时在 Linux 容器里用较新的 npm 重新生成 lockfile。
- workspace 之间不用 `workspace:` 协议，前端以 `"backend": "*"` 依赖后端。`wrangler` 和 `@cloudflare/vite-plugin` 装在 `frontend`（构建和部署从那里运行），`backend` 的 `wrangler` 脚本用的是提升到根目录的同一个包。
- 加功能的约定见 [`docs/removing-a-feature.md`](docs/removing-a-feature.md)：一项功能之下的东西不引用它；它在组合点里的每一行都只属于它自己，所以以后去掉它只需要删文件和删行，不写新逻辑。组合点是 `backend/src/app.ts`（import、`AppDeps` 成员、`.route`、`export type`）、两个运行时的组装文件 `runtime/cloudflare/entry.ts` 和 `runtime/node/api.ts`（一段构造代码，`createApp` 每行一个成员）、`settings-registry.ts`、`backend/test/app-deps.ts`，以及前端 `app/` 下的 `nav.ts`、`router.tsx`、`settings-sections.ts`；后端模块还在 `.oxlintrc.json` 里有一段自己的 override。写不成这样时先改结构。

## 常用命令

在仓库根目录执行：

| 用途 | 命令 |
|---|---|
| 安装依赖 | `npm install` |
| Cloudflare 开发服务器（Worker 和 SPA 在同一个 Vite 进程里，:5173） | `npm run dev` |
| Node 开发服务器（`[api]` 后端 :3000，`[web]` 前端 :5173，`/api` 由 Vite 代理到后端） | `npm run dev:node`（只启动一边：`npm run dev:api` / `npm run dev:web`） |
| Cloudflare 构建（后端 `tsc -b` 类型检查全部项目，前端类型检查并把 SPA 和 Worker 一起打包到 `frontend/dist/`） | `npm run build` |
| Node 构建（后端输出到 `backend/dist/`，SPA 输出到 `frontend/dist/`） | `npm run build:node` |
| Cloudflare 构建后检查能否部署（`wrangler deploy --dry-run`，不上传） | `npm run check` |
| 构建并部署到 Cloudflare | `npm run deploy` |
| 以生产方式启动 Node 后端（先 `npm run build:node`；环境变量来自进程环境，托管前端需设置 `STATIC_ROOT`） | `npm run start` |
| Lint 全仓库 | `npm run lint` |
| 运行全部测试 | `npm test`（只跑一个 workspace：`npx vitest run --project backend` / `--project frontend`） |
| D1：执行迁移（本地开发库 / 远端） | `npm run db:migrate:d1:local` / `npm run db:migrate:d1:remote` |
| D1：建默认组织（只有使用 `joinDefaultTenant` 的部署需要；每个库在第一次迁移后做一次） | `npm run db:seed:d1:local` / `npm run db:seed:d1:remote` |
| Postgres：执行迁移 | `npm run db:migrate` |
| Postgres：建默认组织（只有使用 `joinDefaultTenant` 的部署需要；每个库在第一次迁移后做一次；目前只有这一个 seed） | `npm run db:seed` |
| 为 D1 生成 better-auth 的表结构差异 | `npm run auth:generate:d1 -w backend`（流程见 runbook） |
| 改了 `wrangler.jsonc` 的绑定后重新生成 Worker 类型 | `npm run cf-typegen -w backend` |
| 构建 Docker 镜像（Node） | `docker build -t <name> .`（运行时 `docker run --env-file .env -p 3000:3000 …`） |

数据库迁移的其他操作和 better-auth 表结构变更流程见 [`docs/backend/runbook.md`](docs/backend/runbook.md)。

一项改动完成前，跑通 `npm run lint`、`npm run check`（Cloudflare 构建加 dry-run 部署；它包含 `npm run build`）、`npm run build:node`、`npm test` 和 `npx openspec validate --all --strict --no-interactive`（与 CI 相同，见 `.github/workflows/ci.yml`）。

## 开发服务器

- 两种模式，端口都固定，被占用时不要换端口绕过：
  - `npm run dev`（Cloudflare）：只有 5173（`strictPort`）。Vite 加 Cloudflare 插件（`frontend/vite.config.cloudflare.ts`）在一个进程里同时跑 SPA 和 Worker，`/api` 不经代理。Worker 的变量来自 `backend/.dev.vars`，数据库是本地 D1，状态保存在 `backend/.wrangler/state`（与在 `backend/` 里运行的 `wrangler d1 … --local` 是同一份）。
  - `npm run dev:node`（Node）：后端 3000，前端 5173（`strictPort`，`frontend/vite.config.ts` 把 `/api` 代理到 3000）。变量来自根目录 `.env`，数据库是 `DATABASE_URL` 指向的 Postgres。
- 两种模式下浏览器访问的都是 `http://localhost:5173`，所以 `BETTER_AUTH_URL` 在开发时都必须是这个地址；OIDC 回调地址是 `<BETTER_AUTH_URL>/api/auth/callback/zhuoling.space`，注册在提供商那里的地址包含这个端口。
- 人类开发者通常自己在终端里跑开发服务器。Agent 启动前先检查要用的端口（5173，Node 模式还有 3000）是否已被占用；若被占用，说明情况并询问，不要擅自结束别人的进程。
- Agent 自己启动的开发服务器，在任务完成后必须关掉，并确认端口已释放，然后提醒人类自行启动。
- Windows 上强制结束 `concurrently` 父进程（`dev:node`）不会结束它启动的子进程（Vite、Node）。要按端口或进程树结束（`taskkill /T /F /PID <pid>`），再确认端口确实已释放。

## Lint

- 根目录 `.oxlintrc.json` 是全仓库的基础配置；`frontend/.oxlintrc.json` 通过 `extends` 继承并加上 React 规则。Oxlint 为每个文件自动使用离它最近的 `tsconfig.json` 解析 import，前后端各自的 tsconfig 不需要额外配置。
- Oxlint 开启 type-aware（`oxlint-tsgolint`），`typescript/no-deprecated` 为 error：`tsc` 不报告 `@deprecated` API，由 lint（及 CI）拦下。遇到时按提示迁移到替代 API，不要用 disable 注释绕过。其他默认的 type-aware 规则（如 `unbound-method`、`no-floating-promises`）同样生效：回调类型用属性语法 `onX: (…) => R`，不用方法语法 `onX(…): R`。确属有意的用法，优先换成语义相同、不触发规则的写法并用注释说明原因；换不了时经确认后用 `// oxlint-disable-next-line <rule> -- <原因>`。
- 后端核心层（`app.ts`、`settings-registry.ts` 与 `routes/modules/ports/jobs/tenancy/secrets/auth/db/config/http`）由 `no-restricted-imports` 禁止引用 `infra/`、`runtime/` 和 `node:*`。
- 方向规则（`docs/removing-a-feature.md`）：`backend/src/modules` 下每个模块在 `.oxlintrc.json` 里有一个 override，列出它可以引用的兄弟模块（它所建立在其上的模块，即 allow-list）；`modules/settings` 的列表是空的。没有自己 override 的新模块落到通用的 `modules/**` override；模块里再嵌一层的目录（`modules/x/sub/`）落到另一个通用 override，在有自己的列表之前不能引用任何兄弟模块。任何模块都不许引用 `app.ts`、`routes/` 和 `settings-registry.ts`。模块要多依赖一个模块时，在同一次改动里改它的列表并写明原因；每个 override 都重复核心层的规则（`infra/`、`runtime/`、`node:*`）。oxlint 的 `group` 里只要有一条取反（`!…`）匹配到某个 import，这个 override 的所有规则都放过它，所以列表只取反允许的模块（或入口文件），从不写 `!../../**`，用 `../[!.]*/**` 表示任意兄弟模块；带 lookahead 的 `regex` 不会匹配任何东西。
- shadcn CLI 生成或照搬自 shadcn 文档的文件（`components/ui/**`、`hooks/use-mobile.ts`、`components/theme-provider.tsx`）不做 lint，也不手改。`backend/src/infra/d1/dialect.ts` 改自第三方的 kysely-d1（文件头保留其 MIT 许可），只改了一处：`beginTransaction` 抛错而不是空操作。
- 改完代码后运行 `npm run lint`，**如实汇报**所有 error 和 warning（不要省略、不要只说"通过"）。自己引入的问题要修复；不确定该不该改的，说明原因并询问。不要为了让 lint 变绿而关闭规则、加忽略或 disable 注释，除非已得到确认。

## 技术栈与版本约定

- TypeScript `~7.0.2`（Go 原生实现）。TS 7 已移除 `baseUrl`，路径别名只写 `paths`。
- Lint 用 Oxlint；typescript-eslint 不支持 TS 7，不要引入 ESLint。
- 前端：React 19、Vite 8、Tailwind CSS 4（`@tailwindcss/vite`）、shadcn（style `base-vega`，底层 Base UI）。
  - Base UI 组件没有 `asChild`，用 `render` prop（例如 `render={<Link to="…" />}`）。
  - React Router 8 只作为路由库使用（`createBrowserRouter` + `RouterProvider`），不用 framework mode，不用 loader/action。
  - 数据请求见下方"前后端契约"中的 API 调用标准。登录会话用 better-auth 自带的 `authClient.useSession()`，不走 SWR。
  - 主题用 shadcn 官方 Vite 方案的 `components/theme-provider.tsx`，不用 `next-themes`。
- 后端：Hono、Kysely、zod、better-auth 1.7、LogTape。Node 运行时用 `@hono/node-server` 和 `pg`，开发时用 `node --watch --import tsx`（`tsx watch` 在 `concurrently` 下无法启动）；Cloudflare 运行时用 D1 绑定（`infra/d1/dialect.ts`），LogTape 的上下文要用 `node:async_hooks`：兼容日期 2026-08-04 起 Worker 默认开启 Node.js 兼容，`wrangler.jsonc` 不设 `nodejs_compat` 标志。兼容日期设为改动当天即可，Cloudflare 会回落到它支持的最新日期。

## 前端结构

- 路由：`/` 由 `GuestOnly` 包裹（已登录直接跳 `/home`）；受保护页面由 `RequireAuth` 包裹（未登录跳 `/` 并带 `returnTo`），其下是懒加载的 `AppShell`，落地页不下载 shell 代码。现有页面：`/`（落地页，登录按钮；打开了邮箱密码登录时还有表单）、`/home`、`/me`（个人资料）、`/settings`。
- `src/app/`：路由、`brand.ts`、导航注册表 `nav.ts`（侧边栏的 `navGroups` 和用户菜单的 `userMenuItems`）、`settings-sections.ts`、`shell/`（由 shadcn `sidebar-07` 区块改造）。
- `src/features/<feature>/`：按功能组织（`auth`、`landing`、`home`、`me`、`settings`）；`src/api/` 是 hono client、`request()`、`ApiError` 与 SWR 配置；`src/platform/` 提供宿主相关能力（目前只有 `apiBaseUrl`）。
- `features/settings/` 是设置（`/settings`，从用户菜单进入）：`useSettings()`（SWR key `/api/settings`，所有显示或修改设置的地方都从这一个缓存取值）、`patchSettings`（乐观更新、失败回滚、用响应填缓存，不再请求）、`saveSettings`（失败时提示“未保存”）、`SettingRow`（覆盖了的设置带“Reset to default”）和 `SettingsPage`。页面不认识任何功能：各功能的分区登记在 `app/settings-sections.ts`（和 `nav.ts` 一样），由路由交给页面。模板没有登记任何分区，页面只有标题。
- `features/auth/`：`auth-client.ts`（better-auth 客户端加 `adminClient` 插件、`signInWithZhuolingSpace`）、`deployment.ts`（是否显示邮箱密码表单，必须与后端的 `auth/deployment.ts` 一致）、`password-form.tsx`、路由守卫、`roles.ts`、`use-sign-out.ts`。`return-to.ts` 只接受以单个 `/` 开头、无反斜杠和控制字符的相对路径作为 `returnTo`，登录时作为 better-auth 的 `callbackURL`；已登录时 `returnTo` 若是 `/api/…` 用整页跳转。

## 后端架构边界

后端 TypeScript 拆成四个项目，`tsconfig.json` 只做 references（`tsc -b` 一次检查全部）：

| 配置 | 范围 | 约束 |
|---|---|---|
| `tsconfig.core.json` | `src/app.ts`、`src/settings-registry.ts`、`src/{routes,modules,ports,jobs,tenancy,secrets,auth,db,config,http}`（不含测试） | 只有 `ES2023` + `WebWorker`，`types: []`：只能用 Web 标准 API；不输出 |
| `tsconfig.node.json` | `src/**`（排除 `src/runtime/cloudflare`、`src/infra/d1` 与测试） | Node 类型，输出到 `dist/` |
| `tsconfig.cloudflare.json` | `src/runtime/cloudflare`、`src/infra/d1`、`worker-configuration.d.ts`（及它们引用的文件） | 对照生成的 Worker 类型检查；不输出，Worker 由 Vite 打包 |
| `tsconfig.tools.json` | `auth.ts`、`auth.d1.ts`、`.config/*.ts`、`db/migrations/*.ts`、`db/seeds/*.ts`、`vitest.config.ts`、`src/**/*.test.ts` | 仅类型检查，不输出 |

- 分层：**核心层**（上表第一行）与平台无关，不得引用 `infra/`、`runtime/` 或任何平台 API（`process`、`Buffer`、`node:*`、Workers 绑定）；**`infra/`** 放驱动和各数据库的实现（`infra/postgres/`、`infra/d1/`、`infra/sqlite/`）；**`runtime/<platform>/`** 把它们组装起来注入 `createApp(deps)`。`ports/`、`jobs/`、`db/` 这几个核心层目录在模板里还不存在，名字是给项目留的。
- 两个运行时组装同一个 `createApp`：
  - `runtime/cloudflare/entry.ts`：Worker 入口。绑定只在请求里才有，所以应用在每个 isolate 的第一个请求时组装一次；变量来自 Worker 的 `env`（同一个 `parseEnv`），数据库是 D1 绑定 `DB`，设置存储是 `infra/sqlite/settings.ts`。静态资源由平台提供（`wrangler.jsonc` 的 `assets`，SPA 回退），只有 `/api/*` 先到 Worker。
  - `runtime/node/api.ts`：Node 进程。`parseEnv(process.env)`，Postgres 连接池（`infra/postgres/db.ts`），设置存储是 `infra/postgres/settings.ts`；设置了 `STATIC_ROOT` 时同源提供构建好的 SPA；收到 SIGTERM／SIGINT 时先关 HTTP 服务器再关连接池。
- 给 `AppDeps` 加成员时两个运行时和 `backend/test/app-deps.ts` 都要加；一种存储要在两个数据库上各有实现（Postgres 在 `infra/postgres/`，SQLite 在 `infra/sqlite/`），并通过同一套契约测试。
- 日志统一用 LogTape：模块内 `const log = getLogger(["app", "<模块>", "<组件>"])`，不用 `console.*`。记录捕获到的错误时传 `serializeError(e)`（`src/http/log-error.ts`），不要直接传错误对象。sink 由 `runtime/<platform>/logging.ts` 配置；测试用 `backend/test/logs.ts` 的 `captureLogs()` 断言日志。每个 `/api` 请求有一个 id（`X-Request-Id`），处理它期间写的每条记录都带 `requestId`。
- import 使用 NodeNext 风格的 `.js` 扩展名。
- 数据的所有者是租户加用户（`docs/tenancy/`）：`backend/src/tenancy/owner.ts` 的 `Owner = { tenantId, ownerId }`（`tenantId` 是 better-auth 的 `organization.id`，或用户个人空间的 `personal:<用户 id>`，见 `personalTenantId`；个人空间不是组织，没有行、slug 或成员关系），每个存储所属数据的模块在边界上都接收 `owner: Owner`，不接收裸的用户 id；行类型保留 `ownerId` 并带 `tenantId`。同一用户在另一个租户里是另一个所有者，彼此的数据互不可见。每个仓储语句都按租户和所有者过滤，每套仓储契约测试都有“同一用户 id、另一个租户”的用例。请求之外的工作从自己的行取所有者，从不读会话。带 `ownerId` 的日志记录同时带 `tenantId`。`tenancy/` 是核心层文件夹（`store.ts` 是成员关系的 Kysely 实现，Postgres 和 SQLite 共用，认证配置要用它，所以不在 `infra/`），不是模块。
- 需要原样交还给外部系统的密钥由核心层文件夹 `backend/src/secrets/` 加密（`docs/secrets/`）：它只做封存和解开（AES-256-GCM，密钥按 purpose 用 HKDF-SHA-256 从带版本的 better-auth secret 和部署的 salt 派生），没有表，不认识所有者和功能，密文留在各使用方自己的表里。拿到加密器的唯一入口是 `secrets.use({ purpose, reencrypt })`：使用方同时交出重写自己过期行的函数，`POST /api/admin/secrets/reencrypt` 依次运行所有使用方。purpose 和 salt（`secrets/deployment.ts` 的 `SECRET_SALT`，单独一个文件）一经使用就永远不能改，改了就解不开已存的密钥。只比较、不交还的凭据存哈希，不经过它。模板里还没有使用方，这个路由现在回答 `{ reencrypted: 0, consumers: [] }`。
- `modules/settings` 是能力模块，不认识任何功能，也不引用其他模块：功能用 `defineSettings(namespace, shape)` 声明一个命名空间（zod shape，每个成员都带 `.default(...)`，接受 `null` 的成员默认值必须是 `null`，因为 patch 里的 `null` 表示恢复默认），在 `backend/src/settings-registry.ts` 登记一行（顺序即 Settings 页的顺序，也是 `/api/settings` RPC 类型的来源），读取用 `settings.get(owner, definition)`。存储只放用户改过的成员：`settings` 表每个（scope，租户，subject，namespace）一行（同一用户在不同租户里的设置各自独立），只有 `user` 这一种 scope，`subject_id` 没有外键；默认值在代码里，读取逐个成员解析，存的值不再符合类型时取默认值，不认识的键忽略并保留。加删设置、改默认值都不需要迁移或路由。模板没有登记任何命名空间（`settings-registry.ts` 是空数组），`GET /api/settings` 回答 `{ settings: {} }`。两种存储的保证不同，见“数据库与迁移”里的 D1 一条。
- `modules/messages/storable.ts`：`storable(value)` 把字符串值和 key 里的 U+0000 与孤立代理项替换为 U+FFFD，用于把来自外部、不经 `validate` 的内容写进数据库之前。

## 前后端契约

- 前端通过 Hono RPC 调用后端：`import type { AppType } from "backend/app"`，配合 `hono/client` 的 `hc<AppType>()`。前端直接读取后端源码的类型，不依赖构建产物。
- 后端用 zod 定义请求 schema；第三方协议沿用其自身定义，不另造契约。
- 现有路由（都在 `/api` 下）：`/auth/*`（better-auth）、`GET /health`、`GET /me`、`GET`／`PATCH /settings`、`POST /admin/secrets/reencrypt`。

### 后端：错误格式

- `/api` 下所有非 2xx 的 JSON 响应都是 `ErrorBody`：`{ code, message, issues? }`。`code` 是稳定的大写下划线标识（客户端据此分支），`message` 是给人看的英文，`issues` 放结构化细节（如 zod issues）。类型从 `backend/app` 导出。
- 业务错误一律 `throw new AppError(status, code, message, issues?)`（`src/http/errors.ts`），由 `createApp` 上的 `onError` 统一转成响应；不要在路由里手写错误 JSON。
- 内置的 code：`INVALID_REQUEST`（400，校验失败）、`UNAUTHORIZED`（401）、`FORBIDDEN`（403，`requireAdmin`）、`NO_TENANT`（403，`requireAuth`，只在关闭个人空间时出现）、`NOT_FOUND`（404，未匹配的 `/api` 路由）、`HTTP_<status>`（Hono `HTTPException`）、`INTERNAL_ERROR`（500，未预期异常；真实错误只记日志，不返回给客户端）。
- 请求校验用 `validate(target, schema)`（`src/http/validate.ts`，包装 `@hono/zod-validator`），保留 RPC 的输入类型。
- `validate` 在 schema 通过后拒绝任何含 U+0000 或孤立代理项（如单独的 `\ud83d`）的字符串值或对象 key：400 `INVALID_REQUEST`，issue 的 path 指向第一个这样的字符串。Postgres `text`（以及 `jsonb` 里的字符串）存不下这两种字符；请求字段按契约是文本，所以拒绝而不是替换。文档里写这两种字符时用 `U+0000`、`\ud83d` 这样的写法，不要写入字面字符（字面零字节会让 git 把文件当作二进制）。
- 需要登录的路由用 `requireAuth(auth)` 中间件（`src/http/require-auth.ts`，`auth` 是 `{ api, memberships, personalSpaces }`），之后通过 `c.var.session` 取 `{ user, session }`，通过 `c.var.owner` 取请求的所有者：会话有活动组织时读一次用户的成员关系，用户仍是它的成员就用它，否则用用户的个人空间（个人空间关闭时改为：唯一的成员关系，否则 403 `NO_TENANT`）。路由只用 `c.var.owner` 访问所属数据。`requireAdmin` 只检查平台的 `admin` 角色，不解析所有者（管理员路由操作平台级数据）。

### 前端：API 调用标准（hono client + SWR）

- 所有调用都写成 `request(api.<path>.$<method>(...))`（`src/api/client.ts`）：基于 hono 的 `parseResponse`，返回带类型的成功响应体；非 2xx 抛出 `ApiError`（`status`、`code`、`message`、`issues`）；网络错误原样抛出。
- 读取用 SWR，每个功能一个薄 hook，key 就是 API 路径：`useSWR("/api/me", () => request(api.me.$get()))`（参考 `features/me/use-me.ts`）。其他地方用 `mutate("<路径>")` 刷新。
- 写操作直接 `await request(api.….$post(...))`，成功后 `mutate` 相关 key。不要在 hono client 之上再包通用请求层。
- 全局 SWR 配置在 `src/api/swr-config.ts`：4xx 不重试，网络错误和 5xx 重试。

## 测试

- Vitest：根目录 `vitest.config.ts` 用 projects 汇总两个 workspace。后端配置在 `backend/vitest.config.ts`（node 环境），前端测试配置在 `frontend/vite.config.ts`（Node 模式的那个配置）的 `test` 字段（jsdom，复用 Vite 的别名和插件）。
- 测试文件与源码放在一起：`*.test.ts` / `*.test.tsx`。后端路由测试用 `createApp(deps)` 注入假的依赖，再调用 `app.request()`，不连真实数据库：从 `backend/test/app-deps.ts` 的 `testAppDeps()`（每个 `AppDeps` 成员一行）展开，再每行覆盖一个成员。前端组件测试用 Testing Library，用 `vi.stubGlobal("fetch", …)` 模拟后端；各功能共用的辅助在 `frontend/src/test-utils.ts`，不放在某个功能目录里。
- 一种存储一套契约测试，每个实现都跑：`backend/test/settings-contract.ts` 在 CI 里跑内存实现（`backend/test/settings.ts`）和 SQLite 实现。
- **SQLite 测试（CI 里跑）**：`backend/test/sqlite.ts` 的 `d1SchemaDb()` 用 Node 自带的 `node:sqlite` 建一个内存库，按顺序执行 `backend/db/d1/` 的每个迁移文件，所以测试跑在真正的 D1 schema 上：`src/infra/sqlite/settings.test.ts`（设置的契约，含并发 patch 和软删除行的复活）和 `src/tenancy/store.sqlite.test.ts`。它不重现 D1 自己的限制（没有交互式事务、语句经 HTTP 执行），被测代码不能依赖事务。
- **Postgres 验收脚本（按需跑，CI 不跑）**：`node --env-file=.env --import tsx backend/test/settings-postgres.ts --allow-remote` 和 `backend/test/tenancy-postgres.ts`（同样的写法）。它们改用不经 pooler 的主机，在自己建的 UUID schema 里工作，结束时删掉这个 schema；主机不是本机时要加 `--allow-remote`。`tenancy-postgres.ts` 在空 schema 上跑完整条 Postgres 迁移时间线，检查每张表的租户列、个人租户检查约束和键；新表要加进它的 `tenantNotNull` 或 `platformWide` 列表，否则它失败。
- 只写有实际验证价值的测试，不写示例或占位测试。

## 部署与 CI

- **Cloudflare**：`npm run deploy` 先做 Cloudflare 构建，再在 `frontend/` 里运行 `wrangler deploy`（构建生成的 `frontend/.wrangler/deploy/config.json` 指向打包好的 Worker 配置）。Worker 的配置是 `backend/wrangler.jsonc`：非秘密变量写在 `vars`（模板里只有 `NODE_ENV=production`，部署前要加上 `BETTER_AUTH_URL`），秘密（`BETTER_AUTH_SECRET`、`ZHUOLING_SPACE_CLIENT_SECRET` 等）用 `wrangler secret put` 设置。部署不执行迁移：先 `npm run db:migrate:d1:remote`，第一次再 `npm run db:seed:d1:remote`。
- **Node**：根目录 `Dockerfile` 用 Node 构建（`npm run build:node`）做出单一镜像：同时提供 API 和前端静态文件（`STATIC_ROOT`），以 `node` 用户运行，带 `/api/health` 健康检查。运行时配置全部来自环境变量；镜像不执行迁移。
- `.github/workflows/ci.yml`：所有 PR 和 push 到 `master` 时，运行 lint、`npm run check`（Cloudflare 构建加 `wrangler deploy --dry-run`）、`npm run build:node`、test、OpenSpec 校验，并验证 Docker 镜像能构建。CI 不部署，不执行迁移。部署流水线不属于模板，由项目自己建立。

## 配置与环境变量

- 后端所有环境变量只在 `backend/src/config/env.ts` 里用 zod 解析：`parseEnv(source)` 返回类型化的 `Env`，使用处直接取值。不要为某个模块再自造一层 config 类型去重新打包环境变量。`parseEnv` 不读 `process.env`，由调用方传入（Node 传 `process.env`，Cloudflare 传 Worker 的 `env`）。
- 变量的来源按运行时分：
  - **Node**：根目录的 `.env`（示例 `.env.example`）。后端开发脚本、kysely-ctl 配置、better-auth CLI（`backend/auth.ts`）都读它；已经存在的环境变量（CI、shell）优先于文件。Node 模式的前端 `envDir` 也指向根目录，只有 `VITE_` 前缀的变量会进入前端代码。
  - **Cloudflare**：开发时是 `backend/.dev.vars`（示例 `backend/.dev.vars.example`），生产是 `wrangler.jsonc` 的 `vars` 加 `wrangler secret put`。
- `DATABASE_URL` 是可选的：只有 Node 运行时、kysely-ctl 和 `backend/auth.ts` 需要它，缺了就在启动时报错；Cloudflare 上数据库是 D1 绑定，不设这个变量。
- 新增变量时同步更新 `.env.example` 和 `backend/.dev.vars.example`（只放占位值，不放真实 secret）。
- `LOG_LEVEL`（`trace | debug | info | warning | error | fatal`，默认 `info`）控制所有 `app.*` 日志的最低级别。Node 上 `NODE_ENV=production` 时输出 JSON 行，其余环境输出带时间、级别和模块的可读行，记录的属性逐个缩进列在下面；Cloudflare 上总是每条记录一行 JSON，写到 console，由 Workers Logs 收集。
- `ADMIN_EMAIL`：这个邮箱的账号是管理员（打开邮箱密码登录时只限邮箱已验证的账号）。新账号在注册时就写入 `role = 'admin'`，已存在的账号在下次登录时提升（会话 cookie 缓存 5 分钟，角色最多晚这么久生效）。全新部署靠它得到第一个管理员；不设置则不提升任何人，去掉变量也不会收回已有的角色。之后的管理员由已有管理员用 better-auth 的 admin 接口设置。
- 密钥轮换用 `BETTER_AUTH_SECRETS=<version>:<secret>,...`（最新在前）；设置后 `BETTER_AUTH_SECRET` 只用于解密旧格式数据。轮换后调用 `POST /api/admin/secrets/reencrypt`（重新加密所有使用方的密钥）。
- `PORT`（默认 3000）和 `STATIC_ROOT` 只有 Node 运行时使用。

## 认证（better-auth）

- 配置唯一来源：`backend/src/auth/options.ts` 的 `createAuthOptions(db, dbType, env)`（`dbType` 是 `"postgres"` 或 `"sqlite"`），两个运行时与 CLI 共用，保证 `auth generate` 看到的插件集合与生产一致。
- 插件：`admin`、`organization`（组织是用户共享的租户，个人空间不是组织；禁用删除组织，不限成员数，不开团队和动态访问控制）、`apiKey`（`@better-auth/api-key`）、`bearer`、`genericOAuth`（对接 OIDC provider `auth.zhuoling.space`，providerId `zhuoling.space`；只在两个 `ZHUOLING_SPACE_*` 变量都设置时注册，它不加表）；开启 `session.cookieCache`（5 分钟）；邮箱密码登录由 `auth/deployment.ts` 的 `emailAndPassword` 决定，模板里是关的。前端用 `authClient.signIn.social({ provider: "zhuoling.space" })` 登录（1.7 已移除 `genericOAuthClient`）。
- `rateLimit` 使用内存存储，不建 `rateLimit` 表（在 Workers 上每个 isolate 各有一份）。
- SQLite（D1）上 better-auth 以 `transaction: false` 运行：D1 没有交互式事务，它的多语句写入不在事务里。
- 部署的选择写在代码里，不是环境变量：`backend/src/auth/deployment.ts`。模板里的选择是：`emailAndPassword` 为 `false`；`personalSpaces` 为 `true`（每个用户有个人空间，没有活动组织的请求在里面操作）；`allowUserToCreateOrganization` 为 `true`（创建者成为 `owner`）；接纳策略 `noAdmission`（`tenancy/admission.ts` 提供 `noAdmission` 和 `joinDefaultTenant`）；`disabledPaths` 为空。所有用户共用一个组织的部署改用 `joinDefaultTenant`，并用 `disabledPaths` 关闭会把其他成员的信息交给普通成员的 organization 端点和 `leave`（经 `auth.handler` 时返回 404），列表见 `deployment.ts` 的注释。项目改变其中一项时一起考虑另外几项。`session.create.before` 钩子无条件运行：先按 `ADMIN_EMAIL` 提升，再在用户没有任何成员关系时调用一次接纳策略；个人空间开启时会话从个人空间开始（没有活动组织），关闭时从最早的成员关系开始。`member` 在（组织，用户）上唯一（`member_organization_user`）。前端不加 organization 客户端插件，没有组织切换器。
- `backend/auth.ts`（Postgres）和 `backend/auth.d1.ts`（SQLite，用一个用完即弃的本地 SQLite 文件）只给 better-auth CLI 用，应用代码不得 import 它们。
- 不使用 `auth init`（Hono 下无法生成可用代码）和 `auth migrate`（会绕过迁移时间线）。

## 数据库与迁移

- **两套迁移，内容必须对应**：
  - Postgres：`backend/db/migrations/*.ts`，由 kysely-ctl 管理（配置 `backend/.config/kysely.config.ts`），只用 `kysely_migration` 表记录。better-auth 生成的 SQL 放在 `backend/db/sql/`（与迁移同名），由迁移原样执行。seed 在 `backend/db/seeds/`。
  - D1：`backend/db/d1/*.sql`，按文件名顺序由 `wrangler d1 migrations apply` 执行（`wrangler.jsonc` 的 `migrations_dir`）。认证基线由 `npm run auth:generate:d1 -w backend` 生成。seed 是 `backend/db/d1-seeds/default_organization.sql`。
  - 现有内容：认证基线（Postgres 的迁移里同时建唯一索引 `member_organization_user`，D1 上它是单独的 `0002_member_unique.sql`）和 `settings`。
- **加一个迁移要加两份**：Postgres 在 `backend/` 里 `npx kysely migrate:make <name>`；D1 在 `backend/db/d1/` 加下一个编号的 `.sql`（或在 `backend/` 里 `npx wrangler d1 migrations create DB <name>`）。两份建的是同一张表的两种写法：Postgres 用 `jsonb`、`timestamptz`；SQLite 用 JSON 文本和 ISO 8601 文本时间（D1 不能绑定 `Date`，时间由代码写入）。同一次改动里给这张表写两种存储实现，并让 SQLite 测试覆盖它（`d1SchemaDb()` 会自动执行新文件）。
- 每张所属数据表在所有者列之前有 `tenant_id text not null`（没有指向 `organization` 的外键，因为个人空间没有行），并带检查约束 `check (substr(tenant_id, 1, 9) <> 'personal:' or tenant_id = 'personal:' || <所有者列>)`；每个包含所有者列的主键、唯一约束、复合外键和索引都把 `tenant_id` 放在它前面；平台级的表和 better-auth 的表没有这一列。两套迁移里的新表都照此办理。
- **D1 的限制和较弱的保证**（有意为之，不要悄悄绕过）：
  - 没有交互式事务，也没有行锁。`infra/d1/dialect.ts` 在开始事务时抛错（原实现是空操作，会让代码以为自己有原子性）；在 D1 上跑的代码只能用单条语句。
  - 设置的 patch 在 SQLite 上是按命名空间乐观写入的（`infra/sqlite/settings.ts`）：读出行、在代码里合并、只在存的值仍是读到的那个时写回，否则重试；同一命名空间里两个并发 patch 改不同成员都会生效（与 Postgres 相同）；连输 8 次后 patch 报错，不覆盖别人的写入。一个 patch 涉及多个命名空间时逐个写入，**不是原子的**：中途失败时前面的命名空间已经改了（Postgres 上是一个事务）。
  - 我们自己的租户写入（接纳时加成员）在两种数据库上都是单条幂等语句（`on conflict … do nothing`），保证相同；建组织走 better-auth 的插件（见下一条）。
  - better-auth 在 D1 上不用事务（见上）。
  - 需要多条语句一起成功的新功能，在 D1 上要么设计成单条语句或幂等的步骤，要么写明它在 D1 上保证更弱；不要假装有事务。
- 默认组织（id 和 slug 都是 `default`）由 seed 创建，不是迁移；只有使用 `joinDefaultTenant` 的部署需要它，每个库在第一次迁移之后运行一次（命令见上表），再运行不改变任何东西。没有它时 `joinDefaultTenant` 不接纳任何人并记一条警告。
- 每个迁移只引用它之前的迁移；Postgres 迁移的 `down` 删掉它的 `up` 建的东西（D1 的迁移没有 down）。新模块的表放进它自己的新迁移。
- 仅在开发库执行、尚未发布的迁移可以直接修订或删除；开发库重置后从空库执行当前迁移，不为兼容可重置的开发历史而再叠加迁移。已发布或在非一次性环境执行的迁移及其 `.sql` 冻结，后续 schema 变化必须新建迁移。从未部署过的项目可以修订或删除模板带来的迁移。
- 生产环境的迁移由人手动执行；CI、部署、应用进程和运行时镜像都不执行迁移。
- 开发库：Cloudflare 模式是 `backend/.wrangler/state` 下的本地 D1（删掉这个目录就是重置）；Node 模式是根目录 `.env` 的 `DATABASE_URL` 指向的 Postgres。开发库的重置由人决定和执行；Agent 不自行删除表、schema、数据或本地 D1 的状态。验收脚本可创建独立的 UUID schema，并在结束时删除它自己创建的 schema。需要重置才能继续时（例如修订了一个已在开发库执行过的迁移），说明原因并询问。

## 尚未做的部分

本节随工作更新：任务覆盖其中某一项时，在同一次改动里删除或改写它。

- **租户之上**：只做了分区（每行数据属于租户加用户）。没有做的：设置的租户和平台作用域及其解析顺序（`settings.tenant_id` 现在非空，平台作用域要放宽这一列并决定它的键）；前端的组织页面（创建、切换、成员管理和邀请；后端的 organization 端点都已开放）；邀请邮件（插件的 `sendInvitationEmail` 没有设置，邀请只建记录）；在个人空间和组织之间移动数据；把 OIDC claim 映射为成员关系；属于组织的 API key。已知事实：做组织切换器之前必须先修好登出不清 SWR 缓存（`frontend/src/features/auth/use-sign-out.ts`），否则切换后会短暂显示上一个租户的数据；better-auth 移除成员时只清掉执行移除的那个会话的 `activeOrganizationId`，所以 `requireAuth` 每个请求都核对成员关系，不能改成信任缓存的会话；改用 `joinDefaultTenant` 时，按 `auth/deployment.ts` 的注释在 `disabledPaths` 里关闭成员列表和 `leave`。
- **没有管理界面**：`POST /api/admin/secrets/reencrypt` 和 better-auth 的 admin 接口只能直接调用；前端没有 admin 页面和导航项。
- **设置和密钥加密没有使用方**：`settings-registry.ts` 和 `app/settings-sections.ts` 是空的，`secrets.use` 没有调用方。两者靠自己的测试保持正确，第一个使用方由项目加。
- **D1 的保证较弱**（见“数据库与迁移”）：设置的多命名空间 patch 不是原子的；better-auth 的多语句写入不在事务里；内存 `rateLimit` 在 Workers 上按 isolate 计。
- **真实的 Cloudflare 部署没有被模板的 CI 验证**：CI 做 Cloudflare 构建和 `wrangler deploy --dry-run`（打包 Worker、检查配置，不上传），不部署；SQLite 测试跑的是 D1 的 schema，不是 D1 本身（没有事务、语句经 HTTP 的行为不重现）。在真实的 Workers + D1 上登录、迁移和 seed 的流程要由项目自己走一遍。
