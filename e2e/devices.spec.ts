import { expect, test } from '@playwright/test';

test('管理员新增、编辑、停用和重新启用设备，员工无法看到已停用设备', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  await page.getByRole('button', { name: '设备列表' }).click();
  await page.getByRole('button', { name: '新增设备' }).click();
  await page.getByLabel('设备编号').fill('E2E-OFFICE-1');
  await page.getByLabel('设备名称').fill('会议室投影仪');
  await page.locator('form[aria-label="新增设备"]').getByLabel('分类').selectOption('投影仪');
  await page.getByLabel('存放位置').fill('三楼会议室');
  await page.getByRole('button', { name: '保存' }).click();
  const officeDeviceRow = page.locator('.device-mobile-item').filter({ hasText: 'E2E-OFFICE-1' });
  await expect(officeDeviceRow).toBeVisible();
  await officeDeviceRow.getByRole('button', { name: '编辑' }).click();
  await page.getByLabel('设备名称').fill('会议室投影仪（已维护）');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('heading', { name: '会议室投影仪（已维护）' })).toBeVisible();
  page.once('dialog', dialog => void dialog.accept());
  await officeDeviceRow.getByRole('button', { name: '停用' }).click();
  await page.getByLabel('按状态筛选').selectOption('disabled');
  await expect(officeDeviceRow).toContainText('已停用');
  const tableWrap = page.locator('.device-table-wrap');
  await expect(tableWrap).toBeHidden();
  expect(await tableWrap.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(
    await tableWrap.evaluate(element => element.clientWidth)
  );
  expect(await page.locator('.device-mobile-list').evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(
    await page.locator('.device-mobile-list').evaluate(element => element.clientWidth)
  );
  await page.getByRole('button', { name: '退出' }).click();
  await page.getByLabel('账号').fill('test_employee');
  await page.getByLabel('密码').fill('E2eEmployee123!');
  await page.getByRole('button', { name: '登录' }).click();
  await page.getByRole('button', { name: '设备列表' }).click();
  await page.getByLabel('搜索设备').fill('E2E-OFFICE-1');
  await expect(page.getByText('没有符合条件的设备')).toBeVisible();
  await page.getByRole('button', { name: '退出' }).click();
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await page.getByRole('button', { name: '设备列表' }).click();
  await page.getByLabel('搜索设备').fill('E2E-OFFICE-1');
  await page.getByLabel('按状态筛选').selectOption('disabled');
  await page.getByRole('button', { name: '启用' }).click();
  await page.getByLabel('按状态筛选').selectOption('available');
  await expect(page.locator('.device-mobile-item').filter({ hasText: 'E2E-OFFICE-1' })).toContainText('可借用');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.device-table-wrap')).toBeVisible();
  await expect(page.locator('.device-mobile-list')).toBeHidden();
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 1440);
});

