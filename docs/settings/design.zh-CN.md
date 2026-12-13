# 设计 — `settings` 模块

> 中文镜像：[英文原文](design.md)。

> 长期模块架构；继承[根设计](../design.zh-CN.md) §4、§11 和 §12。
> 约束性契约：`settings/store`、`settings/http-api`、`settings/console`。

## 1. 形态

```text
项目加的功能                       声明命名空间：defineSettings("notifications", { email, digestDay })
   │                                 读取一个值：settings.get(owner, notificationSettings)
   ▼
backend/src/settings-registry.ts   所有命名空间，按页面顺序；/api/settings 的 RPC 类型由它而来
   ▼
modules/settings/index.ts          defineSettings、createSettings → get / view / patch，以及仓储端口
   ▲
infra/postgres/settings.ts         Postgres 实现（Node 运行时）
infra/sqlite/settings.ts           SQLite 实现（Cloudflare D1 运行时）
```

- `defineSettings(namespace, shape)` 接收一个 zod shape，其中每个成员都带 `.default(...)`。它检查命名空间（`/^[a-z][a-z0-9-]{0,31}$/`）和成员键（`/^[a-zA-Z][a-zA-Z0-9]{0,63}$/`），并拒绝接受 `null` 而默认值不是 `null` 的成员（patch 里的 `null` 表示重置，见 §4）。是否可空和默认值靠试探 schema 得出（`safeParse(null)`、`parse(undefined)`），不读 zod 的内部结构。
- `createSettings({ repository, definitions })` 拒绝两个定义共用一个命名空间，返回 `get`（一个命名空间的值）、`view`（每个命名空间及其 `overridden` 成员）和 `patch`。
- 模块不引用其他模块。`createApp` 以 `AppDeps.settings` 接收它；Node 运行时把它建在 Postgres 上，Cloudflare 运行时建在 D1 上，测试建在 `backend/test/settings.ts` 的内存仓储上。
- 随模板发布时注册表是空的（`settingsDefinitions = []`）：`GET /api/settings` 回答 `{ settings: {} }`，设置页不显示任何分区。

三种仓储通过同一套契约测试（`backend/test/settings-contract.ts`）：内存实现和 SQLite 实现在 CI 里跑（`src/infra/sqlite/settings.test.ts`，在装有 D1 schema 的内存 SQLite 数据库上），Postgres 实现手动跑：`node --env-file=.env --import tsx backend/test/settings-postgres.ts --allow-remote`，它在自己建的 schema 里工作，结束时删掉。

## 2. 存储

```sql
-- Postgres
settings (scope, tenant_id, subject_id, namespace, value jsonb, created_at, updated_at, deleted_at,
          primary key (scope, tenant_id, subject_id, namespace))
-- SQLite（D1）：同样的列；value 是 JSON 文本，三个时间是 ISO 8601 文本
```

每个作用域、租户、subject 和命名空间一行，只放 subject 改过的成员；所有成员都重置之后是 `{}`。`scope` 是 `user`（CHECK 约束）。`tenant_id` 是用户所处的租户，即一个组织或用户的个人空间（没有外键；检查约束保证个人租户只属于它自己的 subject，见 [tenancy](../tenancy/design.zh-CN.md) §3），所以同一个用户在每个租户里各有一份覆盖值；`get`、`view` 和 `patch` 接收 `Owner`。`subject_id` 是用户 id，没有外键，因为平台行没有 subject。`tenant_id` 非空；以后的平台作用域没有租户，那次改动会放宽这一列并决定它的键（这不是否决平台作用域的决定）。

在 Postgres 上时间列有数据库默认值；在 SQLite 上由存储写入，因为 D1 不能绑定 `Date`。

## 3. 读取

每个成员单独解析：存的值能按成员的类型（不带默认值）解析时，它就是值，成员列入 `overridden`；否则取默认值。一个坏成员不会让读取失败，也不会遮住其他成员。没有任何定义认识的键和命名空间不读取，也不删除。读取不写任何东西。

## 4. 修改

