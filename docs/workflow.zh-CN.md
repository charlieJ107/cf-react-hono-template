# workflow.md — coding.md 在本仓库中如何运行在 OpenSpec 之上

> 中文镜像：[英文原文](workflow.md)。

[`coding.md`](coding.zh-CN.md) 是工作约定，从不按项目修改。本页记录它的两类文档在本仓库中如何落地：**长期文档层**仍放在 `docs/` 下，**时间线层**（开发阶段）由 [OpenSpec](https://github.com/Fission-AI/OpenSpec) 在 `openspec/` 下运行。两者措辞不一致时，`coding.md` 说明意图，本页说明机制。

## 1. 什么放在哪里

| coding.md | 本仓库 | 生命周期 |
|---|---|---|
| 长期文档层：`philosophy`、`requirements`、`design`、`blueprint`、`goal`、模块长期文档、`decisions.md`、`changelog.md`、`runbook.md` | `docs/` 与 `docs/<module>/`，不变 | 就地编辑；zh-CN 镜像保持同步 |
| **当前行为契约**（开发阶段归档后，coding.md 没有为它预留位置） | `openspec/specs/<module>/<capability>/spec.md`，由归档合并逐步累积 | 只能通过某个变更的增量规格（delta specs）编辑 |
| 进行中阶段的 `spec.md` / `plan.md` / `notes.md` | `openspec/changes/<kind>-<topic>/`，包含 `proposal.md`、`specs/`（增量）、`design.md`、`tasks.md`、`notes.md` | 由 `/opsx:propose` 创建，由 `/opsx:apply` 推进，由 `/opsx:archive` 收尾 |
| `timeline/<timestamp>.<kind>.<topic>/` | `openspec/changes/archive/<YYYY-MM-DD>-<kind>-<topic>/` | 冻结；供人阅读；Agent 默认不加载 |

`<module>` 是 [`design.md`](design.zh-CN.md) §11 模块表中的一行。`<kind>` 为 `feature | bugfix | refactor | migration | experiment | hotfix`。

## 2. 产物映射

| 原文件 | OpenSpec 产物 | 放什么 |
|---|---|---|
| `spec.md` 的目标、DoD、范围 | `proposal.md` | 为什么、改什么、涉及哪些能力、影响、完成标准、不包括什么、推进哪个 `goal`、任务级别 |
| `spec.md` 的契约 | `specs/<module>/<capability>/spec.md` | 每个可观察行为一个 `### Requirement:`（正文不超过 500 个字符），每个都带 `#### Scenario:` WHEN/THEN 块。机器可读的契约（TypeScript 签名、zod 结构、错误表）放在 `#### Scenario: Shape` 下的围栏代码块中。需求之外的章节在归档时会被丢弃，因此不要在那里放任何有约束力的内容。 |
| `plan.md` 的决定与注意事项 | `design.md` | 值得避免重复推导的构造层选择、风险、注意事项、迁移计划 |
| `plan.md` 的步骤 | `tasks.md` | 按依赖排序的复选框，每项附带验证方式；最后一组是收尾检查 |
| `notes.md` | `notes.md`（由项目 schema `zhuoling.space.en` 增加） | 结果头部加带日期的条目；升级决策与协调更新及其原因 |

精度标准不变：增量规格钉住契约（coding.md §4.1），把构造留给实现者。`docs/` 下的 `design.md` 仍是形态，`openspec/specs/` 是契约。

## 3. 任务级别 → 命令

| 级别（coding.md §6） | 本仓库 |
|---|---|
| Quick-fix | 不建变更文件夹。直接修复，在 changelog 记一行。 |
| Feature | `/opsx:propose` → 评审 → `/opsx:apply` → `/opsx:archive`。仅在满足 OpenSpec 自身标准（横切、新增依赖、风险）时才写 `design.md`。 |
| Module | 同 Feature，另外在提案之前或同时编写或更新 `docs/<module>/requirements.md` 与 `design.md`。 |
| Greenfield | 先与用户建立长期文档层；然后逐模块推进。 |
| 无行为变化的纯重构／工具／文档 | 在其 `.openspec.yaml` 中设置 `skip_specs: true` 的变更，或 Quick-fix。 |

coding.md §7 的工作循环对应为：理解意图 → `/opsx:explore`；起草契约 → `/opsx:propose`（仅做规划；用户在任何代码之前评审）；构建与验证 → `/opsx:apply`；协调更新 → `/opsx:update`（契约层的发现通过它处理，并按 §1.1 升级；内部发现则不需要）；归档 → `/opsx:archive`。

## 4. 归档职责

`/opsx:archive` 会校验变更，把增量合并进 `openspec/specs/`，并把文件夹移到 `openspec/changes/archive/`。运行之前（这些也是 `openspec/config.yaml` 中的归档指引）：

- 提案的完成标准已满足；规格已批准不等于功能已实现；
- `notes.md` 有结果头部（`completed | abandoned | superseded`）和概述；
- 已更新模块 changelog；外部接口或行为变化时逐级汇总到父级（coding.md §3.9）；
- 跨阶段决定已记入模块的 `decisions.md`（coding.md §3.8）；
- 本阶段修改过的长期文档，其 zh-CN 镜像已同步。

## 5. 检查

`npx openspec validate --all --strict --no-interactive` 必须与 `npm run lint`、`npm run check`、`npm run build:node`、`npm test` 一起通过；CI 会运行这五项。`openspec status --change <name>` 显示已有哪些产物。已归档的变更会检查任务是否全部勾选。

## 6. 设置与升级

- CLI 是固定版本的根目录 devDependency（`@fission-ai/openspec`）。升级它之后，运行 `npx openspec update`，并提交重新生成的 `.claude/commands/opsx/` 与 `.claude/skills/openspec-*/`。这些文件是生成的，不要手改。
- 项目配置是 `openspec/config.yaml`（上下文指针、各产物规则、apply 与 archive 指引）和项目 schema `openspec/schemas/zhuoling.space.en/`（派生自 `spec-driven`，另加 `notes` 产物）。用 `npx openspec schema validate zhuoling.space.en` 校验该 schema。
- 模板带有两个项目 schema：`openspec/schemas/zhuoling.space.en/`（英文，由 `openspec/config.yaml` 选用）和 `openspec/schemas/zhuoling.space.zh/`（中文）。要用中文书写变更，用 `openspec/config.zh.yaml` 的内容替换 `openspec/config.yaml`。项目在开始时选定其中一个。
- 遥测按机器用 `npx openspec config set telemetry.enabled false` 关闭；CI 设置 `OPENSPEC_TELEMETRY=0`。

## 7. 语言

OpenSpec 产物（`openspec/**`）只用一种语言书写，没有镜像。默认是英文；中文是项目按 §6 选用的另一种，OpenSpec 的解析关键词和代码标识保留英文。`docs/` 下的长期文档按 coding.md §10 保留各自的 `*.zh-CN.md` 镜像。
