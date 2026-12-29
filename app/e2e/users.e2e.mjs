import assert from 'node:assert/strict';
import { checkColors } from './ui-roles.mjs';
import path from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, TECH } from './helpers.mjs';

test('Người dùng: tạo tài khoản qua hộp thoại và sửa thẻ truy cập', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await bootstrapAndLogin(page);
    await openPage(page, 'Người dùng');
    const table = page.getByRole('table');
    await table.getByText('Đang đăng nhập').waitFor();
    await table.getByText('Toàn bộ thẻ').waitFor();
    await page.getByRole('button', { name: /Thêm người dùng/ }).click();
    const create = page.getByRole('dialog', { name: 'Thêm người dùng' });
    await create.locator('.modal-f').waitFor();
    await checkColors(page, '.modal-h', { 'border-bottom-color': '--surface-divider' });
    await checkColors(page, '.modal-f', { 'background-color': '--modal-footer-bg', 'border-top-color': '--surface-divider' });
    await create.getByLabel('Họ tên', { exact: true }).fill('Kỹ thuật viên kiểm thử');
    await create.getByLabel('Tên đăng nhập', { exact: true }).fill('ktv-layout');
    await create.getByLabel('Mật khẩu tạm', { exact: true }).fill('mat-khau-ktv-123');
    await create.getByLabel('Xác nhận mật khẩu', { exact: true }).fill('chua-khop');
    await create.getByRole('button', { name: 'Lưu tài khoản' }).click();
    await create.getByText('Mật khẩu xác nhận chưa khớp.').waitFor();
    assert.equal(await create.getByLabel('Xác nhận mật khẩu', { exact: true }).getAttribute('aria-invalid'), 'true');
    assert.equal(await table.getByText('ktv-layout', { exact: true }).count(), 0);
    await create.getByLabel('Xác nhận mật khẩu', { exact: true }).fill('mat-khau-ktv-123');
    const permissions = create.getByRole('group', { name: 'Thẻ được truy cập' });
    assert.equal(await permissions.locator('input[value="method"]').count(), 0);
    const all = create.getByRole('checkbox', { name: 'Chọn tất cả' });
    const role = create.getByLabel('Vai trò', { exact: true });
    assert.equal(await create.getByLabel('Mã viết tắt').count(), 0);
    assert.equal(await create.locator('.user-perm-count').innerText(), 'Đã chọn 10/10 thẻ');
    assert.deepEqual(await permissions.locator('h5').allTextContents(), ['Nội kiểm', 'Chất lượng', 'Vận hành']);
    assert.deepEqual(await permissions.locator('.user-access-card').evaluateAll(cards => cards.map(card =>
      Array.from(card.querySelectorAll('input'), input => input.value))), [
      ['dash', 'entry', 'westgard', 'sigma'], ['eqa', 'actions', 'report'], ['events', 'inventory', 'reagent'],
    ]);
    for (const selector of ['.user-account-fields > .field', '.user-password-fields > .field', '.user-perm-grid > .user-access-card']) {
      assert.equal(await create.locator(selector).evaluateAll(items => new Set(items.map(item => item.getBoundingClientRect().top)).size), 1, selector);
    }
    await role.selectOption('admin');
    assert.equal(await permissions.getByRole('checkbox').count(), 14);
    assert.equal(await create.locator('.user-perm-count').innerText(), 'Đã chọn 10/14 thẻ');
    assert.equal(await permissions.getByText('Hệ thống', { exact: true }).count(), 1);
    await role.selectOption('viewer');
    assert.equal(await permissions.getByRole('checkbox').count(), 9);
    assert.equal(await create.getByRole('group', { name: 'Quyền nghiệp vụ' }).count(), 0);
    await role.selectOption('technician');
    const capabilities = create.getByRole('group', { name: 'Quyền nghiệp vụ' });
    assert.deepEqual(await capabilities.locator('label').allTextContents(), [
      'Cấu hình tiêu chí QC (lập dải Mean/SD, TEa)',
      'Cho phép hoạt động trở lại sau sự cố',
      'Duyệt đóng hồ sơ NCE',
    ]);
    assert.equal(await create.locator('.user-perm-count').innerText(), 'Đã chọn 9/10 thẻ');
    assert.equal(await all.evaluate(input => input.indeterminate), true);
    await all.check();
    assert.equal(await permissions.getByRole('checkbox', { checked: true }).count(), 10);
    await all.uncheck();
    assert.equal(await create.locator('.user-perm-count').innerText(), 'Đã chọn 0/10 thẻ');
    await create.getByRole('button', { name: 'Hiện mật khẩu tạm' }).click();
    assert.equal(await create.getByLabel('Mật khẩu tạm', { exact: true }).getAttribute('type'), 'text');
    assert.equal(await create.getByLabel('Xác nhận mật khẩu', { exact: true }).getAttribute('type'), 'password');
    await create.getByRole('button', { name: 'Ẩn mật khẩu tạm' }).click();
    await create.getByRole('button', { name: 'Lưu tài khoản' }).click();
    await permissions.getByText('Cần chọn ít nhất một thẻ được phép dùng.').waitFor();
    await permissions.getByText('Nhập QC & Biểu đồ', { exact: true }).click();
    await permissions.getByText('Cần chọn ít nhất một thẻ được phép dùng.').waitFor({ state: 'hidden' });
    assert.equal(await permissions.getByRole('checkbox', { name: 'Nhập QC & Biểu đồ' }).isChecked(), true);
    await create.getByRole('checkbox', { name: /Cấu hình tiêu chí QC/ }).check();
    await create.screenshot({ path: path.join(userDataDir, 'users-create.png') });
    await page.setViewportSize({ width: 670, height: 800 });
    const layout = await permissions.locator('label').evaluateAll(cards => cards.map(card => ({
      width: card.clientWidth, scroll: card.scrollWidth, height: card.clientHeight, contentHeight: card.scrollHeight,
    })));
    assert.equal(layout.length, 10);
    assert.ok(layout.every(card => card.width >= card.scroll && card.height >= card.contentHeight));
    await create.getByRole('button', { name: 'Lưu tài khoản' }).click();
    await create.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    const row = table.getByRole('row', { name: /ktv-layout/ });
    await row.getByRole('cell', { name: /^1\/14 thẻ\s+Cấu hình tiêu chí QC.*ký xem xét nội kiểm tháng/ }).waitFor();
    for (const width of [670, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const centered = await table.evaluate(element => {
        const header = element.querySelector('th:last-child');
        const bounds = header.getBoundingClientRect();
        const center = bounds.left + bounds.width / 2;
        return getComputedStyle(header).textAlign === 'center' && [...element.querySelectorAll('.user-row-actions')].every(group => {
          const buttons = group.querySelectorAll('button');
          const left = buttons[0].getBoundingClientRect().left;
          const right = buttons[buttons.length - 1].getBoundingClientRect().right;
          return Math.abs((left + right) / 2 - center) < 1;
        });
      });
      assert.ok(centered, `Tiêu đề và nhóm nút Thao tác phải cùng căn giữa ở chiều rộng ${width}px`);
      const actions = await row.locator('.user-row-actions').evaluate(group => {
        const buttons = Array.from(group.querySelectorAll('button'), button => button.getBoundingClientRect());
        const bounds = group.getBoundingClientRect();
        return {
          count: buttons.length,
          lines: new Set(buttons.map(button => button.top)).size,
          fits: buttons.every(button => button.left >= bounds.left && button.right <= bounds.right),
        };
      });
      assert.deepEqual(actions, { count: 4, lines: 1, fits: true }, `Cột thao tác ở chiều rộng ${width}px`);
    }
    const newUser = await page.evaluate(async () => (await window.qcApi.listUsers()).data.find(user => user.username === 'ktv-layout'));
    assert.deepEqual(newUser.pagePerms, ['entry']);
    assert.equal(newUser.initials, 'KTVKT');
    assert.deepEqual(newUser.capabilities, ['qc.config']);
    await row.getByRole('button', { name: 'Chỉnh sửa người dùng Kỹ thuật viên kiểm thử' }).click();
    const edit = page.getByRole('dialog', { name: 'Chỉnh sửa người dùng' });
    const fullName = edit.getByLabel('Họ tên', { exact: true });
    const login = edit.getByLabel('Tên đăng nhập', { exact: true });
    const save = edit.getByRole('button', { name: 'Lưu thay đổi' });
    assert.equal(await login.inputValue(), 'ktv-layout');
    assert.equal(await login.isEditable(), false);
    assert.equal(await fullName.inputValue(), newUser.name);
    await fullName.fill('   ');
    await save.click();
    await edit.getByText('Nhập họ tên.').waitFor();
    assert.equal(await fullName.getAttribute('aria-invalid'), 'true');
    await fullName.fill('  Nguyễn Thị Lan  ');
    assert.equal(await edit.getByLabel('Mã viết tắt').count(), 0);
    await edit.screenshot({ path: path.join(userDataDir, 'users-edit.png') });
    assert.equal(await edit.getByRole('checkbox', { name: 'Cài đặt & Kết nối' }).count(), 0);
    assert.equal(await edit.getByRole('checkbox', { name: /Cấu hình tiêu chí QC/ }).isChecked(), true);
    assert.equal(await edit.getByLabel('Mật khẩu tạm', { exact: true }).count(), 0);
    await edit.getByRole('checkbox', { name: 'Tổng quan', exact: true }).check();
    await save.click();
    await edit.waitFor({ state: 'hidden' });
    assert.equal(await row.getByText('2/14 thẻ', { exact: true }).getAttribute('title'), 'Tổng quan, Nhập QC & Biểu đồ');
    await row.getByRole('cell', { name: /^2\/14 thẻ\s+Cấu hình tiêu chí QC.*ký xem xét nội kiểm tháng/ }).waitFor();
    await row.getByText('Nguyễn Thị Lan', { exact: true }).waitFor();
    await row.getByText('NTL', { exact: true }).waitFor();
    const changed = await page.evaluate(async id => (await window.qcApi.listUsers()).data.find(u => u.id === id), newUser.id);
    assert.ok(changed.edit_version && changed.edit_version !== newUser.edit_version, 'Phiên bản thay đổi sau khi lưu hồ sơ');
    assert.deepEqual(changed, { ...newUser, edit_version: changed.edit_version, name: 'Nguyễn Thị Lan', initials: 'NTL', pagePerms: ['entry', 'dash'] });
    await page.screenshot({ path: path.join(userDataDir, 'users-table.png') });
    await row.getByRole('button', { name: 'Đặt lại mật khẩu cho Nguyễn Thị Lan' }).click();
    const reset = page.getByRole('dialog', { name: 'Đặt lại mật khẩu — ktv-layout' });
    const password = reset.getByLabel('Mật khẩu mới', { exact: false });
    await password.fill('abc');
    await password.press('Enter');
    await reset.getByText('Mật khẩu phải có ít nhất 8 ký tự.').waitFor();
    await password.fill('mat-khau-ktv-moi-123');
    await password.press('Enter');
    await reset.getByText(/Đã đặt lại mật khẩu/).waitFor();
    await reset.locator('.modal-f').getByRole('button', { name: 'Đóng' }).click();
    await reset.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    console.log(`Ảnh kiểm tra mục Người dùng: ${userDataDir}`);
  } finally { await app.close(); }
});