test('超长设备字段在常见视口下换行且设备操作保持可见，保存按钮保持白字', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  const longCode = 'Z'.repeat(32);
  const longName = 'N'.repeat(60);
  const longLocation = 'L'.repeat(60);
  const longNote = 'R'.repeat(500);
  const createStatus = await page.evaluate(async device => {
    const response = await fetch('/api/admin/devices', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(device)
    });
    return response.status;
  }, { code: longCode, name: longName, category: '电脑', location: longLocation, note: longNote });
  expect(createStatus).toBe(201);
  await page.getByRole('button', { name: '设备列表' }).click();
  await page.getByLabel('搜索设备').fill(longCode);
  const mobileCard = page.locator('.device-mobile-item').filter({ hasText: longCode });

  for (const width of [601, 1024, 1440, 375]) {
    await page.setViewportSize({ width, height: 900 });
    if (width <= 800) await expect(mobileCard).toBeVisible();
    else await expect(page.getByRole('row').filter({ hasText: longCode })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const listContainer = width <= 800 ? page.locator('.device-mobile-list') : page.locator('.device-table-wrap');
    expect(await listContainer.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(
      await listContainer.evaluate(element => element.clientWidth)
    );
    const operationButton = width <= 800
      ? mobileCard.getByRole('button', { name: '编辑' })
      : page.getByRole('row').filter({ hasText: longCode }).getByRole('button', { name: '编辑' });
    await expect(operationButton).toBeVisible();
    const buttonBounds = await operationButton.boundingBox();
    const containerBounds = await listContainer.boundingBox();
    expect(buttonBounds).not.toBeNull();
    expect(containerBounds).not.toBeNull();
    expect(buttonBounds!.x + buttonBounds!.width).toBeLessThanOrEqual(containerBounds!.x + containerBounds!.width);
    if (width === 375) {
      for (const button of [
        page.getByRole('button', { name: '退出' }),
        page.getByRole('button', { name: '上一页' }),
        page.getByRole('button', { name: '下一页' }),
        ...await mobileCard.getByRole('button').all()
      ]) {
        expect(await button.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(40);
      }
    }
  }

  await page.getByRole('button', { name: '新增设备' }).click();
  const saveButton = page.locator('form[aria-label="新增设备"] .modal-actions button[type="submit"]');
  await expect(saveButton).toHaveCSS('color', 'rgb(255, 255, 255)');
  await saveButton.hover();
  await expect(saveButton).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(saveButton).toHaveCSS('background-color', 'rgb(23, 95, 80)');
});

test('管理员在 601px 使用卡片查看状态和不换行的编辑停用按钮', async ({ page }) => {
  await page.setViewportSize({ width: 601, height: 900 });
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  const created = await page.evaluate(async () => {
    const response = await fetch('/api/admin/devices', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'DEVICE-ADMIN-601', name: '行政部备用会议电脑', category: '电脑' })
    });
    return response.status;
  });
  expect(created).toBe(201);
  await page.getByRole('button', { name: '设备列表' }).click();
  await expect(page.locator('.device-table-wrap')).toBeHidden();
  expect(await page.locator('.device-mobile-list').evaluate(element => getComputedStyle(element).rowGap))
    .toBe('12px');
  const card = page.locator('.device-mobile-item').filter({ hasText: 'DEVICE-ADMIN-601' });
  await expect(card).toContainText('可借用');
  const status = card.locator('dl div').filter({ hasText: '状态' }).locator('dd');
  expect(await status.evaluate(element => getComputedStyle(element).whiteSpace)).toBe('nowrap');
  for (const name of ['编辑', '停用']) {
    const button = card.getByRole('button', { name });
    await expect(button).toBeVisible();
    expect(await button.evaluate(element => getComputedStyle(element).whiteSpace)).toBe('nowrap');
  }
  const table = page.locator('.device-table-wrap');
  const row = table.getByRole('row').filter({ hasText: 'DEVICE-ADMIN-601' });
  const disableButton = row.getByRole('button', { name: '停用' });
  for (const width of [801, 860, 920, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(table).toBeVisible();
    await expect(disableButton).toBeVisible();
    expect(await table.evaluate(element => element.scrollWidth))
      .toBeLessThanOrEqual(await table.evaluate(element => element.clientWidth));
    const buttonBox = await disableButton.boundingBox();
    const tableBox = await table.boundingBox();
    expect(buttonBox).not.toBeNull();
    expect(tableBox).not.toBeNull();
    expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(tableBox!.x + tableBox!.width);
  }
});

test('停用和启用失败时保留设备列表并在操作后清除提示', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  const created = await page.evaluate(async () => {
    const response = await fetch('/api/admin/devices', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'DEVICE-ACTION-ERROR', name: '行政部备用办公电脑', category: '电脑' })
    });
    return response.status;
  });
  expect(created).toBe(201);
  const deviceId = await page.evaluate(async () => {
    const response = await fetch('/api/devices?q=DEVICE-ACTION-ERROR');
    const result = await response.json();
    const device = result.devices.find((item: { code: string }) => item.code === 'DEVICE-ACTION-ERROR');
    return device.id as number;
  });
  await page.getByRole('button', { name: '设备列表' }).click();
  const row = page.locator('.device-table-wrap tr').filter({ hasText: 'DEVICE-ACTION-ERROR' });
  await page.route('**/api/admin/devices/*/disable', route =>
    route.fulfill({ status: 409, json: { message: '设备存在未结束的借用记录，不能停用' } })
  );
  page.once('dialog', dialog => void dialog.accept());
  const disableResponse = page.waitForResponse(response => response.url().includes('/disable'));
  await row.getByRole('button', { name: '停用' }).click();
  expect((await disableResponse).status()).toBe(409);
  await expect(page.getByRole('alert')).toContainText('不能停用');
  await expect(row).toBeVisible();
  await page.getByLabel('按状态筛选').selectOption('available');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(row).toBeVisible();

  await page.unroute('**/api/admin/devices/*/disable');
  const actualDisable = await page.evaluate(async deviceId => {
    const response = await fetch(`/api/admin/devices/${deviceId}/disable`, {
      method: 'POST', credentials: 'same-origin'
    });
    return response.status;
  }, deviceId);
  expect(actualDisable).toBe(200);
  await page.getByLabel('按状态筛选').selectOption('disabled');
  const disabledRow = page.locator('.device-table-wrap tr').filter({ hasText: 'DEVICE-ACTION-ERROR' });
  await page.route('**/api/admin/devices/*/enable', route =>
    route.fulfill({ status: 503, json: { message: '设备服务暂不可用' } })
  );
  const enableResponse = page.waitForResponse(response => response.url().includes('/enable'));
  await disabledRow.getByRole('button', { name: '启用' }).click();
  expect((await enableResponse).status()).toBe(503);
  await expect(page.getByRole('alert')).toContainText('设备服务暂不可用');
  await expect(disabledRow).toBeVisible();
});

