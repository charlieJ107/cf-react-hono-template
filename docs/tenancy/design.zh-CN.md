# 设计 — `tenancy` 模块

> 模块的持久设计；服务于[需求](requirements.zh-CN.md)。
> 英文原文：[design.md](design.md)。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `backend/src/tenancy/owner.ts` | `Owner = { tenantId, ownerId }` 和 `sameOwner`。没有 import。 |
| `backend/src/tenancy/store.ts` | 端口 `Memberships`（`tenantsOf(userId)`）、`MemberListing`（`members()`）、`TenancyStore`（两者加上接纳要写的部分），以及 `createTenancyStore(db, dbType)`：基于认证库 `organization`、`member` 表的 Kysely 实现，Postgres 和 SQLite（Cloudflare D1）共用。 |
| `backend/src/tenancy/admission.ts` | `TenantAdmission`、三种策略 `joinDefaultTenant`、`personalTenant`、`noAdmission`，以及会话钩子的主体 `admitAndChooseTenant`。 |
| `backend/src/auth/deployment.ts` | 部署的选择：`allowUserToCreateOrganization`、接纳策略和关闭的端点。 |
| `backend/src/auth/options.ts` | `organization` 插件和 `session.create.before` 钩子。 |
| `backend/src/http/require-auth.ts` | `chooseTenant` 和 `requireAuth` 的所有者解析。 |
| `backend/db/seeds/1792362343212_default_organization.ts`、`backend/db/d1-seeds/default_organization.sql` | 默认组织，分别给 Postgres 和 D1。 |

store 在核心层而不在 `infra/`：认证配置是与认证 CLI 共用的核心代码，用传入的 `db` 构造会话钩子，不能引用 `infra/`。它只用 Kysely，不用驱动。每个运行时把基于自己数据库的 store 作为 `AppDeps.memberships` 传给 `createApp`。

两种数据库共用一个实现。每次写入都是单条幂等语句，所以两边都不需要事务，在 Postgres 和没有交互式事务的 D1 上保证相同。唯一的差别是新行的时间：Postgres 上是 `now()`，SQLite 上是代码写入的 ISO 8601 文本，与认证库在那里存日期的方式一致。

## 2. 所有者

在每个本来会传裸的 `ownerId: string` 的模块边界上，传的是 `Owner = { tenantId: string; ownerId: string }`。行类型保留 `ownerId`，旁边带着 `tenantId`。内嵌所有者的引用类型保持扁平：`{ tenantId, ownerId, key }`，用 `{ ...owner, key }` 构造。两个位置参数的字符串交换了也能编译，一个对象不会。

字段叫 `ownerId` 而不是 `userId`：它说的是用户对这一行的角色。带 `ownerId` 的日志记录同时带 `tenantId`。

## 3. 键

每张所属数据表在所有者列之前有 `tenant_id text not null references organization (id) on delete restrict`。每个包含所有者列的主键、唯一约束、复合外键和索引都把 `tenant_id` 放在它前面。模板唯一的所属数据表是 `settings`，主键为 `primary key (scope, tenant_id, subject_id, namespace)`。项目加的表遵循同一条规则，例如父表上的 `unique (tenant_id, owner_id, id)` 和子表上的 `(tenant_id, owner_id, parent_id) → parent (tenant_id, owner_id, id)`。两套迁移（Postgres 和 D1）带有同样的列和键。

- 主键只是全局 id 的表保留主键；加上这一列、外键，以及在引用所属数据行时带租户的复合外键。
- 索引以 `tenant_id` 开头。两列都是等值条件时，顺序对按所有者的读取没有代价，而以它开头的索引也能服务“一个租户的全部数据”。
- 表的所有者列可空时，它的 `tenant_id` 随之可空。
- 没有租户列：平台级的表和认证库的表。

`backend/test/tenancy-postgres.ts`（按需运行）在自己的 schema 里跑完整条 Postgres 迁移时间线，按这条规则检查每张表：哪些表有这一列、可空性和外键，以及每个包含所有者列的唯一键和复合外键都把 `tenant_id` 放在它前面。遇到它不认识的表会失败，所以新表要加进它的列表。D1 的迁移没有这样的检查，靠评审保持一致。

## 4. 隔离

