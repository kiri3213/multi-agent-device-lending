import { expect, test, type Page } from '@playwright/test';

function dateOffset(days: number) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function login(page: Page, username: 'test_admin' | 'test_employee') {
  await page.goto('/login');
  await page.getByLabel('账号').fill(username);
  await page.getByLabel('密码').fill(
    username === 'test_admin' ? 'E2eAdmin123!' : 'E2eEmployee123!'
  );
  await page.getByRole('button', { name: '登录' }).click();
  const name = username === 'test_admin' ? '界面管理员甲' : '界面员工甲';
  await expect(page.getByRole('heading', { name: `你好，${name}` })).toBeVisible();
}

async function createDevice(page: Page, code: string, name = '行政部演示笔记本电脑') {
  return page.evaluate(async device => {
    const response = await fetch('/api/admin/devices', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(device)
    });
    return { status: response.status, body: await response.json() };
  }, { code, name, category: '电脑' });
}

async function applyDirect(page: Page, deviceId: number, purpose: string) {
  return page.evaluate(async input => {
    const response = await fetch('/api/loans', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input)
    });
    return { status: response.status, body: await response.json() };
  }, { deviceId, purpose, dueDate: dateOffset(3) });
}

test('员工申请、管理员通过和归还，设备恢复可借用', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'test_admin');
  const createdDevice = await createDevice(page, 'LOAN-E2E-OFFICE');
  expect(createdDevice.status).toBe(201);
  const deviceId = createdDevice.body.device.id as number;

  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  await page.getByRole('button', { name: '设备列表' }).click();
  const deviceCard = page.locator('.device-mobile-item').filter({ hasText: 'LOAN-E2E-OFFICE' });
  await expect(deviceCard).toContainText('可借用');
  await deviceCard.getByRole('button', { name: '申请借用' }).focus();
  await page.keyboard.press('Enter');
  const applicationDialog = page.getByRole('dialog', { name: '申请借用：行政部演示笔记本电脑' });
  await expect(applicationDialog).toBeVisible();
  expect(await applicationDialog.evaluate(dialog => dialog.matches(':modal'))).toBe(true);
  await expect(page.getByLabel('预计归还日期')).toHaveAttribute('min', dateOffset(0));
  await expect(page.getByLabel('预计归还日期')).toHaveAttribute('max', dateOffset(30));
  await expect(page.getByLabel('预计归还日期')).toHaveAttribute('aria-describedby', 'loan-due-date-hint');
  await expect(page.locator('#loan-due-date-hint')).toHaveText('可选今天起 30 天内的日期');
  await page.getByLabel('借用用途').fill('行政部季度会议演示');
  await page.getByLabel('预计归还日期').fill(dateOffset(3));
  const applicationResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/loans') && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: '提交申请' }).focus();
  await page.keyboard.press('Enter');
  expect((await applicationResponse).status()).toBe(201);
  await expect(deviceCard).toContainText('待审批');

  await page.getByRole('button', { name: '我的借用' }).click();
  const personalCard = page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-E2E-OFFICE' });
  await expect(personalCard).toContainText('行政部季度会议演示');
  await page.locator('.loan-card:visible').getByLabel('借用状态').selectOption('pending');
  await personalCard.getByRole('button', { name: '撤回' }).focus();
  const cancelResponse = page.waitForResponse(response => response.url().includes('/cancel'));
  await page.keyboard.press('Enter');
  expect((await cancelResponse).status()).toBe(200);
  await expect(personalCard).toHaveCount(0);
  await expect(page).toHaveURL(/status=pending/);
  const retried = await applyDirect(page, deviceId, '员工重新申请部门会议设备');
  expect(retried.status).toBe(201);

  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_admin');
  await page.getByRole('button', { name: '借用管理' }).click();
  const adminCard = page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-E2E-OFFICE' });
  await expect(adminCard).toBeVisible();
  const approve = adminCard.getByRole('button', { name: '通过' });
  page.once('dialog', dialog => void dialog.accept());
  const approveResponse = page.waitForResponse(response => response.url().includes('/approve'));
  await approve.focus();
  await page.keyboard.press('Enter');
  expect((await approveResponse).status()).toBe(200);
  await page.locator('.loan-card:visible').getByLabel('借用状态').selectOption('borrowed');
  await expect(adminCard).toContainText('借出中');

  const returnButton = adminCard.getByRole('button', { name: '确认归还' });
  page.once('dialog', dialog => void dialog.accept());
  const returnResponse = page.waitForResponse(response => response.url().includes('/return'));
  await returnButton.focus();
  await page.keyboard.press('Enter');
  expect((await returnResponse).status()).toBe(200);
  await page.locator('.loan-card:visible').getByLabel('借用状态').selectOption('returned');
  await expect(adminCard).toContainText('已归还');
  await page.getByRole('button', { name: '设备列表' }).click();
  await expect(page.locator('.device-mobile-item').filter({ hasText: 'LOAN-E2E-OFFICE' }))
    .toContainText('可借用');
});