test('键盘可以完成编辑设备并保存', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  const deviceCode = 'KEYBOARD-EDIT-OFFICE';
  const createStatus = await page.evaluate(async code => {
    const response = await fetch('/api/admin/devices', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, name: '待编辑的会议室显示器', category: '投影仪' })
    });
    return response.status;
  }, deviceCode);
  expect(createStatus).toBe(201);
  await page.getByRole('button', { name: '设备列表' }).click();
  await page.getByLabel('搜索设备').fill(deviceCode);
  const editButton = page.getByRole('row').filter({ hasText: deviceCode }).getByRole('button', { name: '编辑' });
  await editButton.focus();
  await page.keyboard.press('Enter');
  const nameInput = page.getByLabel('设备名称');
  await expect(nameInput).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('会议室显示器（键盘维护）');
  for (let index = 0; index < 5; index++) await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: '保存' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('row').filter({ hasText: deviceCode })).toContainText('会议室显示器（键盘维护）');
});

test('账号切换时设备列表立即清空，员工首次进入只显示加载状态', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await page.getByRole('button', { name: '设备列表' }).click();
  await page.getByRole('button', { name: '新增设备' }).click();
  await page.getByLabel('设备编号').fill('SWITCH-DISABLED');
  await page.getByLabel('设备名称').fill('内部会议室备用投影仪');
  await page.getByRole('button', { name: '保存' }).click();
  const switchDeviceRow = page.getByRole('row').filter({ hasText: 'SWITCH-DISABLED' });
  page.once('dialog', dialog => void dialog.accept());
  await switchDeviceRow.getByRole('button', { name: '停用' }).click();
  await page.getByLabel('按状态筛选').selectOption('disabled');
  await expect(page.getByRole('cell', { name: 'SWITCH-DISABLED' })).toBeVisible();
  await expect(switchDeviceRow.getByRole('cell', { name: '已停用' })).toBeVisible();
  await page.getByRole('button', { name: '退出' }).click();

  await page.getByLabel('账号').fill('test_employee');
  await page.getByLabel('密码').fill('E2eEmployee123!');
  await page.getByRole('button', { name: '登录' }).click();
  let finishRequest!: () => void;
  const held = new Promise<void>(resolve => { finishRequest = resolve; });
  await page.route('**/api/devices?*', async route => {
    await held;
    await route.fulfill({ json: { devices: [], total: 0, page: 1, pageSize: 12 } });
  });
  await page.getByRole('button', { name: '设备列表' }).click();
  await expect(page.getByRole('status')).toContainText('正在加载设备');
  await expect(page.locator('.pagination')).toHaveCount(0);
  await expect(page.getByRole('cell', { name: 'SWITCH-DISABLED' })).toHaveCount(0);
  await expect(page.getByLabel('搜索设备')).toHaveValue('');
  await expect(page.getByLabel('按分类筛选')).toHaveValue('');
  await expect(page.getByLabel('按状态筛选')).toBeVisible();
  await expect(page.getByLabel('按状态筛选').getByRole('option', { name: '已停用' })).toHaveCount(0);
  finishRequest();
  await expect(page.getByText('设备列表为空')).toBeVisible();
});

