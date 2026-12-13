# 设计 — `tenancy` 模块

> 模块的持久设计；服务于[需求](requirements.zh-CN.md)。
> 英文原文：[design.md](design.md)。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `backend/src/tenancy/owner.ts` | `Owner = { tenantId, ownerId }`、`sameOwner`，以及个人空间：`PERSONAL_TENANT_PREFIX`、`personalTenantId`、`isPersonalTenant`。没有 import。 |
| `backend/src/tenancy/store.ts` | 端口 `Memberships`（`tenantsOf(userId)`）和 `TenancyStore`（它加上接纳要读写的部分），以及 `createTenancyStore(db, dbType)`：基于认证库 `organization`、`member`、`user` 表的 Kysely 实现，Postgres 和 SQLite（Cloudflare D1）共用。 |
| `backend/src/tenancy/admission.ts` | `TenantAdmission`、策略 `joinDefaultTenant` 和 `noAdmission`，以及会话钩子里租户的部分 `admitAndChooseTenant`。 |
| `backend/src/auth/deployment.ts` | 部署的选择：`personalSpaces`、`allowUserToCreateOrganization`、接纳策略和关闭的端点。 |
| `backend/src/auth/options.ts` | `organization` 插件和 `session.create.before` 钩子。 |
| `backend/src/http/require-auth.ts` | `chooseTenant` 和 `requireAuth` 的所有者解析。 |
| `backend/db/seeds/1792362343212_default_organization.ts`、`backend/db/d1-seeds/default_organization.sql` | 默认组织，分别给 Postgres 和 D1；只有使用 `joinDefaultTenant` 的部署才运行它们。 |

store 在核心层而不在 `infra/`：认证配置是与认证 CLI 共用的核心代码，用传入的 `db` 构造会话钩子，不能引用 `infra/`。它只用 Kysely，不用驱动。每个运行时把基于自己数据库的 store 作为 `AppDeps.memberships` 传给 `createApp`。

两种数据库共用一个实现。每次写入都是单条幂等语句，所以两边都不需要事务，在 Postgres 和没有交互式事务的 D1 上保证相同。唯一的差别是新行的时间：Postgres 上是 `now()`，SQLite 上是代码写入的 ISO 8601 文本，与认证库在那里存日期的方式一致。

## 2. 所有者与两种租户

在每个本来会传裸的 `ownerId: string` 的模块边界上，传的是 `Owner = { tenantId: string; ownerId: string }`。行类型保留 `ownerId`，旁边带着 `tenantId`。内嵌所有者的引用类型保持扁平：`{ tenantId, ownerId, key }`，用 `{ ...owner, key }` 构造。两个位置参数的字符串交换了也能编译，一个对象不会。

字段叫 `ownerId` 而不是 `userId`：它说的是用户对这一行的角色。带 `ownerId` 的日志记录同时带 `tenantId`。

`tenantId` 是以下之一：

- **个人空间**，`personal:<用户 id>`（`personalTenantId`）。它不需要创建就对每个用户存在：没有行、没有 slug、没有成员关系。只有它的用户能在里面操作，所以它不会被加入、退出、抢占或丢失。前缀让人不查表也能看出租户的种类。
- **组织**，`organization.id`。better-auth 生成的 id 只含字母和数字，默认组织的 id 是 `default`，所以组织 id 里没有 `:`；替换了 better-auth id 生成方式的部署要保持这一点。

个人空间刻意不做成隐藏的组织：做成组织就又会有用来认出它的 slug（别的用户能抢先占用）、用户能退出或被移出的成员关系，以及会把它列出来的插件接口。

## 3. 键

每张所属数据表在所有者列之前有 `tenant_id text not null`，并带有

```sql
check (substr(tenant_id, 1, 9) <> 'personal:' or tenant_id = 'personal:' || <所有者列>)
```

所以个人租户 id 只能出现在它自己用户的行上。`substr` 和 `||` 在 Postgres 和 SQLite 上行为相同（SQLite 的 `LIKE` 不区分大小写）。`tenant_id` 没有指向 `organization` 的外键：个人空间没有可引用的行。每个包含所有者列的主键、唯一约束、复合外键和索引都把 `tenant_id` 放在它前面。模板唯一的所属数据表是 `settings`，主键为 `primary key (scope, tenant_id, subject_id, namespace)`，检查约束作用在 `subject_id` 上。项目加的表遵循同一条规则，例如父表上的 `unique (tenant_id, owner_id, id)` 和子表上的 `(tenant_id, owner_id, parent_id) → parent (tenant_id, owner_id, id)`。两套迁移（Postgres 和 D1）带有同样的列、键和检查约束。

- 主键只是全局 id 的表保留主键；加上这一列、检查约束，以及在引用所属数据行时带租户的复合外键。
- 索引以 `tenant_id` 开头。两列都是等值条件时，顺序对按所有者的读取没有代价，而以它开头的索引也能服务“一个租户的全部数据”。
- 表的所有者列可空时，它的 `tenant_id` 随之可空。
- 没有租户列：平台级的表和认证库的表。

数据库不再检查的是：组织租户 id 指向一个存在的组织。租户 id 只由 `requireAuth` 产生，来自它刚读到的成员关系（§5），而组织永不删除。