test('拒绝原因在模态框中输入并显示，关闭后焦点回到触发按钮', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'test_admin');
  const device = await createDevice(page, 'LOAN-REJECT-OFFICE');
  expect(device.status).toBe(201);
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  const loan = await applyDirect(page, device.body.device.id, '行政部会议设备展示');
  expect(loan.status).toBe(201);

  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_admin');
  await page.getByRole('button', { name: '借用管理' }).click();
  const row = page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-REJECT-OFFICE' });
  const rejectButton = row.getByRole('button', { name: '拒绝' });
  await rejectButton.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '拒绝借用申请' });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(element => element.matches(':modal'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(rejectButton).toBeFocused();

  await rejectButton.click();
  await page.getByLabel('拒绝原因').fill('部门演示计划已调整');
  let failReject = true;
  await page.route('**/api/admin/loans/*/reject', route => {
    if (failReject) {
      return route.fulfill({ status: 503, json: { message: '审批服务暂不可用' } });
    }
    return route.continue();
  });
  const failedReject = page.waitForResponse(response => response.url().includes('/reject'));
  await page.getByRole('button', { name: '确认拒绝' }).click();
  expect((await failedReject).status()).toBe(503);
  await expect(dialog.getByRole('alert')).toContainText('审批服务暂不可用');
  await expect(page.locator('.content > .error-panel')).toHaveCount(0);
  failReject = false;
  const rejected = page.waitForResponse(response => response.url().includes('/reject'));
  await page.getByRole('button', { name: '确认拒绝' }).click();
  expect((await rejected).status()).toBe(200);
  await page.locator('.loan-card:visible').getByLabel('借用状态').selectOption('rejected');
  await expect(row).toContainText('部门演示计划已调整');

  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  await page.getByRole('button', { name: '我的借用' }).click();
  await page.locator('.loan-card:visible').getByLabel('借用状态').selectOption('rejected');
  await expect(page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-REJECT-OFFICE' }))
    .toContainText('部门演示计划已调整');
});

test('员工桌面设备表格四种宽度可见申请按钮并能提交申请', async ({ page }) => {
  await login(page, 'test_admin');
  const device = await createDevice(page, 'LOAN-DESKTOP-REQUEST');
  expect(device.status).toBe(201);
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  await page.getByRole('button', { name: '设备列表' }).click();

  const container = page.locator('.device-table-wrap');
  const row = container.getByRole('row').filter({ hasText: 'LOAN-DESKTOP-REQUEST' });
  const requestButton = row.getByRole('button', { name: '申请借用' });
  for (const width of [601, 801, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(container).toBeVisible();
    await expect(requestButton).toBeVisible();
    await expect(requestButton).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(requestButton).toHaveCSS('background-color', 'rgb(30, 120, 101)');
    await requestButton.hover();
    await expect(requestButton).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(requestButton).toHaveCSS('background-color', 'rgb(23, 95, 80)');
    await page.mouse.move(0, 0);
    expect(await container.evaluate(element => element.scrollWidth))
      .toBeLessThanOrEqual(await container.evaluate(element => element.clientWidth));
    const buttonBox = await requestButton.boundingBox();
    const containerBox = await container.boundingBox();
    expect(buttonBox).not.toBeNull();
    expect(containerBox).not.toBeNull();
    expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(containerBox!.x + containerBox!.width);
  }

  await page.setViewportSize({ width: 375, height: 812 });
  const mobileButton = page.locator('.device-mobile-item')
    .filter({ hasText: 'LOAN-DESKTOP-REQUEST' })
    .getByRole('button', { name: '申请借用' });
  await expect(mobileButton).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(mobileButton).toHaveCSS('background-color', 'rgb(30, 120, 101)');
  await mobileButton.hover();
  await expect(mobileButton).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(mobileButton).toHaveCSS('background-color', 'rgb(23, 95, 80)');

  await page.setViewportSize({ width: 1024, height: 900 });
  await requestButton.click();
  await page.getByLabel('借用用途').fill('行政部门会议设备展示');
  await page.getByLabel('预计归还日期').fill(dateOffset(2));
  const response = page.waitForResponse(result =>
    result.url().endsWith('/api/loans') && result.request().method() === 'POST'
  );
  await page.getByRole('button', { name: '提交申请' }).click();
  expect((await response).status()).toBe(201);
});

test('申请借用弹窗按 Escape 和取消关闭后焦点都回到申请按钮', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'test_admin');
  const device = await createDevice(page, 'LOAN-MODAL-FOCUS');
  expect(device.status).toBe(201);
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  await page.getByRole('button', { name: '设备列表' }).click();
  const requestButton = page.locator('.device-mobile-item')
    .filter({ hasText: 'LOAN-MODAL-FOCUS' })
    .getByRole('button', { name: '申请借用' });
  const dialog = page.getByRole('dialog', { name: '申请借用：办公室设备 LOAN-MODAL-FOCUS' });
  await requestButton.click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(requestButton).toBeFocused();
  await requestButton.click();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(dialog).toBeHidden();
  await expect(requestButton).toBeFocused();
});