test('离开设备页后的迟到管理请求不改 URL、不刷新列表且不会清除新登录', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  await page.getByRole('button', { name: '设备列表' }).click();
  await page.getByRole('button', { name: '新增设备' }).click();
  await page.getByLabel('设备编号').fill('DELAYED-STATUS-1');
  await page.getByLabel('设备名称').fill('会议室备用显示器');
  await page.getByRole('button', { name: '保存' }).click();
  const row = page.getByRole('row').filter({ hasText: 'DELAYED-STATUS-1' });

  const holdDisable = deferred<void>();
  const disableStarted = deferred<void>();
  const disableFinished = deferred<void>();
  await page.route('**/api/admin/devices/*/disable', async route => {
    const response = await route.fetch();
    disableStarted.resolve();
    await holdDisable.promise;
    await route.fulfill({ response });
    disableFinished.resolve();
  });
  page.once('dialog', dialog => void dialog.accept());
  let listRequests = 0;
  page.on('request', request => {
    if (request.url().includes('/api/devices?')) listRequests++;
  });
  await row.getByRole('button', { name: '停用' }).click();
  await disableStarted.promise;
  await page.getByRole('button', { name: '工作台' }).click();
  expect(new URL(page.url()).pathname).toBe('/');
  const requestCountAtLeave = listRequests;
  holdDisable.resolve();
  await disableFinished.promise;
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/');
  expect(listRequests).toBe(requestCountAtLeave);

  await page.unroute('**/api/admin/devices/*/disable');
  await page.getByRole('button', { name: '设备列表' }).click();
  const holdEnableFailure = deferred<void>();
  const enableFailureStarted = deferred<void>();
  const enableFailureFinished = deferred<void>();
  await page.route('**/api/admin/devices/*/enable', async route => {
    enableFailureStarted.resolve();
    await holdEnableFailure.promise;
    await route.fulfill({ status: 503, json: { message: '设备服务暂不可用' } });
    enableFailureFinished.resolve();
  });
  await row.getByRole('button', { name: '启用' }).click();
  await enableFailureStarted.promise;
  await page.getByRole('button', { name: '工作台' }).click();
  const requestsBeforeFailure = listRequests;
  holdEnableFailure.resolve();
  await enableFailureFinished.promise;
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/');
  expect(listRequests).toBe(requestsBeforeFailure);

  await page.unroute('**/api/admin/devices/*/enable');
  await page.getByRole('button', { name: '设备列表' }).click();
  const holdEnableUnauthorized = deferred<void>();
  const enableUnauthorizedStarted = deferred<void>();
  const enableUnauthorizedFinished = deferred<void>();
  await page.route('**/api/admin/devices/*/enable', async route => {
    enableUnauthorizedStarted.resolve();
    await holdEnableUnauthorized.promise;
    await route.fulfill({ status: 401, json: { message: '请先登录' } });
    enableUnauthorizedFinished.resolve();
  });
  await row.getByRole('button', { name: '启用' }).click();
  await enableUnauthorizedStarted.promise;
  await page.getByRole('button', { name: '退出' }).click();
  await page.getByLabel('账号').fill('test_employee');
  await page.getByLabel('密码').fill('E2eEmployee123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
  holdEnableUnauthorized.resolve();
  await enableUnauthorizedFinished.promise;
  await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
  await expect(page.getByLabel('账号')).toHaveCount(0);
});