每条仓储语句都按租户和所有者过滤。不用行级安全：Postgres 的连接池（事务模式）不能保持会话变量，D1 没有行级安全，而模块边界已经迫使每次调用传入 `Owner`。每个仓储契约测试都有一个**同一用户 id、另一个租户**的用例，在 CI 里跑内存实现和 SQLite 实现，在 Postgres 上由模块的按需脚本跑；只按用户过滤的语句过不了它。内存替身实现同样的规则，路由测试也因此覆盖到它。

有意跨所有者读取的工作（项目加的清扫）仍是全局的；返回的行带着租户。

## 5. 解析请求的所有者

`requireAuth(auth)` 接收 `{ api, memberships }`。`getSession` 之后读取用户的成员关系（`tenantsOf`，按成员关系创建顺序），`chooseTenant` 选择：会话的 `activeOrganizationId` 若在其中就用它，否则唯一的那个，否则没有（403 `NO_TENANT`）。它设置 `c.var.owner`；`c.var.session` 不变。尽管会话 cookie 缓存五分钟，成员关系每个请求都读，因为认证库只在执行移除操作的那个会话上清掉 `activeOrganizationId`。

`requireAdmin` 不解析所有者：管理员路由操作平台级数据。它后面的路由需要所有者时，从 `MemberListing.members()` 或路径里取。

## 6. 组织与接纳

`organization` 插件使用 `disableOrganizationDeletion: true`，成员上限为 `Number.MAX_SAFE_INTEGER`（插件读的是 `membershipLimit || 100`，0 或 `Infinity` 都等于 100）。认证基线加上 `member_organization_user`，在（组织，用户）上唯一，分别在 Postgres 的基线迁移和 `db/d1/0002_member_unique.sql` 里：插件在代码里检查成员是否已存在，唯一索引保证并发时也成立。前端不加客户端插件。

一个无条件运行的 `session.create.before` 钩子：

1. 提升 `ADMIN_EMAIL` 账号（只在设置了该变量时）；
2. 用户没有任何成员关系时，调用一次部署的策略；有结果就以 `on conflict ("organizationId", "userId") do nothing` 插入 `member` 行；
3. 返回 `activeOrganizationId` 设为最早成员关系（或 null）的会话。

| 策略 | 结果 |
|---|---|
| `joinDefaultTenant(store)` | slug 为 `default` 的组织，角色 `member`；不存在时为 null 并记一条警告。 |
| `personalTenant(store)` | 以用户命名的新组织（slug 为 `personal-<用户 id>`，id 不做改动），角色 `owner`。slug 已被占用时拒绝，绝不加入：接纳抛出错误，这次会话不会创建。 |
| `noAdmission` | 总是 null：只有被别人加入的用户才是成员。 |

接纳在创建会话时运行，而不是创建用户时，所以部署有租户之前就存在的账号在下次登录时被接纳。

### 部署关闭的端点

`auth/deployment.ts` 列出由处理器以 404 回答的 better-auth 路径（`disabledPaths`）。所有用户共用一个组织时，插件的成员和邀请列表（`list-members`、`get-full-organization`、`get-active-member-role`、`get-active-member`、`list-invitations`）就成了任何成员都能读的全体用户姓名和邮箱名录，而 `leave` 会让用户失去租户；这样的部署把它们列进去。`set-active`、`list`、`get-organization`（只有组织本身）以及受邀者读取自己的邀请仍然可用。组织是真实团队的部署可以让这个列表为空。

## 7. 默认组织

seed（每种数据库一个，见 §1）以 `on conflict (id) do nothing` 插入 `id = 'default'`、`slug = 'default'`、名称 `Default`，再次运行会保留被改名的行。它是 seed 而不是迁移，因为部署可能给它改名，模板也不能把一个租户强加给每个数据库。没有它时登录照常，每个 API 调用都返回 403 `NO_TENANT`，钩子记录一条指明缺少默认组织的警告。单独运行它的方法见 [runbook](../backend/runbook.zh-CN.md)。

## 8. 随模板发布的选择

随模板发布的 `auth/deployment.ts` 设置 `allowUserToCreateOrganization: false`、`joinDefaultTenant`，并关闭上面六个成员和邀请端点，因为每个用户都加入同一个默认组织。从模板开始的项目改这个文件。
