import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bootstrapAndLogin, countIpcCalls, launchApp, openPage } from './helpers.mjs';

test('TEa tham chiếu: chỉ ghi khi sửa số, bỏ trạng thái sửa giả và khôi phục đúng ô nhập', { timeout: 60_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    // Bảng TEa có chiều rộng tối thiểu; kiểm thao tác nhập ở kích thước desktop cố định.
    await page.setViewportSize({ width: 1440, height: 900 });
    await bootstrapAndLogin(page);
    // Tái hiện bản ghi mặc định bị lưu thành ghi đè ở bản lỗi, chỉ trong CSDL tạm của bài kiểm thử.
    const db = new DatabaseSync(path.join(userDataDir, 'qclab.sqlite'));
    try {
      db.prepare('INSERT INTO tea_refs(id,analyte_id,name,clia,ricos) VALUES(?,?,?,?,?)')
        .run('legacy-albumin', 'qclab-albumin', 'Albumin', 8, 4.07);
    } finally { db.close(); }
    const calls = await countIpcCalls(app, ['config:setTeaRefValue']);
    await openPage(page, 'Cấu hình chung');
    await page.getByRole('button', { name: /^Bảng TEa tham chiếu/ }).click();
    const search = page.getByRole('textbox', { name: 'Tìm trong bảng TEa tham chiếu', exact: true });
    await search.fill('Albumin');
    const row = page.locator('.tea-ref-table tbody tr').filter({ hasText: 'Albumin (ALB)' });
    await row.getByText('Mặc định', { exact: true }).waitFor();
    assert.equal(await row.getByRole('button', { name: 'Khôi phục', exact: true }).count(), 0);
    const clia = row.getByRole('spinbutton', { name: 'TEa CLIA % cho Albumin (ALB)', exact: true });
    const ricos = row.getByRole('spinbutton', { name: 'TEa Ricos % cho Albumin (ALB)', exact: true });
    await clia.click();
    await ricos.click();
    await search.click();
    await ricos.fill('4.0700');
    await search.click();
    assert.equal((await calls.read())['config:setTeaRefValue'], 0);
    await row.getByText('Mặc định', { exact: true }).waitFor();
    await ricos.fill('5.07');
    await search.click();
    await row.getByText('Đã sửa', { exact: true }).waitFor();
    assert.equal((await calls.read())['config:setTeaRefValue'], 1);
    await ricos.click();
    await search.click();
    assert.equal((await calls.read())['config:setTeaRefValue'], 1);
    await row.getByRole('button', { name: 'Khôi phục', exact: true }).click();
    await row.getByText('Mặc định', { exact: true }).waitFor();
    assert.equal(await ricos.inputValue(), '4.07');
    assert.equal(await clia.inputValue(), '8');
    await search.fill('Alanine aminotransferase');
    const fresh = page.locator('.tea-ref-table tbody tr').filter({ hasText: 'Alanine aminotransferase (ALT)' });
    await fresh.getByRole('spinbutton').first().click();
    await fresh.getByRole('spinbutton').last().click();
    await search.click();
    assert.equal((await calls.read())['config:setTeaRefValue'], 1);
    await fresh.getByText('Mặc định', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } catch (error) {
    await page.screenshot({ path: path.join(userDataDir, 'tea-ref-inline-failed.png') });
    console.log(`Ảnh kiểm tra khi lỗi: ${userDataDir}`);
    throw error;
  } finally { await app.close(); }
});