test('离开设备页或退出后迟到保存成功、失败和 401 不再触发界面副作用', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await page.getByRole('button', { name: '设备列表' }).click();

  const saveCases = [
    { code: 'LATE-SAVE-OK', status: 201, message: '' },
    { code: 'LATE-SAVE-FAIL', status: 503, message: '设备服务暂不可用' },
    { code: 'LATE-SAVE-401', status: 401, message: '请先登录' }
  ];

  for (const [index, saveCase] of saveCases.entries()) {
    if (index > 0) await page.getByRole('button', { name: '设备列表' }).click();
    await page.getByRole('button', { name: '新增设备' }).click();
    await page.getByLabel('设备编号').fill(saveCase.code);
    await page.getByLabel('设备名称').fill(`办公室备用设备 ${index + 1}`);

    const responseStarted = deferred<void>();
    const releaseResponse = deferred<void>();
    const responseFinished = deferred<void>();
    await page.route('**/api/admin/devices', async route => {
      responseStarted.resolve();
      await releaseResponse.promise;
      await route.fulfill({
        status: saveCase.status,
        json: saveCase.status === 201 ? { id: 99 } : { message: saveCase.message }
      });
      responseFinished.resolve();
    });
    await page.getByRole('button', { name: '保存' }).click();
    await responseStarted.promise;

    if (saveCase.status === 401) {
      await page.getByRole('button', { name: '退出' }).evaluate(button => (button as HTMLButtonElement).click());
      await page.getByLabel('账号').fill('test_employee');
      await page.getByLabel('密码').fill('E2eEmployee123!');
      await page.getByRole('button', { name: '登录' }).click();
      await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
    } else {
      await page.getByRole('button', { name: '工作台' }).evaluate(button => (button as HTMLButtonElement).click());
    }

    releaseResponse.resolve();
    await responseFinished.promise;
    await expect(page).toHaveURL(/\/$/);
    if (saveCase.status === 401) {
      await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
      await expect(page.getByLabel('账号')).toHaveCount(0);
    }
    await page.unroute('**/api/admin/devices');
  }
});

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(res => { resolve = res; });
  return { promise, resolve };
}

test('设备列表 401 转登录；加载失败可重试', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_employee');
  await page.getByLabel('密码').fill('E2eEmployee123!');
  await page.getByRole('button', { name: '登录' }).click();
  await page.route('**/api/devices?*', route => route.fulfill({ status: 503, json: { message: '设备服务暂不可用' } }));
  await page.getByRole('button', { name: '设备列表' }).click();
  await expect(page.getByRole('alert')).toContainText('设备服务暂不可用');
  await expect(page.locator('.pagination')).toHaveCount(0);
  await page.unroute('**/api/devices?*');
  await page.getByRole('button', { name: '重试' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: '工作台' }).click();
  await page.route('**/api/devices?*', route => route.fulfill({ status: 401, json: { message: '请先登录' } }));
  await page.getByRole('button', { name: '设备列表' }).click();
  await expect(page.getByLabel('账号')).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test('筛选条件写入网址，点击当前列表和刷新后保留，条件变化回到第一页', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  for (let index = 1; index <= 13; index++) {
    const status = await page.evaluate(async device => {
      const response = await fetch('/api/admin/devices', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(device)
      });
      return response.status;
    }, { code: `FILTER-PC-${index}`, name: `会议办公电脑${index}`, category: '电脑' });
    expect(status).toBe(201);
  }
  await page.getByRole('button', { name: '设备列表' }).click();
  await page.getByLabel('按分类筛选').selectOption('电脑');
  await page.getByLabel('搜索设备').fill('会议办公电脑');
  await page.getByLabel('按状态筛选').selectOption('available');
  const secondPageResponse = page.waitForResponse(response =>
    response.url().includes('/api/devices?') && new URL(response.url()).searchParams.get('page') === '2'
  );
  await page.getByRole('button', { name: '下一页' }).click();
  await secondPageResponse;
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('cell', { name: 'FILTER-PC-1', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'FILTER-PC-13', exact: true })).toHaveCount(0);
  await expect(page.locator('.pagination')).toContainText('共 13 条');
  await expect(page.locator('.pagination')).toContainText('第 2 / 2 页');
  await page.getByRole('button', { name: '设备列表' }).click();
  await expect(page).toHaveURL(/category=%E7%94%B5%E8%84%91/);
  await expect(page).toHaveURL(/q=%E4%BC%9A%E8%AE%AE%E5%8A%9E%E5%85%AC%E7%94%B5%E8%84%91/);
  await expect(page).toHaveURL(/page=2/);
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: '停用' }).click();
  await expect(page).toHaveURL(/page=1/);
  await page.reload();
  await expect(page.getByLabel('搜索设备')).toHaveValue('会议办公电脑');
  await expect(page.getByLabel('按分类筛选')).toHaveValue('电脑');
  await page.getByLabel('搜索设备').fill('没有该办公设备');
  await page.getByLabel('按分类筛选').selectOption('相机');
  await expect(page).toHaveURL(/page=1/);
  await expect(page.getByText('没有符合条件的设备')).toBeVisible();
  await page.evaluate(() => history.replaceState(null, '', '/devices?page=99'));
  await expect(page).toHaveURL(/page=99/);
  await page.reload();
  await expect(page).toHaveURL(/page=2/);
  await page.evaluate(() => history.replaceState(null, '', '/devices?page=invalid'));
  await page.reload();
  await expect(page).toHaveURL(/page=1/);
});