test('管理员全部状态写入网址并在刷新后保留，接口仍查询全部状态', async ({ page }) => {
  await login(page, 'test_admin');
  await page.getByRole('button', { name: '借用管理' }).click();
  const status = page.locator('.loan-card:visible').getByLabel('借用状态');
  await expect(status).toHaveValue('pending');
  await status.selectOption('all');
  await expect(page).toHaveURL(/status=all/);
  await expect(status).toHaveValue('all');

  const apiStatuses: Array<string | null> = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/admin/loans') apiStatuses.push(url.searchParams.get('status'));
  });
  await page.reload();
  await expect(page).toHaveURL(/status=all/);
  await expect(page.locator('.loan-card:visible').getByLabel('借用状态')).toHaveValue('all');
  await expect(page.locator('.pagination')).toBeVisible();
  expect(apiStatuses.length).toBeGreaterThan(0);
  expect(apiStatuses).not.toContain('all');
});

test('两个角色重复点默认借用导航时重新加载另一会话新增的申请', async ({ page, browser }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'test_admin');
  const device = await createDevice(page, 'LOAN-NAV-RELOAD');
  expect(device.status).toBe(201);
  await page.getByRole('button', { name: '借用管理' }).click();
  await expect(page.getByRole('button', { name: '借用管理' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.loan-card:visible').getByLabel('借用状态')).toHaveValue('pending');
  await expect(page.locator('.loan-card:visible').getByLabel('搜索借用')).toHaveValue('');
  await expect(page).toHaveURL(/status=pending&page=1/);

  const firstStaffContext = await browser.newContext({ baseURL: 'http://127.0.0.1:4173' });
  const secondStaffContext = await browser.newContext({ baseURL: 'http://127.0.0.1:4173' });
  try {
    const firstStaffPage = await firstStaffContext.newPage();
    await firstStaffPage.setViewportSize({ width: 375, height: 812 });
    await login(firstStaffPage, 'test_employee');
    await firstStaffPage.getByRole('button', { name: '我的借用' }).click();
    await expect(firstStaffPage.getByRole('button', { name: '我的借用' }))
      .toHaveAttribute('aria-current', 'page');
    await expect(firstStaffPage.locator('.loan-card:visible').getByLabel('借用状态')).toHaveValue('');

    const secondStaffPage = await secondStaffContext.newPage();
    await secondStaffPage.setViewportSize({ width: 375, height: 812 });
    await login(secondStaffPage, 'test_employee');
    const application = await applyDirect(
      secondStaffPage,
      device.body.device.id,
      '行政部门会议设备借用'
    );
    expect(application.status).toBe(201);

    const adminReload = page.waitForResponse(response =>
      response.url().includes('/api/admin/loans?') &&
      new URL(response.url()).searchParams.get('status') === 'pending'
    );
    await page.getByRole('button', { name: '借用管理' }).click();
    await adminReload;
    await expect(page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-NAV-RELOAD' }))
      .toBeVisible();

    const employeeReload = firstStaffPage.waitForResponse(response =>
      response.url().includes('/api/loans?') &&
      !new URL(response.url()).searchParams.has('status')
    );
    await firstStaffPage.getByRole('button', { name: '我的借用' }).click();
    await employeeReload;
    await expect(firstStaffPage.locator('.loan-mobile-item').filter({ hasText: 'LOAN-NAV-RELOAD' }))
      .toBeVisible();
  } finally {
    await firstStaffContext.close();
    await secondStaffContext.close();
  }
});

test('员工桌面我的借用状态筛选宽度适中，手机宽度铺满筛选行', async ({ page }) => {
  await login(page, 'test_employee');
  await page.getByRole('button', { name: '我的借用' }).click();
  const filters = page.locator('.loan-card:visible .filters');
  const statusLabel = filters.locator('.loan-status-filter');
  await page.setViewportSize({ width: 1024, height: 900 });
  const desktopFilters = await filters.boundingBox();
  const desktopStatus = await statusLabel.boundingBox();
  expect(desktopFilters).not.toBeNull();
  expect(desktopStatus).not.toBeNull();
  expect(desktopStatus!.width).toBeLessThan(desktopFilters!.width / 2);

  await page.setViewportSize({ width: 375, height: 812 });
  const mobileFilters = await filters.boundingBox();
  const mobileStatus = await statusLabel.boundingBox();
  expect(mobileFilters).not.toBeNull();
  expect(mobileStatus).not.toBeNull();
  expect(Math.abs(mobileStatus!.width - mobileFilters!.width)).toBeLessThanOrEqual(1);
});

test('拒绝接口返回已处理时关闭弹窗并在列表上方提示', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'test_admin');
  const device = await createDevice(page, 'LOAN-ALREADY-HANDLED');
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  const application = await applyDirect(page, device.body.device.id, '行政部门会议设备申请');
  expect(application.status).toBe(201);
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_admin');
  await page.getByRole('button', { name: '借用管理' }).click();
  await expect(page.getByRole('button', { name: '借用管理' })).toHaveAttribute('aria-current', 'page');
  await page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-ALREADY-HANDLED' })
    .getByRole('button', { name: '拒绝' }).click();
  const dialog = page.getByRole('dialog', { name: '拒绝借用申请' });
  await page.getByLabel('拒绝原因').fill('设备安排已处理');
  await page.route('**/api/admin/loans/*/reject', route =>
    route.fulfill({ status: 409, json: { message: '申请状态已发生变化' } })
  );
  const rejected = page.waitForResponse(response => response.url().includes('/reject'));
  await page.getByRole('button', { name: '确认拒绝' }).click();
  expect((await rejected).status()).toBe(409);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('alert')).toHaveText('该申请已处理');
});

