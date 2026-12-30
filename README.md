# 设备借还管理（第一阶段）

本项目在本机运行，包含 React/Vite 前端、Fastify API 和 SQLite 数据库。API 仅监听 `127.0.0.1`。

## 安装与启动

要求 Node.js 22.13 或更新版本（使用内置 `node:sqlite`）。

```sh
npm install
npm run db:init
npm run db:seed
npm run dev
```

打开 Vite 输出的本地地址（默认 `http://127.0.0.1:5173`）。数据库默认保存在 `data/app.sqlite`。可以用 `DATABASE_PATH` 环境变量指定其他 SQLite 文件。

## 假账号

| 角色 | 账号 | 密码 |
|---|---|---|
| 员工 | `employee` | `Employee123!` |
| 管理员 | `admin` | `Admin123!` |

这些仅供本机演示和测试，请勿用于真实系统。

## 测试和构建

```sh
npx playwright install chromium
npm test
npm run typecheck
npm run build
```

`npm test` 先运行 Vitest 接口测试，再运行 Playwright Chromium 界面流程。Vitest 使用系统临时目录中的独立 SQLite 数据库，Playwright 使用隔离的内存 SQLite 数据库。

## 权限接口

- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET /api/admin/users`（仅管理员）

密码以带随机盐的 scrypt 哈希保存。会话令牌通过 HttpOnly、SameSite Cookie 传递，数据库只保存令牌摘要。