test('较早的搜索响应晚返回时不会覆盖最新结果', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_employee');
  await page.getByLabel('密码').fill('E2eEmployee123!');
  await page.getByRole('button', { name: '登录' }).click();
  let releaseOlder!: () => void;
  let olderArrived!: () => void;
  let olderFulfilled!: () => void;
  const olderResponse = new Promise<void>(resolve => { releaseOlder = resolve; });
  const olderRequest = new Promise<void>(resolve => { olderArrived = resolve; });
  const olderResponseFulfilled = new Promise<void>(resolve => { olderFulfilled = resolve; });
  await page.route('**/api/devices?*', async route => {
    const url = new URL(route.request().url());
    const term = url.searchParams.get('q');
    if (!term) {
      await route.fulfill({ json: { devices: [], total: 0, page: 1, pageSize: 12 } });
      return;
    }
    if (term === '较早') {
      olderArrived();
      await olderResponse;
      await route.fulfill({ json: {
        devices: [{ id: 1, code: 'OLD', name: '较早结果', category: '其他', location: '', note: '', disabled: 0 }],
        total: 1,
        page: 1,
        pageSize: 12
      } });
      olderFulfilled();
      return;
    }
    await route.fulfill({ json: {
      devices: [{ id: 2, code: 'NEW', name: '最新结果', category: '其他', location: '', note: '', disabled: 0 }],
      total: 1,
      page: 1,
      pageSize: 12
    } });
  });
  await page.getByRole('button', { name: '设备列表' }).click();
  await expect(page.getByText('设备列表为空')).toBeVisible();
  await page.getByLabel('搜索设备').fill('较早');
  await olderRequest;
  await page.getByLabel('搜索设备').fill('最新');
  await expect(page.getByRole('cell', { name: 'NEW' })).toBeVisible();
  releaseOlder();
  await olderResponseFulfilled;
  await expect(page.getByRole('cell', { name: 'OLD' })).toHaveCount(0);
  await expect(page.getByRole('cell', { name: 'NEW' })).toBeVisible();
});

test('新增表单使用键盘并获得焦点，Esc 关闭后重复编号保留输入且备注按文字显示', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  const duplicateStatus = await page.evaluate(async () => {
    const response = await fetch('/api/admin/devices', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'FORM-DUPLICATE', name: '会议室备用音箱', category: '音频' })
    });
    return response.status;
  });
  expect(duplicateStatus).toBe(201);
  await page.getByRole('button', { name: '设备列表' }).click();
  await page.getByRole('button', { name: '新增设备' }).click();
  await expect(page.getByLabel('设备编号')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  const deviceDialog = page.getByRole('dialog', { name: '新增设备' });
  expect(await deviceDialog.evaluate(dialog => dialog.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Tab');
  expect(await deviceDialog.evaluate(dialog => dialog.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('form', { name: '新增设备' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '新增设备' })).toBeFocused();
  await page.getByRole('button', { name: '新增设备' }).click();
  await page.keyboard.type('FORM-DUPLICATE');
  await page.keyboard.press('Tab');
  await page.keyboard.type('会议室音箱');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.type('三楼会议室');
  await page.keyboard.press('Tab');
  await page.keyboard.type('<script>提示</script>');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('设备编号已存在');
  await expect(page.getByLabel('设备编号')).toHaveValue('FORM-DUPLICATE');
  await expect(page.getByLabel('设备名称')).toHaveValue('会议室音箱');
  await page.getByLabel('设备编号').fill('FORM-NEW-OFFICE');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('dialog', { name: '新增设备' })).toBeHidden();
  const createdRow = page.locator('.device-table-wrap').getByRole('row').filter({ hasText: 'FORM-NEW-OFFICE' });
  await expect(createdRow).toContainText('<script>提示</script>');
});

test('管理员在借用管理带筛选刷新后打开设备列表使用默认条件', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  await page.goto('/admin/loans?status=pending&q=%E4%BC%9A%E8%AE%AE&page=2');
  await expect(page.getByRole('heading', { name: '借用管理' })).toBeVisible();
  const deviceRequests: URL[] = [];
  page.on('request', request => {
    if (request.url().includes('/api/devices')) deviceRequests.push(new URL(request.url()));
  });
  const devicesResponse = page.waitForResponse(response => response.url().includes('/api/devices?'));
  await page.getByRole('button', { name: '设备列表' }).click();
  await devicesResponse;
  await expect(page.getByRole('heading', { name: '设备列表' })).toBeVisible();
  await expect(page.getByLabel('搜索设备')).toHaveValue('');
  await expect(page.getByLabel('按分类筛选')).toHaveValue('');
  await expect(page.getByLabel('按状态筛选')).toHaveValue('');
  await expect(page).toHaveURL(/\/devices\?page=1$/);
  expect(deviceRequests.length).toBeGreaterThan(0);
  for (const url of deviceRequests) {
    expect(url.searchParams.get('page')).toBe('1');
    expect(url.searchParams.get('q')).toBeNull();
    expect(url.searchParams.get('category')).toBeNull();
    expect(url.searchParams.get('status')).toBeNull();
  }
});

