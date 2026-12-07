# cf-react-hono-template — 文档

> 中文镜像：[英文原文](README.md)。

本仓库是一个供项目起步的全栈模板：npm workspaces 的 monorepo，包含 React SPA（`frontend/`）和 Hono API（`backend/`），用 Better Auth 登录，后端有一个与平台无关的核心，由两个运行时分别组装。它部署到 Cloudflare Workers 加 D1（首选），也部署到 Node + Docker + Postgres。模板带的是每个应用都需要的基础（登录、租户、设置、存储密钥的加密器、日志），不带任何产品功能。

## 这些文档如何组织

本目录遵循 [`coding.md`](coding.zh-CN.md) 中的 spec-driven development 工作约定（通用约定，不按项目修改）。请先读它。长期文档层在 `docs/` 下；时间线层（每个任务一个 change，含 proposal、增量 spec、design、tasks 和 notes）由 OpenSpec 管理，在仓库的 `openspec/` 下。[`workflow.md`](workflow.zh-CN.md) 记录两者如何配合。

面向 agent 的项目约定（命令、架构边界、迁移规则、开发服务器的使用规矩）在仓库的 [`AGENTS.md`](../AGENTS.md)。仓库的首页，包括两个部署目标的快速开始，是根目录的 [`README.md`](../README.md)。

Git 与 GitHub 协作遵循 [CONTRIBUTING.md](../CONTRIBUTING.zh-CN.md)：提交与分支命名、Issue 表单、Draft PR、验证、人工评审和完成。

## 目录

```text
docs/
  coding.md            # SDD 工作约定（原样保留）
  workflow.md          # coding.md 在本仓库如何对应到 OpenSpec
  README.md            # 本索引
  goal.md              # 北极星
  philosophy.md        # 项目原则（只有获得批准才修改）
  requirements.md      # 模板必须给项目提供什么
  design.md            # 架构：分层、运行时、数据库、模块表、已否决的方案
  decisions.md         # 跨模块决策，只追加（模板里为空）
  changelog.md         # 影响项目的变更（模板里为空）
  removing-a-feature.md  # 让功能保持可移除的两条规则，以及组合点
  backend/
    runbook.md         # D1 和 Postgres 上的迁移与 seed，Better Auth 表结构变更
  tenancy/             # tenancy（数据属于谁）：需求和设计
  secrets/             # secrets（要交还给外部系统的密钥的加密器）：设计
  settings/            # settings 模块：需求和设计

openspec/              # 时间线层，由 OpenSpec 管理（见 workflow.md）
  config.yaml          # 上下文指引、各产物的规则、apply／archive 指引（英文）
  config.zh.yaml       # 同一份配置的中文版；替换 config.yaml 即可用中文写变更
  schemas/zhuoling.space.en/  # 项目 schema：spec-driven 加 notes 产物（英文）
  schemas/zhuoling.space.zh/  # 同一 schema 的中文版
  specs/               # 每个模块／能力当前的行为契约（随归档增长）
  changes/             # 每个进行中的 change 一个目录，随项目的第一个 change 创建；archive/ 存放已完成的
```

`design.md` §11 模块表里的每一项都已实现。模块的长期文档在上面它自己的目录里；它的契约在 `openspec/specs/`（`tenancy`、`secrets`、`settings`，以及后端日志的 `observability`，后者只有 spec）。模块自己的 `decisions.md` 和 `changelog.md` 由项目在写第一条时创建（`coding.md` §3.8、§3.9）。

## 语言

项目文档默认用英文（`coding.md` §10）。每份英文项目文档旁边都有一份名为 `*.zh-CN.md` 的简体中文镜像，包括前端 README 和根目录的贡献指南。编辑时保持两个版本同步。以英文为准；出现分歧时按 `coding.md` §10 处理。

`AGENTS.md` 是中文的，根目录 `README.md` 是英文的，两者都没有镜像。`CLAUDE.md` 只引用 `AGENTS.md`。

GitHub 的 Issue／PR 模板是英文协作表单，不是项目文档的镜像，其语言遵循贡献指南。`openspec/` 下的 OpenSpec 产物（specs、changes）只用一种语言书写，默认英文，没有镜像（[`workflow.md`](workflow.zh-CN.md) §6、§7）。

| 文档 | English | 简体中文 |
|---|---|---|
| 文档索引 | [README.md](README.md) | [README.zh-CN.md](README.zh-CN.md) |
| 贡献指南 | [CONTRIBUTING.md](../CONTRIBUTING.md) | [CONTRIBUTING.zh-CN.md](../CONTRIBUTING.zh-CN.md) |
| SDD 工作约定 | [coding.md](coding.md) | [coding.zh-CN.md](coding.zh-CN.md) |
| 工作流（coding.md 与 OpenSpec） | [workflow.md](workflow.md) | [workflow.zh-CN.md](workflow.zh-CN.md) |
| 目标 | [goal.md](goal.md) | [goal.zh-CN.md](goal.zh-CN.md) |
| 理念 | [philosophy.md](philosophy.md) | [philosophy.zh-CN.md](philosophy.zh-CN.md) |
| 需求 | [requirements.md](requirements.md) | [requirements.zh-CN.md](requirements.zh-CN.md) |
| 设计 | [design.md](design.md) | [design.zh-CN.md](design.zh-CN.md) |
| 变更日志 | [changelog.md](changelog.md) | [changelog.zh-CN.md](changelog.zh-CN.md) |
| 决策（跨模块） | [decisions.md](decisions.md) | [decisions.zh-CN.md](decisions.zh-CN.md) |
| 移除一项功能 | [removing-a-feature.md](removing-a-feature.md) | [removing-a-feature.zh-CN.md](removing-a-feature.zh-CN.md) |
| 后端运维手册 | [backend/runbook.md](backend/runbook.md) | [backend/runbook.zh-CN.md](backend/runbook.zh-CN.md) |
| Tenancy 需求 | [tenancy/requirements.md](tenancy/requirements.md) | [tenancy/requirements.zh-CN.md](tenancy/requirements.zh-CN.md) |
| Tenancy 设计 | [tenancy/design.md](tenancy/design.md) | [tenancy/design.zh-CN.md](tenancy/design.zh-CN.md) |
| Secrets 设计 | [secrets/design.md](secrets/design.md) | [secrets/design.zh-CN.md](secrets/design.zh-CN.md) |
| Settings 需求 | [settings/requirements.md](settings/requirements.md) | [settings/requirements.zh-CN.md](settings/requirements.zh-CN.md) |
| Settings 设计 | [settings/design.md](settings/design.md) | [settings/design.zh-CN.md](settings/design.zh-CN.md) |
