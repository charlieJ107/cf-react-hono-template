# 目标 — cf-react-hono-template

> 中文镜像：[英文原文](goal.md)。

> 长期文档层。北极星（`coding.md` §3.5）。有意保持简短。

一个供新项目在其上构建的全栈起点：一个 React SPA 和一个 Hono API，它的基础（登录、租户、设置、存储密钥的加密器、日志）**小、明确、可靠得乏味**，同一个后端核心不加改动地运行在 Cloudflare Workers 加 D1 和 Node 加 Postgres 上。基础要保持足够干净，使新产品主要是在它之上加新功能，并且项目加的每项功能以后都能靠删除移除（[removing-a-feature.md](removing-a-feature.zh-CN.md)）。