patch 点名任意命名空间的成员；给值是设置，`null` 是重置。模块先按注册表校验整个 patch（每一层都是 strict，每个成员用自己的类型并允许 null），不通过时以 400 `INVALID_REQUEST` 拒绝，issues 带着路径，此时什么都还没存。然后它按命名空间把要设置的成员和要重置的成员交给仓储。仓储给出的保证因数据库而异。

### Postgres

每个命名空间一条语句：

```sql
insert into settings (scope, tenant_id, subject_id, namespace, value) values ('user', $1, $2, $3, $set)
on conflict (scope, tenant_id, subject_id, namespace) do update
  set value = (case when settings.deleted_at is null then settings.value else '{}' end || excluded.value) - $reset::text[],
      updated_at = current_timestamp, deleted_at = null
```

行锁给同一行的两个 patch 排了序，每个都合并进另一个已提交的结果，所以改不同成员的并发 patch 都会生效，应用里不需要先读后写。被软删除的行以空值复活。多个命名空间在一个事务里执行，结果也在事务里读回：patch 要么全部生效，要么全不生效。

### SQLite（Cloudflare D1）

D1 既没有交互式事务也没有行锁，所以合并在代码里做，写入带条件：

1. 读出这个命名空间的行；
2. 把 `set` 合并进它的值（不存在或被软删除的行当作 `{}`），再去掉 `reset`；
3. 只在这一行仍是读到的样子时写回（`update … where value = <读到的值> and deleted_at is <读到的 deleted_at>`）；原来没有行时用 `on conflict … do nothing` 插入；
4. 什么都没写进去，说明别的写入者抢先了：回到第 1 步。

连输八次之后 patch 以错误失败；它从不覆盖别的写入者存下的东西。两边的保证对比：

| | Postgres | SQLite（D1） |
|---|---|---|
| 同一命名空间里改不同成员的并发 patch | 都生效 | 都生效 |
| 一个不断被并发修改的命名空间 | 在行锁上等待 | 八次尝试后失败，不覆盖任何东西 |
| 涉及多个命名空间的 patch | 一个事务：全部或全不 | 逐个写入：中途失败时前面的命名空间已经改了 |
| `patch` 的返回值 | 在事务里读出 | 在写入之后读出；可能已经包含后来的写入者的修改 |
| 被软删除的行 | 以空值复活 | 以空值复活 |

跨命名空间较弱的保证是被接受的：校验发生在第一次写入之前，所以只有存储故障或重试上限才会让 patch 停在半路，而每个命名空间自身仍然一致。Web 客户端一次只改一个成员（§6）。

## 5. 路由

`GET /api/settings` 为每个已登记的命名空间返回 `{ settings: { <namespace>: { values, overridden } } }`。`PATCH /api/settings` 接收与模块相同的 patch，拒绝没有点名任何成员的请求体（`{}`、`{ notifications: {} }`），返回与 `GET` 相同的结构。请求体的 schema 由 `patchSchema` 从注册表生成，并转换成映射出的 patch 类型，否则生成的 zod shape 会被推断成普通的 record，Web 客户端里就丢了每个命名空间的类型。

## 6. 前端

- `features/settings/`：`useSettings()`（SWR key `/api/settings`）、`patchSettings(patch)` 和 `saveSettings(patch)`、`SettingRow`（标签、说明、控件，被覆盖时带 “Reset to default”）和 `SettingsPage`。
- `patchSettings` 经全局的 SWR `mutate` 写入并带乐观数据（设置的成员取新值并算作被覆盖；重置的成员不再算被覆盖，并保持显示的值，直到响应带回客户端并不知道的默认值），失败时回滚，并直接把响应当作缓存，不再读一次。`saveSettings` 加上提示 “The setting was not saved.”
- 页面不点名任何功能。`app/settings-sections.ts` 列出分区（和 `app/nav.ts` 一样），由路由交给页面。页面在 `/settings`，从用户菜单进入。
- 一项设置的每个显示处都从这一个缓存里取值。

## 7. 加一项设置

- 已有命名空间的一个成员：在该功能的定义里加一行，在它的分区里加一个控件。不需要迁移，也不需要路由。
- 一个新命名空间：功能的定义文件、`settings-registry.ts` 里一行、它的分区组件，以及 `app/settings-sections.ts` 里一行。
- 接受 `null` 的成员默认值必须是 `null`。