test('员工在我的借用带筛选刷新后打开设备列表使用默认条件', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_employee');
  await page.getByLabel('密码').fill('E2eEmployee123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面员工甲' })).toBeVisible();
  await page.goto('/my-loans?status=pending&page=2');
  await expect(page.getByRole('heading', { name: '我的借用' })).toBeVisible();
  const deviceRequests: URL[] = [];
  page.on('request', request => {
    if (request.url().includes('/api/devices')) deviceRequests.push(new URL(request.url()));
  });
  const devicesResponse = page.waitForResponse(response => response.url().includes('/api/devices?'));
  await page.getByRole('button', { name: '设备列表' }).click();
  await devicesResponse;
  await expect(page.getByRole('heading', { name: '设备列表' })).toBeVisible();
  await expect(page.getByLabel('搜索设备')).toHaveValue('');
  await expect(page.getByLabel('按分类筛选')).toHaveValue('');
  await expect(page.getByLabel('按状态筛选')).toHaveValue('');
  await expect(page).toHaveURL(/\/devices\?page=1$/);
  expect(deviceRequests.length).toBeGreaterThan(0);
  for (const url of deviceRequests) {
    expect(url.searchParams.get('page')).toBe('1');
    expect(url.searchParams.get('q')).toBeNull();
    expect(url.searchParams.get('category')).toBeNull();
    expect(url.searchParams.get('status')).toBeNull();
  }
});

test('停用被拒绝后打开新增或编辑设备表单会清除提示', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto('/login');
  await page.getByLabel('账号').fill('test_admin');
  await page.getByLabel('密码').fill('E2eAdmin123!');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '你好，界面管理员甲' })).toBeVisible();
  const created = await page.evaluate(async () => {
    const response = await fetch('/api/admin/devices', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'DEVICE-CLEAR-ACTION-ERROR', name: '行政部备用投影仪', category: '投影仪' })
    });
    return response.status;
  });
  expect(created).toBe(201);
  await page.getByRole('button', { name: '设备列表' }).click();
  const row = page.locator('.device-table-wrap tr').filter({ hasText: 'DEVICE-CLEAR-ACTION-ERROR' });
  await page.route('**/api/admin/devices/*/disable', route =>
    route.fulfill({ status: 409, json: { message: '设备存在未结束的借用记录，不能停用' } })
  );
  page.once('dialog', dialog => void dialog.accept());
  await row.getByRole('button', { name: '停用' }).click();
  await expect(page.getByRole('alert')).toContainText('不能停用');

  await row.getByRole('button', { name: '编辑' }).click();
  await expect(page.getByRole('dialog', { name: '编辑设备' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByLabel('设备名称').fill('行政部备用投影仪（已更新）');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('dialog', { name: '编辑设备' })).toBeHidden();
  await expect(row).toContainText('行政部备用投影仪（已更新）');
  await expect(page.getByRole('alert')).toHaveCount(0);

  page.once('dialog', dialog => void dialog.accept());
  await row.getByRole('button', { name: '停用' }).click();
  await expect(page.getByRole('alert')).toContainText('不能停用');
  await page.getByRole('button', { name: '新增设备' }).click();
  await expect(page.getByRole('dialog', { name: '新增设备' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByRole('dialog', { name: '新增设备' })).toBeHidden();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.unroute('**/api/admin/devices/*/disable');
});