test('长用途在指定宽度下不撑开卡片或表格，操作保持可见', async ({ page }) => {
  await login(page, 'test_admin');
  const english = await createDevice(page, 'LOAN-LONG-ENGLISH', '行政部备用办公电脑');
  const chinese = await createDevice(page, 'LOAN-LONG-CHINESE', '销售部备用办公电脑');
  expect(english.status).toBe(201);
  expect(chinese.status).toBe(201);
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  const englishPurpose = 'OfficeDevice'.repeat(16) + 'office01';
  const chinesePurpose = '部门会议设备申请'.repeat(25);
  expect((await applyDirect(page, english.body.device.id, englishPurpose)).status).toBe(201);
  expect((await applyDirect(page, chinese.body.device.id, chinesePurpose)).status).toBe(201);
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_admin');
  await page.getByRole('button', { name: '借用管理' }).click();

  for (const [code, purpose] of [
    ['LOAN-LONG-ENGLISH', englishPurpose],
    ['LOAN-LONG-CHINESE', chinesePurpose]
  ]) {
    await page.getByLabel('搜索借用').fill(code);
    const record = page.locator('.loan-card:visible');
    for (const width of [375, 601, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const container = width <= 800
        ? page.locator('.loan-mobile-list')
        : page.locator('.loan-table-wrap');
      const item = width <= 800
        ? page.locator('.loan-mobile-item').filter({ hasText: code })
        : page.locator('.loan-table-wrap tr').filter({ hasText: code });
      await expect(item).toContainText(purpose);
      expect(await container.evaluate(element => element.scrollWidth))
        .toBeLessThanOrEqual(await container.evaluate(element => element.clientWidth));
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const actionButton = item.getByRole('button', { name: '拒绝' });
      await expect(actionButton).toBeVisible();
      const buttonBox = await actionButton.boundingBox();
      const containerBox = await container.boundingBox();
      expect(buttonBox).not.toBeNull();
      expect(containerBox).not.toBeNull();
      expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(containerBox!.x + containerBox!.width);
      if (width === 375) {
        expect(await actionButton.evaluate(button => button.getBoundingClientRect().height))
          .toBeGreaterThanOrEqual(40);
      }
    }
    await expect(record).toBeVisible();
  }
});

test('借用分页用总数锁定末页，处理掉第二页最后一条后仍可回到第一页', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'test_admin');
  const deviceIds: number[] = [];
  for (let index = 1; index <= 13; index++) {
    const created = await createDevice(page, `LOAN-PAGE-${index}`, `行政分页办公电脑${index}`);
    expect(created.status).toBe(201);
    deviceIds.push(created.body.device.id as number);
  }

  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  for (const deviceId of deviceIds) {
    const created = await applyDirect(page, deviceId, '行政部门借用分页验证');
    expect(created.status).toBe(201);
  }

  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_admin');
  await page.getByRole('button', { name: '借用管理' }).click();
  await page.getByLabel('搜索借用').fill('LOAN-PAGE-');
  await expect(page.locator('.pagination')).toContainText('共 13 条');
  await expect(page.getByRole('button', { name: '下一页' })).toBeEnabled();
  await page.getByRole('button', { name: '下一页' }).click();
  await expect(page.locator('.pagination')).toContainText('第 2 / 2 页');
  const lastRow = page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-PAGE-13' });
  await expect(lastRow).toBeVisible();

  page.once('dialog', dialog => void dialog.accept());
  const approved = page.waitForResponse(response => response.url().includes('/approve'));
  await lastRow.getByRole('button', { name: '通过' }).click();
  expect((await approved).status()).toBe(200);
  await expect(page).toHaveURL(/page=1/);
  await expect(page.locator('.pagination')).toContainText('共 12 条');
  await expect(page.locator('.pagination')).toContainText('第 1 / 1 页');
  await expect(page.getByRole('button', { name: '下一页' })).toBeDisabled();
});