`backend/test/tenancy-postgres.ts`（按需运行）在自己的 schema 里跑完整条 Postgres 迁移时间线，按这条规则检查每张表：哪些表有这一列、可空性、检查约束、没有只挂在 `tenant_id` 上的外键，以及每个包含所有者列的唯一键和复合外键都把 `tenant_id` 放在它前面。遇到它不认识的表会失败，所以新表要加进它的列表。D1 的迁移没有这样的检查，靠评审保持一致；`infra/sqlite/settings.test.ts` 在 D1 schema 上验证这个检查约束。

## 4. 隔离

每条仓储语句都按租户和所有者过滤。不用行级安全：Postgres 的连接池（事务模式）不能保持会话变量，D1 没有行级安全，而模块边界已经迫使每次调用传入 `Owner`。每个仓储契约测试都有一个**同一用户 id、另一个租户**的用例，在 CI 里跑内存实现和 SQLite 实现，在 Postgres 上由模块的按需脚本跑；只按用户过滤的语句过不了它。内存替身实现同样的规则，路由测试也因此覆盖到它。

有意跨所有者读取的工作（项目加的清扫）仍是全局的；返回的行带着租户。

## 5. 解析请求的所有者

`requireAuth(auth)` 接收 `{ api, memberships, personalSpaces }`（`createApp` 传入 `deployment.personalSpaces`）。`getSession` 之后，`chooseTenant` 依次选择：

1. 会话的 `activeOrganizationId`，前提是用户仍是它的成员；
2. 否则用户的个人空间；
3. 个人空间关闭时改为：用户唯一的成员关系，否则没有（403 `NO_TENANT`）。

只有会话带着活动组织、或个人空间关闭时，才读取成员关系（`tenantsOf`，按成员关系创建顺序）；个人空间里的请求一次都不读。尽管会话 cookie 缓存五分钟，这类请求每次都读，因为认证库只在执行移除操作的那个会话上清掉 `activeOrganizationId`。不在用户成员关系里的 `activeOrganizationId`，不论它写的是什么，都会被忽略。`requireAuth` 设置 `c.var.owner`；`c.var.session` 不变。

`requireAdmin` 不解析所有者：管理员路由操作平台级数据。它后面的路由需要所有者时，从所属数据行或路径里取。

## 6. 组织与接纳

`organization` 插件的 `allowUserToCreateOrganization` 取自 `deployment.ts`（随模板发布时开启：创建者成为 `owner`，新组织成为会话的活动组织），并使用 `disableOrganizationDeletion: true`，成员上限为 `Number.MAX_SAFE_INTEGER`（插件读的是 `membershipLimit || 100`，0 或 `Infinity` 都等于 100）。认证基线加上 `member_organization_user`，在（组织，用户）上唯一，分别在 Postgres 的基线迁移和 `db/d1/0002_member_unique.sql` 里：插件在代码里检查成员是否已存在，唯一索引保证并发时也成立。前端不加客户端插件，目前也没有组织页面。项目设置插件的 `sendInvitationEmail` 之前，创建邀请不会发邮件。

一个无条件运行的 `session.create.before` 钩子：

1. 提升 `ADMIN_EMAIL` 账号（只在设置了该变量时）；
2. 用户没有任何成员关系时，调用一次部署的策略；有结果就以 `on conflict ("organizationId", "userId") do nothing` 插入 `member` 行；
3. 个人空间开启时返回 `activeOrganizationId` 为 null 的会话（会话从个人空间开始；客户端用插件的 set-active 切换，用 `organizationId: null` 切回）；关闭时设为最早的成员关系（或 null）。

| 策略 | 结果 |
|---|---|
| `noAdmission`（随模板发布） | 总是 null：用户在个人空间里操作，直到别人把他加进组织或他自己创建一个。 |
| `joinDefaultTenant(store)` | slug 为 `default` 的组织，角色 `member`；不存在时为 null 并记一条警告。 |

策略只加入已存在的组织，从不创建组织。接纳在创建会话时运行，而不是创建用户时，所以部署选定策略之前就存在的账号在下次登录时被接纳。

### 部署关闭的端点

`auth/deployment.ts` 列出由处理器以 404 回答的 better-auth 路径（`disabledPaths`）。随模板发布时这个列表为空：组织是人们自己创建或受邀加入的团队，成员和邀请列表只显示一起工作的人，`leave` 让用户回到个人空间。所有用户都加入同一个共享组织的部署（`joinDefaultTenant`）要把 `list-members`、`get-full-organization`、`get-active-member-role`、`get-active-member`、`list-invitations`（否则就成了任何成员都能读的全体用户姓名和邮箱名录）以及 `leave` 列进去。

## 7. 默认组织

seed（每种数据库一个，见 §1）以 `on conflict (id) do nothing` 插入 `id = 'default'`、`slug = 'default'`、名称 `Default`，再次运行会保留被改名的行。它是 seed 而不是迁移，因为部署可能给它改名，模板也不能把一个组织强加给每个数据库。只有使用 `joinDefaultTenant` 的部署需要它；没有它时这个策略不接纳任何人，并记录一条指明缺少默认组织的警告。单独运行它的方法见 [runbook](../backend/runbook.zh-CN.md)。

## 8. 随模板发布的选择

随模板发布的 `auth/deployment.ts` 设置 `personalSpaces: true`、`allowUserToCreateOrganization: true`、`noAdmission`，`disabledPaths` 为空：一个用户也能创建并共享组织的消费者应用。所有用户都属于同一个组织的部署设置 `joinDefaultTenant`、运行 seed，并关闭 §6 列出的端点；不想要个人数据的部署设置 `personalSpaces: false`，这样请求就必须有一个组织。从模板开始的项目改这个文件。
