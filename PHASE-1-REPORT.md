# 第一阶段完成报告

## 改动内容

- 新增 React、TypeScript、Vite 前端和 Fastify、TypeScript API 骨架。开发服务只监听 `127.0.0.1`。
- 新增 SQLite 用户/会话表，使用 `node:sqlite`；密码以随机盐 scrypt 哈希保存，会话表保存令牌 SHA-256 摘要，Cookie 为 HttpOnly、SameSite=Strict。
- 实现登录、退出、当前用户、管理员用户列表接口及默认 API 登录保护。
- 新增登录页、首页、管理员用户列表页、幂等建表/假账号脚本、接口和 Chromium 界面测试、README。
- 主要代码在 `src/`、`scripts/`、`tests/`、`e2e/`；依赖清单和锁文件为 `package.json`、`package-lock.json`。
- 工作分支为 `feat/phase-1-auth`。未提交、合并或推送；未修改 `AGENTS.md`、`CLAUDE.md`、`docs/tasks/phase-1.md`。

## 实际运行的命令和结果

- `npm.cmd install`：首次因沙箱无法写用户级 npm 缓存而失败；使用 `npm.cmd install --cache .npm-cache` 在项目本地缓存完成安装。
- `npm.cmd run db:init`、`npm.cmd run db:seed`：连续各执行两次，全部成功。
- `npm.cmd run dev`：成功同时启动 API 和 Vite；通过本机登录接口和当前用户接口验证员工假账号登录成功。验证后关闭了本次启动的开发进程。
- `npm.cmd test`：Vitest **8 通过、0 失败**；Playwright Chromium **8 通过、0 失败**。
- 在 `npm.cmd run dev` 正在运行期间再次执行 `npm.cmd test`：Vitest **8/8**、Playwright **4/4** 通过；证明测试端口与开发端口隔离。界面假账号只存在于测试内存数据库，未访问开发数据库。
- `npm.cmd run typecheck`：通过。
- `npm.cmd run build`：通过，Vite 生成生产构建产物。
- `npm.cmd audit`：**0 项漏洞**。
- 未跳过任何上述检查。已安装 Chromium；测试过程在系统临时目录中未留下 `device-e2e-*` 文件夹。

## 11 项验收标准

1. **满足。** README 提供安装、建表、初始化假账号和启动步骤；实际完成安装、初始化和双服务启动，并通过员工登录及 `/api/auth/me` 冒烟验证。
2. **满足。** Vitest 覆盖匿名访问 401、员工访问管理员列表 403、管理员访问成功。
3. **满足。** scrypt 加随机盐；数据库只存会话令牌摘要；用户响应不含哈希，Cookie HttpOnly；Fastify 请求日志关闭且应用错误日志不包含请求体或认证材料。
4. **满足。** Vitest 验证未知账号与错误密码的状态码、响应体一致。
5. **满足。** 测试覆盖退出后旧 Cookie 401、伪造 Cookie 401、过期会话 401。
6. **满足。** 测试覆盖缺失、错误类型、超长输入和无效 JSON，均返回中文 400 且不返回堆栈。
7. **满足。** 建表和账号初始化命令连续执行两次成功；初始化逻辑按账号唯一键跳过已存在账号。
8. **满足。** Playwright 覆盖登录、刷新、退出、再次访问首页重定向；员工用户列表入口隐藏，直接进入管理员路径后无列表数据并回到首页。
9. **满足。** Playwright 在 375px 和 1440px 宽度检查登录页和首页无横向滚动。
10. **满足。** `npm test` 同时跑完 Vitest 与 Playwright；`npm run typecheck`、`npm run build` 均通过。
11. **满足。** Vitest 接口测试用系统临时目录独立 SQLite 数据库，Playwright 用隔离的内存 SQLite；`.gitignore` 排除了数据库文件、依赖、构建产物和测试结果。

## 未验证内容和已知问题

- 未做人工/第三方视觉验收；本阶段响应式宽度由 Chromium 自动化检查。
- 测试运行环境提示 `NO_COLOR` 与 `FORCE_COLOR` 同时设置的 Node 警告，不影响测试结果。
- 本阶段不包含设备和借还流程，按任务范围留待后续阶段。

## 第一阶段审查的 10 项修复

