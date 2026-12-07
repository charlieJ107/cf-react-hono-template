# 移除一项功能

> 中文镜像：[英文原文](removing-a-feature.md)。

模板不带任何可选的东西：里面的都是每个项目要保留的基础（登录、租户、密钥加密、设置、HTTP 层、app shell 和它的页面）。本文档是给**项目自己加的功能**定的约定，使其中任何一项以后都能靠删除拿掉。它有两条规则和一张组合点的表。

## 两条规则

1. **方向。** 一项功能之下的东西不引用它。在 `backend/src/modules` 下由 `npm run lint` 检查：每个模块有一个允许列表，列出它所建立在其上的兄弟模块（`.oxlintrc.json`）；没有自己列表的模块落到通用的 `modules/**` 规则，任何模块都不引用 `app.ts`、`routes/` 和 `settings-registry.ts`。组合点点名每项功能；那正是它们的职责。
2. **不写新逻辑。** 移除一项功能就是删掉它的文件，再删掉依赖这些文件的行。移除不写任何新逻辑：如果它需要改写一个表达式、设一个新默认值、挪一个 import 或改一个分支，说明代码结构不对：先改结构，让下一次移除只是删除，并保留这次修改。删除之后只允许调整剩下部分的格式：重新缩进、把清空的数组或调用并成一行、去掉尾逗号、给标题已不符合的测试改标题。代码按平常的写法写，不为了让移除少动几行而变形。

## 组合点

共用文件用只属于某项功能的行来点名它（一项功能在每个文件里可以有几行）。加功能时保持这样。

| 文件 | 一项功能的行 |
|---|---|
| `backend/src/app.ts` | 它的 import、`AppDeps` 成员、`.route(...)` 行、`export type` 行 |
| `backend/src/runtime/cloudflare/entry.ts` 和 `backend/src/runtime/node/api.ts` | 一段连续的构造代码，`createApp` 里每行一个成员 |
| `backend/src/settings-registry.ts` | 每行一个条目（它的设置命名空间） |
| `backend/test/app-deps.ts` | 每行一个成员 |
| `frontend/src/app/nav.ts` | 每行一个条目，图标的 import 也单独一行 |
| `frontend/src/app/router.tsx` | 每行一个路由 |
| `frontend/src/app/settings-sections.ts` | 每行一个条目（它在设置页的分区） |
| `.oxlintrc.json` | 带有它的模块允许列表的那个 override |

功能的存储遵循同样的想法：它的表在它自己的迁移里，两套迁移（`backend/db/migrations/` 和 `backend/db/d1/`）都是；它给下层的表加的列也放在单独的迁移里。

## 怎样移除一项功能

1. 删掉功能的文件（模块、路由、存储实现、测试、页面）。
2. 删掉它在上面各组合点里的行。编译器和 linter 不会报出所有东西：它们漏掉字符串路径（导航条目的 `to`）、被掏空的包装（没有子路由的布局路由）和点名这项功能的文档注释。
3. 运行 `npm run build`、`npm run build:node` 和 `npm run lint`，删掉它们仍然报出的每一行。一次删除常常暴露下一处（不再使用的 import、只给被删的那行提供值的变量），所以要来回几遍。
4. 从共用的测试里删掉这项功能的行，给标题里提到它但仍在测试保留部分的测试改标题，然后运行 `npm test`。
5. `git diff` 里只有删除，以及规则 2 允许的格式调整；没有新逻辑。
6. 决定留下的东西怎么处理。用 `npm uninstall -w <workspace> <package>` 去掉 npm 包。功能的迁移和表留在两条时间线里：在任何非一次性环境执行过的迁移是冻结的（[`AGENTS.md`](../AGENTS.md)）；从未部署过的项目可以删掉它们。

## 移除一个部署目标

只用一个目标的项目用同样的办法删掉另一个；路径列在 [`AGENTS.md`](../AGENTS.md) 开头。核心层不变：它不引用任何一个运行时。
