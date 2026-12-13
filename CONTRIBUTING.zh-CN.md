# 贡献指南

[English](CONTRIBUTING.md)

本项目是从一套可复用的全栈模板建立的自托管 AI 平台。贡献可以是 bug 报告、功能需求、文档或代码。报告问题不需要开发经验。

仓库约定见 [AGENTS.md](AGENTS.md)，已批准的需求和架构见[文档索引](docs/README.zh-CN.md)。[SDD 工作约定](docs/coding.zh-CN.md)规定契约、任务文档和归档方式；本指南规定 Git 与 GitHub 协作方式。

## 报告问题或提出改进

先搜索已有 Issue，再使用仓库的 Issue 表单（Issues → New issue）：

- **[Bug]**：发生了什么、如何复现、预期是什么。
- **[Feature Request]**：使用场景与期望结果。
- **[Task]**：文档改进或其他维护请求。

报告者不需要提出实现方案或编写验收标准。Issue 保存问题、补充说明、关联链接和最终解决结论；实现计划、开发进度、阻塞、CI 证据、评审和发布状态放在 PR 中。

提交消息以及 GitHub 标题、正文、评论、评审和模板使用英文。项目文档使用英文并提供简体中文镜像，修改时同步两侧。可复用的 GitHub 模板本身使用英文，不另设一份活动的中文模板。

报告、测试数据和截图中不得包含密钥、Cookie、令牌、私人会话和真实用户数据。疑似漏洞通过与维护者确认的私下渠道报告，不要假定仓库已启用私密漏洞报告功能。

## 分支与提交消息

默认分支是 `master`。从最新的 `origin/master` 开始工作，PR 以 `master` 为目标。把 PR 指向其他分支前先与维护者协调。

短期分支采用 `<type>/<issue-number>-<short-description>`，描述使用小写字母和连字符。必须使用真实 Issue 编号，例如 `fix/123-model-filter`。未关联 Issue 的文档分支可用 `docs/<short-description>`。保留现有分支和无关工作区修改，不改名其他任务的分支，也不用 `git stash` 清走它们的工作。

| 主要目的 | 分支前缀 | 提交前缀 | PR 标题前缀 |
|---|---|---|---|
| 新功能 | `feat/` | `[feat]` | `[Feat]` |
| 缺陷修复 | `fix/` | `[fix]` | `[Fix]` |
| 紧急生产修复 | `hotfix/` | `[hotfix]` | `[Hotfix]` |
| 文档 | `docs/` | `[docs]` | `[Docs]` |
| 重构 | `refactor/` | `[refactor]` | `[Refactor]` |
| 性能 | `perf/` | `[perf]` | `[Perf]` |
| 测试 | `test/` | `[test]` | `[Test]` |
| CI／自动化 | `ci/` | `[ci]` | `[CI]` |
| 构建工具／依赖 | `build/` | `[build]` | `[Build]` |
| 其他维护 | `chore/` | `[chore]` | `[Chore]` |

提交标题采用 `[type] Imperative summary`，即用英文祈使句概述，例如 `[docs] Approve settings documentation`。每次提交保持聚焦且便于评审；需要解释原因、兼容性影响或验证情况时添加正文。不要仅因修复同时包含测试或文档而拆散一个完整改动。Squash 提交仍使用小写提交前缀，PR 标题则使用首字母大写的前缀。

Issue 按问题分类，提交和 PR 按主要改动分类。同一 Issue 可以对应多个不同类型的 PR。模板提示标题格式，但不强制执行。Agent 仅在用户要求时提交或推送；允许提交不等于允许推送、合并或部署。

## 选择工作流程

**纯文档。** 说明性文字、指南、翻译和不含可执行逻辑的 Issue／PR 模板，可由维护者直接编辑和提交，无需专门建立 Issue 或 PR。检查准确性、链接和中英文一致性；需要讨论或评审时使用 PR。没有写权限的贡献者仍通过 PR 或维护者提交。

**代码或可执行配置。** 应用代码、依赖、迁移、workflow 和部署配置遵循完整流程，即使同时修改了文档：

1. 创建或复用描述问题的 Issue，避免重复。
2. 从正确且最新的集成基线创建分支，保留无关工作。
3. 推送有实际内容的初始改动，使用 [PR 模板](.github/pull_request_template.md)创建 Draft PR。在实现前记录范围、验收标准、实现计划和验证方式。需要时链接当前进行中的 OpenSpec 变更（`openspec/changes/<name>/`，见 [`docs/workflow.zh-CN.md`](docs/workflow.zh-CN.md)）；契约保存在变更中，PR 只概述。
4. 本地实现并验证；范围、决定或阻塞变化时更新 PR。
5. 推送完成后的改动，核对当前 head SHA 的 CI，提供适用的运行验证证据或说明限制。工作已可交给人类维护者评审时，才标记 Ready for review。
6. 合并前取得人类对当前 head SHA 的批准。代码和可执行配置通过 PR 进入集成分支，紧急修复也一样。

对 Agent 而言，流程说明必须完成哪些步骤，不构成发布 Issue、评论或 PR，推送提交，合并或部署的笼统授权。这些操作遵循用户的授权；等待外部操作授权时，仍可继续本地准备工作。

