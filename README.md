# 设备借还管理：多 agent 协作开发示例

一个公司内部设备借还系统，由一个人协调四个 AI agent 完成：Claude 负责方案和审查，Codex 编码，Antigravity 测试界面，DeepSeek 准备数据和收尾。

仓库保留了协作规则、任务说明和各阶段报告，可以看到一个项目怎样从需求走到验收。过程和数据见[项目报告](docs/project-report.md)。

![管理员工作台](docs/images/dashboard.png)

## 参与者

| 参与者 | 贡献 |
|---|---|
| Kiri | 提出需求、确认方案、调整分工、试用验收 |
| Codex | 主要代码和自动测试 |
| Claude | 方案、验收标准、代码审查和复验，以及少量样式和文档 |
| Antigravity | 界面和视觉测试 |
| DeepSeek | 示例数据，第三阶段收尾编码 |

## 功能

- **员工**：查看设备、申请借用、撤回申请、查看借用记录和拒绝原因
- **管理员**：管理设备，审批或拒绝申请，确认归还，查看用户
- **逾期提醒**：工作台显示逾期数量，逾期记录标红
- **防止冲突**：一台设备同一时间只能有一条待审批或借出中的记录，有这类记录的设备不能停用
- **适配手机宽度**：窄屏下表格改为卡片

| 借用管理 | 申请借用 | 手机宽度 |
|---|---|---|
| ![借用管理](docs/images/loan-management.png) | ![申请借用](docs/images/loan-request.png) | ![手机宽度](docs/images/mobile.png) |

## 本机运行

需要 Node.js 22.13 或更新版本。

```sh
npm ci
npm run db:init
npm run db:seed
npm run dev
```

打开 <http://127.0.0.1:5173>，用演示账号登录：

| 角色 | 账号 | 密码 |
|---|---|---|
| 员工 | `employee` | `Employee123!` |
| 管理员 | `admin` | `Admin123!` |

Windows PowerShell 如果提示禁止运行脚本，把 `npm` 换成 `npm.cmd`。

数据保存在 `data/app.sqlite`。想恢复初始数据，先停止程序，删除这个文件，再运行 `db:init` 和 `db:seed`。

## 测试

```sh
npx playwright install chromium
npm test
npm run typecheck
npm run build
```

`npm test` 依次运行 26 项接口测试和 39 项界面测试，使用独立的临时数据，不影响 `data/app.sqlite`。

## 技术

- 前端：React、TypeScript、Vite
- 后端：Fastify、Node.js 内置 SQLite
- 测试：Vitest、Playwright
- 登录：密码用 scrypt 加盐哈希保存；会话使用 HttpOnly Cookie，数据库只存令牌摘要

## 使用限制

这是演示项目，只在本机运行，请勿直接用于真实业务。目前没有：

- 在网页上新增用户、修改或重置密码
- 加密连接（HTTPS）、登录次数限制和自动备份
- 到期通知

真实手机上的表现也还没有验证。

## 协作资料

| 文件 | 内容 |
|---|---|
| [AGENTS.md](AGENTS.md) | 分工、流程、审查和交接规则 |
| [docs/tasks](docs/tasks) | 三个阶段的方案和验收标准 |
| [阶段一](PHASE-1-REPORT.md)、[阶段二](PHASE-2-REPORT.md)、[阶段三](PHASE-3-REPORT.md) | 编码 agent 提交的实现和测试报告 |
| [项目报告](docs/project-report.md) | 过程、结果、用量和经验 |

## 许可

[MIT](LICENSE)
