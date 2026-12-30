import { expect, test } from '@playwright/test';

test('登录、刷新、退出后再访问首页返回登录页', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 375);
  await page.getByLabel('账号').fill('test_employee');
  await page.getByLabel('密码').fill('E2eEmployee123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
  await expect(page.getByRole('button', { name: '用户列表' })).toHaveCount(0);
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 375);
  await page.reload();
  await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
  let employeeAdminListRequests = 0;
  page.on('request', request => {
    if (request.url().endsWith('/api/admin/users')) employeeAdminListRequests++;
  });
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: '用户列表' })).toHaveCount(0);
  expect(employeeAdminListRequests).toBe(0);
  const logoutResponsePromise = page.waitForResponse(response => response.url().endsWith('/api/auth/logout'));
  await page.getByRole('button', { name: '退出' }).click();
  const logoutResponse = await logoutResponsePromise;
  expect({ status: logoutResponse.status(), body: await logoutResponse.text() }).toEqual({ status: 200, body: '{"ok":true}' });
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
});

test('管理员可查看用户列表，桌面和窄屏均无横向滚动', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 1440);
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 1440);
  await page.getByRole('button', { name: '用户列表' }).click();
  await expect(page.getByRole('heading', { name: '用户列表' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'test_employee' })).toBeVisible();
  await expect(page.getByRole('button', { name: '用户列表' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: '工作台' })).not.toHaveAttribute('aria-current');
  await expect(page.locator('.users-card .role-badge')).toHaveCount(2);
  await expect(page.locator('.users-card .role-badge').first()).toHaveClass(/identity-badge/);
  const userRoleStyle = await page.locator('.users-card .role-badge').first().evaluate(element => ({ color: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor }));
  const listCardWidth = await page.locator('.users-card').evaluate(element => element.getBoundingClientRect().width);
  await page.getByRole('button', { name: '工作台' }).click();
  const welcomeCardWidth = await page.locator('.welcome-card').evaluate(element => element.getBoundingClientRect().width);
  expect(welcomeCardWidth).toBe(listCardWidth);
  const homeRoleStyle = await page.locator('.welcome-card .identity-badge').evaluate(element => ({ color: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor }));
  expect(userRoleStyle).toEqual(homeRoleStyle);
  await expect(page.getByRole('button', { name: '工作台' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: '用户列表' })).not.toHaveAttribute('aria-current');
  await page.getByRole('button', { name: '用户列表' }).click();
  await expect(page.getByRole('button', { name: '用户列表' })).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByRole('heading', { name: '用户列表' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'test_employee' })).toBeVisible();
  await expect(page.getByRole('button', { name: '用户列表' })).toHaveAttribute('aria-current', 'page');
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 375);
  await page.route('**/api/auth/logout', route => route.fulfill({ status: 500, json: { message: '退出失败，请重试' } }));
  await page.getByRole('button', { name: '退出' }).click();
  await expect(page.getByRole('cell', { name: 'test_employee' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('退出失败，请重试');
});

test('退出请求失败时保留会话界面并显示错误', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_employee');
  await page.getByLabel('密码').fill('E2eEmployee123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
  await page.route('**/api/auth/logout', route => route.fulfill({ status: 500, json: { message: '退出失败，请重试' } }));
  await page.getByRole('button', { name: '退出' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('退出失败，请重试');
  await page.unroute('**/api/auth/logout');
  await page.route('**/api/auth/logout', route => route.fulfill({ status: 401, json: { message: '会话已失效' } }));
  await page.getByRole('button', { name: '退出' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('认证和用户列表接口的非 401 故障显示错误并可重试', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();

  let failCurrentUser = true;
  await page.route('**/api/auth/me', route => {
    if (failCurrentUser) return route.fulfill({ status: 503, json: { message: '认证服务暂不可用' } });
    return route.continue();
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('认证服务暂不可用');
  await expect(page).toHaveURL(/\/$/);
  failCurrentUser = false;
  await page.getByRole('button', { name: '重试' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  await page.unroute('**/api/auth/me');

  let failUsers = true;
  await page.route('**/api/admin/users', route => {
    if (failUsers) return route.fulfill({ status: 503, json: { message: '用户列表暂不可用' } });
    return route.continue();
  });
  await page.getByRole('button', { name: '用户列表' }).click();
  await expect(page.getByRole('alert')).toContainText('用户列表暂不可用');
  failUsers = false;
  await page.getByRole('button', { name: '重试' }).click();
  await expect(page.getByRole('cell', { name: 'test_employee' })).toBeVisible();
  await page.unroute('**/api/admin/users');
  await page.getByRole('button', { name: '工作台' }).click();
  await page.route('**/api/admin/users', route => route.fulfill({ status: 503, json: { message: '切换前列表暂不可用' } }));
  await page.getByRole('button', { name: '用户列表' }).click();
  await expect(page.getByRole('alert')).toContainText('切换前列表暂不可用');
  await page.getByRole('button', { name: '工作台' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
});

test('登录失败保留表单和账号，改对密码可直接登录；503 也保留表单', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_employee');
  await page.getByLabel('密码').fill('wrong-password');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel('账号')).toBeVisible();
  await expect(page.getByLabel('密码')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('账号或密码错误');
  await expect(page.getByLabel('账号')).toHaveValue('test_employee');
  await page.getByLabel('密码').fill('E2eEmployee123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
  await page.getByRole('button', { name: '退出' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.route('**/api/auth/login', route => route.fulfill({ status: 503, json: { message: '登录服务暂不可用' } }));
  await page.getByLabel('账号').fill('test_employee');
  await page.getByLabel('密码').fill('E2eEmployee123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByLabel('账号')).toBeVisible();
  await expect(page.getByLabel('密码')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('登录服务暂不可用');
  await expect(page.getByLabel('账号')).toHaveValue('test_employee');
  await page.unroute('**/api/auth/login');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
});

test('管理员在用户列表会话重试成功后仍留在用户列表', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  let sessionUnavailable = true;
  await page.route('**/api/auth/me', route => {
    if (sessionUnavailable) return route.fulfill({ status: 503, json: { message: '会话服务暂不可用' } });
    return route.continue();
  });
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: '暂时无法连接' })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/users$/);
  sessionUnavailable = false;
  await page.getByRole('button', { name: '重试' }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByRole('heading', { name: '用户列表' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'test_employee' })).toBeVisible();
});

test('未登录直接打开用户列表跳到登录页且不请求用户数据', async ({ page }) => {
  let adminListRequests = 0;
  page.on('request', request => {
    if (request.url().endsWith('/api/admin/users')) adminListRequests++;
  });
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel('账号')).toBeVisible();
  expect(adminListRequests).toBe(0);
});

test('登录空值即时提示并聚焦字段，密码原样提交', async ({ page }) => {
  let loginRequests = 0;
  let submittedPassword: unknown;
  await page.route('**/api/auth/login', async route => {
    loginRequests++;
    submittedPassword = route.request().postDataJSON().password;
    await route.fulfill({ status: 401, json: { message: '账号或密码错误' } });
  });
  await page.goto('/login');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('alert')).toHaveText('请输入账号和密码');
  await expect(page.getByLabel('账号')).toBeFocused();
  expect(loginRequests).toBe(0);

  await page.getByLabel('账号').fill('   ');
  await page.getByLabel('密码').fill(' ');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('alert')).toHaveText('请输入账号');
  await expect(page.getByLabel('账号')).toBeFocused();
  expect(loginRequests).toBe(0);

  await page.getByLabel('账号').fill('test_employee');
  await page.getByLabel('密码').fill('');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('alert')).toHaveText('请输入密码');
  await expect(page.getByLabel('密码')).toBeFocused();
  expect(loginRequests).toBe(0);

  await page.getByLabel('密码').fill('   ');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('alert')).toHaveText('账号或密码错误');
  expect(loginRequests).toBe(1);
  expect(submittedPassword).toBe('   ');
});