1. **已修复并验证默认鉴权。** `src/server.ts` 根据 Fastify 匹配到的路由识别 API，只有 `POST /api/auth/login` 在公开白名单；未匹配路由按解码路径保护。`tests/auth.test.ts` 验证 `/%61pi/auth/me`、新加但未声明权限的 `/api/future` 及 `/%61pi/future` 均拒绝匿名访问；`/api/auth/login?a=1` 的空参数请求返回 400 而不是 401，带有效凭据则成功。
2. **已修复并验证请求错误映射。** Fastify 400–499 请求错误统一返回中文 400；测试覆盖无效 JSON、空 JSON、表单请求及参数错误。受保护路由中的异常仍返回通用 500，响应不包含异常详情。
3. **已修复并验证退出故障。** `src/ui/App.tsx` 对非 401 退出失败保留当前用户和页面并显示错误；401 按已退出处理。Playwright 模拟 500 和 401，分别验证留在首页显示错误、以及跳到登录页。
4. **已修复并验证接口故障界面。** 当前用户接口只有 401 会转到登录页；其他故障显示提示和重试。管理员列表故障也显示提示及重试入口。退出开始时清空内存用户列表与旧错误。Playwright 模拟当前用户和用户列表 503 并验证错误提示与恢复重试。
5. **已更换为真实脚本和真实日志测试。** Vitest 通过 `spawnSync` 对临时数据库执行 `scripts/seed.ts` 两次，检查两个账号、退出码及原有管理员整行数据（含盐和哈希）未变。测试用 `PassThrough` 捕获 Fastify 实际日志，覆盖成功登录、失败登录和受保护服务端异常，并断言日志不含密码、哈希、会话令牌或异常细节。
6. **已修复测试与开发服务端口冲突。** `scripts/e2e-server.ts` 将测试 API 绑定到系统分配的空闲端口，并将该端口作为 `API_PROXY_TARGET` 传给测试 Vite；测试数据库为独立内存 SQLite，测试账号与开发假账号不同。实际在 `npm run dev` 运行期间执行 `npm test`，Vitest 8/8、Playwright 4/4 通过。
7. **已补充全新环境安装步骤。** README 测试命令前加入 `npx playwright install chromium`。
8. **已清理开发杂项。** 删除工作区 `debug.log` 并加入 `.gitignore`；移除未使用的 `@fastify/cors`；`tsconfig.json` 已包含 `e2e/`，typecheck 通过。
9. **已消除界面测试临时目录残留。** e2e 测试改用内存数据库，不再创建 `device-e2e-*` 目录。对先前遗留目录逐一检查了唯一 SQLite 文件及测试假账号，再删除确认属于本项目测试的 16 个目录；之后 `npm test` 后检查残留数为 0。
10. **已清理过期会话。** 每次新建登录会话时删除 `expires_at <= now` 的会话。Vitest 验证过期会话先被拒绝，下一次成功登录会删除该会话记录。

本次审查修复后最终命令结果：`npm test`（Vitest 8/8、Playwright 5/5 通过）、`npm run typecheck`（通过）、`npm run build`（通过）、`npm audit`（0 项漏洞）。人工视觉验收仍未执行。

## 第二轮前端复审的 5 项修复

1. **已拆分错误状态并验证登录失败流程。** `src/ui/App.tsx` 将会话检查、登录表单和页面操作错误拆成 `sessionError`、`loginError`、`pageError`。Playwright 验证错误密码后仍在登录页、账号保留、提示为“账号或密码错误”，修改密码后可直接登录；模拟登录接口 503 时表单也保持可用并显示提示。
2. **已延后清空用户列表。** `logout()` 只在退出成功或返回 401 后清空用户列表；Playwright 在管理员用户列表页模拟退出 500，验证原列表行仍可见并显示错误。
3. **已在页面导航时清除页面错误。** 使用 `navigate()` 统一切换页面并清除 `pageError`；Playwright 模拟用户列表 503 后切到工作台，确认错误提示消失。
4. **已修正 README 数据库描述。** “测试和构建”说明 Vitest 用系统临时目录的独立 SQLite，Playwright 使用隔离的内存 SQLite。
5. **已删除无效日志断言。** `tests/auth.test.ts` 删除只捕获 HTTP 状态码的 `logs` 收集与断言，并将登录用例名称改为“员工和管理员可以登录，响应不含凭据字段”；其余 Cookie 和响应字段断言保留。真实日志检查仍由独立的 `PassThrough` 日志测试覆盖。

第二轮改动后的最终执行结果：`npm test`（Vitest **8/8**、Playwright **5/5** 通过）、`npm run typecheck` 通过、`npm run build` 通过。未跳过检查；未做人工视觉验收。

## 第三轮界面复审的 5 项修复

1. **已修复并验证管理员路由加载时序。** 管理页权限判断现在等待会话检查完成，且只在已登录用户身份确认后执行角色路由。Playwright 验证管理员直接打开 `/admin/users`、刷新后仍停留该 URL、列表与选中导航可见；会话接口返回 503 后重试成功仍留在该页。另验证员工直达被送回首页且没有发出 `/api/admin/users` 请求，未登录直达进入登录页且没有请求用户数据。
2. **已添加前端空值校验。** 空账号和密码分别显示“请输入账号”“请输入密码”，同时为空显示“请输入账号和密码”，并聚焦第一个空字段。Playwright 验证账号全空格视为空且所有空值情况不发登录请求；非空的空格密码未经修剪，按原样提交。
3. **已统一首页卡片宽度。** `.welcome-card` 填满和用户列表相同的内容容器。Playwright 在 1440px 比较两种卡片宽度相等，并在 375px 检查首页没有横向滚动。
4. **已统一角色标签样式。** 用户列表角色使用与首页当前身份相同的 `identity-badge` 样式；Playwright 检查角色标签类名及其前景、背景色与首页一致。
5. **已添加导航当前页语义。** 当前导航按钮带 `aria-current="page"`，未选中按钮不带该属性。Playwright 分别检查用户列表和工作台状态。

第三轮改动后的最终执行结果：`npm test`（Vitest **8/8**、Playwright **8/8** 通过）、`npm run typecheck` 通过、`npm run build` 通过。未停止本机原有的 5173/3001 服务；未跳过检查。