test('工作台数量跳转到对应筛选，导航重复点击保持网址和列表一致', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'test_admin');
  const borrowedDevice = await createDevice(page, 'LOAN-DASH-BORROWED');
  const pendingDevice = await createDevice(page, 'LOAN-DASH-PENDING');
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  const baselineBorrowed = await page.evaluate(async () => {
    const response = await fetch('/api/loans?status=borrowed&page=1');
    return (await response.json()).total as number;
  });
  const baselinePending = await page.evaluate(async () => {
    const response = await fetch('/api/loans?status=pending&page=1');
    return (await response.json()).total as number;
  });
  const borrowed = await applyDirect(page, borrowedDevice.body.device.id, '行政部电脑领用演示');
  const pending = await applyDirect(page, pendingDevice.body.device.id, '财务部门设备申请');
  expect([borrowed.status, pending.status]).toEqual([201, 201]);

  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_admin');
  const approveExisting = await page.evaluate(async loanId => {
    const response = await fetch(`/api/admin/loans/${loanId}/approve`, { method: 'POST' });
    return response.status;
  }, borrowed.body.loan.id);
  expect(approveExisting).toBe(200);
  await page.getByRole('button', { name: '借用管理' }).click();
  await expect(page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-DASH-PENDING' }))
    .toBeVisible();
  await page.getByRole('button', { name: '工作台' }).click();
  await expect(page.getByRole('button', { name: /待审批/ }))
    .toHaveText(`${baselinePending + 1}待审批`);
  await expect(page.getByRole('button', { name: /借出中/ }))
    .toHaveText(`${baselineBorrowed + 1}借出中`);
  await expect(page.getByRole('button', { name: /逾期/ })).toHaveText('0逾期');
  await page.getByRole('button', { name: /借出中/ }).click();
  await expect(page).toHaveURL(/status=borrowed/);
  await expect(page.locator('.loan-card:visible').getByLabel('借用状态')).toHaveValue('borrowed');
  await expect(page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-DASH-BORROWED' }))
    .toContainText('借出中');
  await page.locator('.loan-card:visible').getByLabel('借用状态').selectOption('borrowed');
  await page.locator('.loan-card:visible').getByLabel('搜索借用').fill('LOAN-DASH-BORROWED');
  await expect(page).toHaveURL(/q=LOAN-DASH-BORROWED/);
  await expect(page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-DASH-BORROWED' }))
    .toBeVisible();
  const resetRequests: string[] = [];
  const recordResetRequest = (request: import('@playwright/test').Request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/admin/loans') resetRequests.push(request.url());
  };
  page.on('request', recordResetRequest);
  await page.getByRole('button', { name: '借用管理' }).click();
  await expect(page.getByRole('button', { name: '借用管理' })).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(/status=pending/);
  await expect(page).not.toHaveURL(/q=/);
  await expect(page).toHaveURL(/page=1/);
  await expect(page.locator('.loan-card:visible').getByLabel('借用状态')).toHaveValue('pending');
  await expect(page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-DASH-PENDING' })).toBeVisible();
  await expect(page.locator('.loan-mobile-item').filter({ hasText: 'LOAN-DASH-BORROWED' })).toHaveCount(0);
  page.off('request', recordResetRequest);
  expect(resetRequests).toHaveLength(1);
  const resetParams = new URL(resetRequests[0]).searchParams;
  expect(resetParams.get('status')).toBe('pending');
  expect(resetParams.get('page')).toBe('1');
  expect(resetParams.has('q')).toBe(false);

  await page.goto('/my-loans');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  await expect(page.getByRole('button', { name: '借用管理' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /借出中/ }))
    .toHaveText(`${baselineBorrowed + 1}借出中`);
  await page.getByRole('button', { name: '我的借用' }).click();
  await expect(page.getByRole('button', { name: '我的借用' })).toHaveAttribute('aria-current', 'page');
  await page.locator('.loan-card:visible').getByLabel('借用状态').selectOption('returned');
  await expect(page).toHaveURL(/status=returned/);
  await page.getByRole('button', { name: '我的借用' }).click();
  await expect(page).toHaveURL(/\/my-loans\?page=1$/);
  await expect(page.locator('.loan-card:visible').getByLabel('借用状态')).toHaveValue('');
  await page.getByRole('button', { name: '工作台' }).click();
  await expect(page.getByRole('button', { name: /逾期/ })).toHaveText('0逾期');
  await page.getByRole('button', { name: /逾期/ }).click();
  await expect(page).toHaveURL(/status=overdue/);
  await expect(page.locator('.loan-card:visible').getByLabel('借用状态')).toHaveValue('overdue');
  await page.goto('/admin/loans?status=pending');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
});

test('工作台概况失败可重试，员工不能打开管理员借用页', async ({ page }) => {
  await login(page, 'test_admin');
  let failPending = true;
  await page.route('**/api/admin/loans?*', route => {
    const status = new URL(route.request().url()).searchParams.get('status');
    if (failPending && status === 'pending') {
      return route.fulfill({ status: 503, json: { message: '借用概况暂时无法加载' } });
    }
    return route.continue();
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('借用概况暂时无法加载');
  await expect(page.locator('.loan-dashboard strong')).toHaveCount(0);
  failPending = false;
  await page.locator('.loan-dashboard').getByRole('button', { name: '重试' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.loan-dashboard button')).toHaveCount(3);
  await page.unroute('**/api/admin/loans?*');

  await page.getByRole('button', { name: '退出' }).click();
  await login(page, 'test_employee');
  await expect(page.getByRole('button', { name: '借用管理' })).toHaveCount(0);
  await page.goto('/admin/loans?status=overdue');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
});