## 本地设置与验证

使用 [.node-version](.node-version) 指定的 Node 版本（Node 24 或更新）及 npm。通过 `npm ci` 按锁文件安装。Cloudflare 开发服务器（`npm run dev`）用从 [backend/.dev.vars.example](backend/.dev.vars.example) 创建的、被忽略的 `backend/.dev.vars`；Node 开发服务器（`npm run dev:node`）和 Postgres 的 CLI 用从 [.env.example](.env.example) 创建的、被忽略的根目录 `.env`。只填开发环境值。

数据库配置与迁移遵循[后端运维手册](docs/backend/runbook.zh-CN.md)。在 Cloudflare 上，开发数据库是 `wrangler` 保存在 `backend/.wrangler/` 下的本地 D1；在 Node 上是根目录 `.env` 里 `DATABASE_URL` 指向的那个库，每位贡献者使用自己的开发 Postgres。常规检查绝不指向生产环境。测试使用假依赖，或装有 D1 schema 的内存 SQLite 数据库，不连接真实数据库。

启动 `npm run dev`（端口 5173）或 `npm run dev:node`（端口 3000 和 5173）前，检查这些端口。复用合适的现有服务器前应与其所有者确认，不结束他人的进程，也不改端口绕过。Agent 完成任务后必须停止自己启动的服务器，并确认端口释放。

每项改动完成时，都运行仓库要求的检查：

```sh
npm run lint
npm run check
npm run build:node
npm test
npx openspec validate --all --strict --no-interactive
```

`npm run check` 是 Cloudflare 检查：先做 Cloudflare 构建（`npm run build`），再执行 `wrangler deploy --dry-run`，打包 Worker 并检查其配置而不上传。`npm run build:node` 是 Node 构建。

如实报告全部 lint error 和 warning。行为变化需要有价值的回归测试，不为文档添加占位测试。文档改动检查链接、示例、批准状态和中英文一致性。

[CI](.github/workflows/ci.yml) 在每个 PR 以及推送到 `master` 时运行以上检查并构建 Docker 镜像。Docker 或打包相关改动，还要在本地用 `docker build -t cf-react-hono-template .` 验证。CI 不执行迁移，也不部署。在 PR 中记录测试过的提交、命令、结果和覆盖范围限制。

目前尚未建立部署或分支预览流水线。不要声称预览已存在，或合并会自动部署应用。记录与改动相符的本地／浏览器／API 验证，并说明尚需完成的生产检查。

## 契约、数据与文档

- 遵循 AGENTS.md 的核心层／运行时边界，以及 API 错误与 RPC 约定。
- 说明对已存数据、租户、认证、设置或公共 API 行为的改动。
- 不修改已经执行的迁移。新增迁移并说明兼容性及恢复影响。生产迁移由人手动运行。
- 新增配置时，用占位值更新 `.env.example` 和 `backend/.dev.vars.example`，绝不提交密钥。
- 保持长期文档反映现状，为有一定分量的任务保留 OpenSpec 变更（提案、增量规格、设计、任务、记录）。PR 链接这些文档，不另维护第二份契约。已完成的变更用 `/opsx:archive` 归档（`openspec/changes/archive/`），它会把增量合并进 `openspec/specs/`。规格已批准不等于功能已实现，不归档未完成工作。
- 保留历史日期和决定。文档批准及语言冲突遵循 `docs/coding.md`，不悄悄改写任一语言版本。

## 标签、评审与收尾

复用 `bug`、`enhancement`、`documentation` 等现有英文标签。Bug 和 Feature 表单预填前两个标签，通用请求由维护者分诊后分类。只有形成持续需要时才新增标签，使用时须确保标签确实存在。有实际协调需要时才设置 Assignee、Reviewer、Milestone 或 Projects。使用 GitHub 原生的 Draft／Ready、Review 和 Checks 状态，不创建重复状态标签，也不把 PR 进度复制到 Issue。

代码或可执行配置合并前，当前 head SHA 的检查必须通过、评审意见必须处理完，并由人类维护者批准该 SHA。新增提交或解决冲突后，重新检查并取得批准。CI、Agent 评审、Ready 状态和文档批准都不能替代这次评审。单人维护且 GitHub 不允许作者批准自己 PR 时，人类可在 PR 评论中记录 `I have reviewed and approve merging <full SHA>.`，Agent 不替维护者写这条批准。默认使用 squash merge。

Issue 仍有未完成范围时用 `Refs #number`；只有 PR 完整解决它、且适合合并时关闭，才用 `Closes #number`。合入 `master` 以外分支的 PR 应在合并后核实 Issue 状态，不假定非默认分支会触发自动关闭。

合并后，添加英文解决评论，链接 PR 并概述结果，再把每个完全解决的 Issue 以 completed 原因关闭。如果已经自动关闭，只补尚缺的解决评论。部分修复保持打开。如果部署或下游验收属于 Issue 范围，就等这些工作完成后再关闭；否则关闭只表示代码库中的问题已修复，合并、部署和生产验收是分别记录在 PR 中的不同结果。

模板进入默认分支后，才成为仓库默认模板。它们是协作指引，不是分支保护或 CI 强制校验。本指南不表示已经配置远端 ruleset、部署自动化或新增标签。