test('Người dùng: quản trị viên đổi họ tên của mình, giữ tên đăng nhập và quyền', async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Người dùng');
    const before = await page.evaluate(() => window.qcApi.currentUser());
    const row = page.getByRole('row').filter({ hasText: 'Đang đăng nhập' });
    await row.getByRole('button', { name: 'Chỉnh sửa người dùng ' + before.name }).click();
    const edit = page.getByRole('dialog', { name: 'Chỉnh sửa người dùng' });
    assert.equal(await edit.getByLabel('Tên đăng nhập').isEditable(), false);
    assert.equal(await edit.getByLabel('Vai trò').isEditable(), false);
    assert.equal(await edit.getByRole('checkbox').count(), 0);
    await edit.getByLabel('Họ tên').fill('Đặng Văn An');
    await edit.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await edit.waitFor({ state: 'hidden' });
    await row.getByText('Đặng Văn An', { exact: true }).waitFor();
    await page.locator('.top-user').getByText('Đặng Văn An', { exact: true }).waitFor();
    assert.equal(await page.locator('.top-user .avatar').innerText(), 'ĐVA');
    const after = await page.evaluate(() => window.qcApi.currentUser());
    assert.ok(after.edit_version && after.edit_version !== before.edit_version, 'Phiên bản thay đổi sau khi lưu hồ sơ');
    assert.deepEqual(after, { ...before, edit_version: after.edit_version, name: 'Đặng Văn An', initials: 'ĐVA' });
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('Người dùng: loại quyền đã gỡ khi tạo và sửa tài khoản', async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const id = await page.evaluate(async (tech) => {
      const created = await window.qcApi.createUser({ data: { ...tech, role:'technician', pagePerms:['entry','method'] } });
      if (!created.ok) throw Error(created.error.message);
      return created.data.id;
    }, TECH);
    await openPage(page, 'Người dùng');
    const row = page.getByRole('row').filter({ hasText:TECH.name });
    const method = /Thẩm định phương pháp|Ký và phát hành hồ sơ xác minh phương pháp/;
    assert.equal(method.test(await row.innerText()), false);
    await row.getByRole('button', { name:'Chỉnh sửa người dùng ' + TECH.name }).click();
    const edit = page.getByRole('dialog', { name:'Chỉnh sửa người dùng' });
    assert.equal(await edit.getByRole('checkbox', { name:method }).count(), 0);
    await edit.getByRole('checkbox', { name:'Tổng quan', exact:true }).check();
    const capabilities = edit.getByRole('group', { name: 'Quyền nghiệp vụ' });
    await capabilities.getByText('Duyệt đóng hồ sơ NCE', { exact: true }).click();
    assert.equal(await capabilities.getByRole('checkbox', { name: 'Duyệt đóng hồ sơ NCE' }).isChecked(), true);
    assert.ok(await capabilities.locator('label').evaluateAll(labels => labels.every(label =>
      getComputedStyle(label).borderWidth === '0px' && getComputedStyle(label).boxShadow === 'none')));
    await edit.getByRole('button', { name:'Lưu thay đổi' }).click();
    await edit.waitFor({ state:'hidden' });
    await row.getByText('Duyệt đóng hồ sơ NCE', { exact:false }).waitFor();
    const user = await page.evaluate(async id => (await window.qcApi.listUsers()).data.find(user => user.id === id), id);
    assert.deepEqual([...user.pagePerms].sort(), ['dash','entry']);
    assert.deepEqual(user.capabilities.sort(), ['nce.approve']);
    assert.equal(method.test(await row.innerText()), false);
    await row.getByRole('button', { name:'Chỉnh sửa người dùng ' + TECH.name }).click();
    await edit.getByLabel('Họ tên').fill('Trần Minh Anh');
    await edit.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await edit.waitFor({ state: 'hidden' });
    const renamed = await page.evaluate(async id => (await window.qcApi.listUsers()).data.find(u => u.id === id), id);
    assert.ok(renamed.edit_version && renamed.edit_version !== user.edit_version, 'Phiên bản thay đổi sau khi lưu hồ sơ');
    assert.deepEqual(renamed, { ...user, edit_version: renamed.edit_version, name: 'Trần Minh Anh', initials: 'TMA' });
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
