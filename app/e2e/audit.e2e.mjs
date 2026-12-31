import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { ADMIN, bootstrapAndLogin, launchApp, openPage, todayIn } from './helpers.mjs';
import { checkExportIcons } from './export-icons.mjs';

const { writeAudit } = createRequire(import.meta.url)('../../app-dist/main/ipc/shared.js');
const { openDatabase } = createRequire(import.meta.url)('../../app-dist/main/db/open-database.js');

// Dữ liệu lịch sử có trước khi ứng dụng lập mốc đối chiếu đầu tiên.
function launchWithHistory(seed) {
  return launchApp({ prepareProfile(dir) {
    const db = openDatabase(path.join(dir, 'qclab.sqlite'));
    try { seed(db); } finally { db.close(); }
  } });
}

test('Nhật ký dùng một bảng, lọc trước khi phân trang và luôn kiểm tra toàn chuỗi', async () => {
  const { app, page, errors, userDataDir } = await launchWithHistory(db => {
    const actor = { userId: 'extra', username: 'ktv', name: 'Kỹ thuật viên', role: 'technician', clientId: 'test' };
    for (let i = 0; i < 53; i++) writeAudit(db, actor, 'Nhập QC', 'Điểm QC ' + i, 'Sodium (Na)');
  });
  const dbPath = path.join(userDataDir, 'qclab.sqlite');
  try {
    await page.setViewportSize({ width: 1680, height: 920 });
    await bootstrapAndLogin(page);
    const today = await todayIn(page);

    await page.evaluate(async day => {
      const api = window.qcApi;
      const ok = res => {
        if (!res.ok) throw new Error(res.error.message);
        return res.data;
      };
      const itemId = ok(await api.saveInventoryAdmin({
        requestId: 'audit-test-product', revision: 0,
        draft: { kind: 'item', id: '', name: 'Ca++ Electrode', category: 'Điện giải', sourceCode: '2150',
          unit: 'Cái', active: true, trackLot: true, trackExpiry: true, decimals: 0 },
      }));
      for (const [i, kind] of ['in', 'out'].entries()) {
        ok(await api.saveInventory({
          requestId: 'audit-test-post' + i, revision: i + 1,
          draft: { kind, day, number: '', recipient: '', note: '',
            lines: [{ itemId, quantity: i ? '1' : '3', lot: 'M01', expiry: '2099-01-01' }] },
        }));
      }
    }, today);
    await openPage(page, 'Nhật ký hoạt động');
    const main = page.locator('main');
    const button = name => main.getByRole('button', { name, exact: true });
    const rows = main.locator('.audit-table tbody tr');
    const period = main.getByLabel('Kỳ xem', { exact: true });
    const actor = main.getByLabel('Lọc theo người dùng');
    const search = main.getByLabel('Tìm trong nhật ký hoạt động');
    const status = main.getByText('Chuỗi hash hợp lệ', { exact: true });
    await status.waitFor();
    assert.equal(await main.locator('table').count(), 1);
    assert.equal(await rows.count(), 50);
    assert.deepEqual(await rows.first().locator('td').allInnerTexts().then(cells => cells.slice(2, 4)), ['Xuất kho', 'Ca++ Electrode']);
    assert.equal(await rows.nth(1).locator('td').nth(2).innerText(), 'Nhập kho');
    assert.equal(await rows.nth(2).locator('td').nth(2).innerText(), 'Cập nhật mặt hàng');
    assert.equal(await period.inputValue(), 'all');
    assert.deepEqual(await period.locator('option').allInnerTexts(), ['Hôm nay', 'Khoảng ngày', 'Toàn bộ']);
    assert.equal((await period.boundingBox()).y, (await search.boundingBox()).y);

    const header = main.locator('.audit-table th').first();
    const y = (await header.boundingBox()).y;
    await main.locator('.audit-table-wrap').evaluate(el => { el.scrollTop = 500; });
    assert.equal((await header.boundingBox()).y, y);
    await button('Trang sau').click();
    await main.getByText('2 / 2', { exact: true }).waitFor();
    await actor.selectOption('id:extra');
    await main.getByText('1–50 / 53 dòng').waitFor();
    await button('Trang sau').click();
    await main.getByText('51–53 / 53 dòng').waitFor();
    assert.equal(await rows.count(), 3);
    await period.selectOption('today');
    await main.getByText('1–50 / 53 dòng').waitFor();
    await search.fill('electrode');
    await main.getByText('Không có dữ liệu phù hợp').waitFor();
    await actor.selectOption('');
    await main.getByText('1–3 / 3 dòng').waitFor();
    await search.fill('xuat kho');
    await main.getByText('1–1 / 1 dòng').waitFor();
    assert.match(await rows.first().innerText(), /XK-/);
    // Lọc loại hành động ở nguồn: đếm đúng và giữ nguyên kết luận kiểm toàn nhật ký.
    const action = main.getByLabel('Lọc theo hành động');
    await search.fill('');
    await action.selectOption('inventory.in');
    await main.getByText('1–1 / 1 dòng').waitFor();
    assert.match(await rows.first().innerText(), /Nhập kho/);
    await status.waitFor();
    await action.selectOption('');
    const csv = await page.evaluate(() => window.qcApi.exportActivityCsv({}));
    assert.match(csv.data, /PrevHash,Hash/);
    assert.match(csv.data, /inventory\.in/);
    assert.match(csv.data, /Sodium/);

    await period.selectOption('range');
    await page.setViewportSize({ width: 1080, height: 768 });
    assert.equal(await main.locator('.audit-period .datebox').count(), 2);
    assert.ok(await main.locator('.audit-log-head').evaluate(el => el.scrollWidth <= el.clientWidth));
    await button('Xoá bộ lọc').click();
    assert.equal(await period.inputValue(), 'all');
    await rows.nth(49).waitFor();
    assert.equal(await rows.count(), 50);
    assert.equal(await main.getByRole('navigation', { name: 'Phân trang nhật ký' }).getByRole('combobox').count(), 0);
    await button('Thêm thao tác').click();
    await button('Xuất CSV nhật ký').waitFor();
    await checkExportIcons(main.getByRole('group', { name: 'Công cụ nhật ký' }), { spreadsheet: 1 });
    await page.keyboard.press('Escape');
    await button('Xuất CSV nhật ký').waitFor({ state: 'detached' });
    await button('Thêm thao tác').click();
    await button('Lưu trữ nhật ký cũ').click();
    await page.locator('#audit-archive-months').waitFor();
    await page.getByRole('button', { name: 'Huỷ', exact: true }).click();

    // Chỉ làm hỏng một dòng ngoài kết quả đang lọc trong CSDL tạm.
    await actor.selectOption('id:extra');
    await main.getByText('1–50 / 53 dòng').waitFor();
    await openPage(page, 'Tổng quan');
    await main.locator('.audit-page').waitFor({ state: 'detached' });
    const isolated = new DatabaseSync(dbPath);
    try { isolated.exec("UPDATE activity SET detail='Thử cảnh báo' WHERE type='inventory.in'"); }
    finally { isolated.close(); }
    await openPage(page, 'Nhật ký hoạt động');
    await main.getByRole('alert').filter({ hasText: 'Nhật ký có dấu hiệu bị sửa' }).waitFor();
    assert.equal(await status.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('Lưu trữ chỉ gỡ nhật ký sau khi đọc đúng CSV đã lưu trên đĩa', { timeout: 90_000 }, async t => {
  const { app, page, errors, userDataDir } = await launchWithHistory(db => {
    // Đồng hồ giả chỉ ở tiến trình tạo dữ liệu thử, không đổi ngày trong ứng dụng.
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2018, 0, 1) });
    try {
      writeAudit(db, { userId: 'old', username: 'old', name: 'Kỹ thuật viên', role: 'technician', clientId: 'test' },
        'Nhập QC', 'Bản ghi thử từ năm 2018', 'Glucose');
    } finally { t.mock.timers.reset(); }
  });
  const filename = path.join(userDataDir, 'Nhật ký tạm.csv');
  try {
    await page.locator('#bootstrap-username').waitFor();
    const db = new DatabaseSync(path.join(userDataDir, 'qclab.sqlite'));
    t.after(() => db.close());
    const exists = () => !!db.prepare("SELECT 1 FROM activity WHERE detail='Bản ghi thử từ năm 2018'").get();
    await bootstrapAndLogin(page);
    await openPage(page, 'Nhật ký hoạt động');
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Thêm thao tác').click();
    await button('Lưu trữ nhật ký cũ').click();
    await button('Xuất CSV').click();
    await button('Lưu trữ').click();
    await app.evaluate(({ session }, file) => {
      globalThis.fileDone = new Promise(resolve => session.defaultSession.once('will-download', (_event, item) => {
        item.setSavePath(file);
        item.once('done', (_event, state) => resolve(state));
      }));
    }, filename);
    await page.fill('#reauth-password', ADMIN.password);
    await button('Xác thực').click();
    const input = page.locator('#audit-archive-file');
    await input.waitFor();
    assert.equal(await app.evaluate(() => globalThis.fileDone), 'completed');
    const remove = button('Đối chiếu và gỡ 1 dòng');
    assert.ok(await remove.isDisabled());
    await input.setInputFiles({ name: 'Thiếu dòng.csv', mimeType: 'text/csv', buffer: Buffer.from('thử') });
    await remove.click();
    await page.getByRole('alertdialog').getByText('Đã giữ nguyên nhật ký').waitFor();
    assert.ok(exists());
    await button('Đã hiểu').click();
    await input.setInputFiles(filename);
    await remove.click();
    await input.waitFor({ state: 'detached' });
    assert.equal(exists(), false);
    await page.getByText('Chuỗi hash hợp lệ', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
