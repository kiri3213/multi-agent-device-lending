import { expect, test, type Page } from '@playwright/test';

function dueSoon() {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + 2);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function login(page: Page, username: 'test_admin' | 'test_employee') {
  await page.goto('/login');
  await page.getByLabel('账号').fill(username);
  await page.getByLabel('密码').fill(username === 'test_admin' ? 'E2eAdmin123!' : 'E2eEmployee123!');
  await page.getByRole('button', { name: '登录' }).click();
  const name = username === 'test_admin' ? '界面管理员甲' : '界面员工甲';
  await expect(page.getByRole('heading', { name: `你好，${name}` })).toBeVisible();
}

async function createDevice(page: Page, code: string) {
  return page.evaluate(async code => {
    const response = await fetch('/api/admin/devices', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, name: `办公室设备 ${code}`, category: '电脑' })
    });
    return response.json();
  }, code);
}

async function applyLoan(page: Page, deviceId: number, purpose: string) {
  return page.evaluate(async input => {
    const response = await fetch('/api/loans', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input)
    });
    return { status: response.status, body: await response.json() };
  }, { deviceId, purpose, dueDate: dueSoon() });
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

test('设备借用提交途中离开页面后，回来可再次打开并提交表单', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'test_admin');
  const first = await createDevice(page, 'LOAN-DELAY-FIRST');
  const second = await createDevice(page, 'LOAN-DELAY-SECOND');
  expect(first.device.id).toBeTruthy();
  expect(second.device.id).toBeTruthy();

  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  const started = deferred();
  const release = deferred();
  const finished = deferred();
  await page.route('**/api/loans**', async route => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    started.resolve();
    await release.promise;
    const response = await route.fetch();
    await route.fulfill({ response });
    finished.resolve();
  });
  await page.getByRole('button', { name: '设备列表' }).click();
  const firstCard = page.locator('.device-mobile-item').filter({ hasText: 'LOAN-DELAY-FIRST' });
  await expect(firstCard).toBeVisible();
  await firstCard.getByRole('button', { name: '申请借用' }).click();
  await page.getByLabel('借用用途').fill('行政部门设备展示');
  await page.getByLabel('预计归还日期').fill(dueSoon());
  await page.getByRole('button', { name: '提交申请' }).click();
  await started.promise;
  await page.getByRole('button', { name: '工作台' })
    .evaluate(button => (button as HTMLButtonElement).click());
  expect(new URL(page.url()).pathname).toBe('/');
  await page.getByRole('button', { name: '设备列表' }).click();
  const secondCard = page.locator('.device-mobile-item').filter({ hasText: 'LOAN-DELAY-SECOND' });
  await expect(secondCard).toBeVisible();
  await secondCard.getByRole('button', { name: '申请借用' }).click();
  await expect(page.getByRole('button', { name: '提交申请' })).toBeEnabled();
  expect(await page.getByRole('button', { name: '提交申请' }).innerText()).toBe('提交申请');
  await page.getByRole('button', { name: '取消' }).click();
  release.resolve();
  await finished.promise;
  await page.unroute('**/api/loans');
});

test('审批响应迟到跨页返回后操作解除禁用', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'test_admin');
  const device = await createDevice(page, 'LOAN-DELAY-APPROVE');
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  const application = await applyLoan(page, device.device.id, '行政部门申请会议电脑');
  expect(application.status).toBe(201);

  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_admin');
  await page.getByRole('button', { name: '借用管理' }).click();
  await page.getByLabel('搜索借用').fill('LOAN-DELAY-APPROVE');
  const started = deferred();
  const release = deferred();
  const finished = deferred();
  await page.route('**/api/admin/loans/*/approve', async route => {
    const response = await route.fetch();
    started.resolve();
    await release.promise;
    await route.fulfill({ response });
    finished.resolve();
  });
  const row = page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-DELAY-APPROVE' });
  page.once('dialog', dialog => void dialog.accept());
  await row.getByRole('button', { name: '通过' }).click();
  await started.promise;
  await page.getByRole('button', { name: '设备列表' }).click();
  await page.getByRole('button', { name: '借用管理' }).click();
  release.resolve();
  await finished.promise;
  await page.getByLabel('借用状态').selectOption('borrowed');
  await page.getByLabel('搜索借用').fill('LOAN-DELAY-APPROVE');
  const borrowedRow = page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-DELAY-APPROVE' });
  await expect(borrowedRow).toContainText('借出中');
  await expect(borrowedRow.getByRole('button', { name: '确认归还' })).toBeEnabled();
  await page.unroute('**/api/admin/loans/*/approve');
});

test('审批响应迟到期间更改筛选，按钮在响应完成后解除禁用', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'test_admin');
  const device = await createDevice(page, 'LOAN-FILTER-APPROVE');
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  expect((await applyLoan(page, device.device.id, '行政设备筛选后审批')).status).toBe(201);
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_admin');
  await page.getByRole('button', { name: '借用管理' }).click();
  await page.getByLabel('搜索借用').fill('LOAN-FILTER-APPROVE');

  const started = deferred();
  const release = deferred();
  const finished = deferred();
  await page.route('**/api/admin/loans/*/approve', async route => {
    const response = await route.fetch();
    started.resolve();
    await release.promise;
    await route.fulfill({ response });
    finished.resolve();
  });
  page.once('dialog', dialog => void dialog.accept());
  const row = page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-FILTER-APPROVE' });
  await row.getByRole('button', { name: '通过' }).click();
  await started.promise;
  await page.locator('.loan-card:visible').getByLabel('借用状态').selectOption('borrowed');
  const borrowedRow = page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-FILTER-APPROVE' });
  await expect(borrowedRow).toContainText('借出中');
  await expect(borrowedRow.getByRole('button', { name: '确认归还' })).toBeDisabled();
  release.resolve();
  await finished.promise;
  await expect(borrowedRow.getByRole('button', { name: '确认归还' })).toBeEnabled();
});

test('离开借用页后的迟到失败或 401 不覆盖新账号', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'test_admin');
  const device = await createDevice(page, 'LOAN-DELAY-401');
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  expect((await applyLoan(page, device.device.id, '行政部门投影设备申请')).status).toBe(201);
  await page.getByRole('button', { name: '我的借用' }).click();

  for (const status of [503, 401]) {
    const started = deferred();
    const release = deferred();
    const finished = deferred();
    await page.route('**/api/loans?*', async route => {
      started.resolve();
      await release.promise;
      await route.fulfill({ status, json: { message: '借用服务暂不可用' } });
      finished.resolve();
    });
    if (status === 401) {
      await page.getByRole('button', { name: '设备列表' }).click();
      await page.getByRole('button', { name: '我的借用' }).click();
    } else {
      await page.getByRole('button', { name: '设备列表' }).click();
      await page.getByRole('button', { name: '我的借用' }).click();
    }
    await started.promise;
    await page.getByRole('button', { name: '退出' }).click();
    await login(page, 'test_admin');
    release.resolve();
    await finished.promise;
    await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
    await expect(page.getByLabel('账号')).toHaveCount(0);
    await page.unroute('**/api/loans?*');
    if (status === 503) {
      await page.getByRole('button', { name: '退出' }).click();
      await login(page, 'test_employee');
      await page.getByRole('button', { name: '我的借用' }).click();
    }
  }
});
