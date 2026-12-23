// Đăng nhập thật trên CSDL tạm, bao gồm đổi mật khẩu ở lần đầu của kỹ thuật viên.
import assert from 'node:assert/strict';
import { checkColors, checkDialogWidth } from './ui-roles.mjs';
import test from 'node:test';
import { mkdirSync } from 'node:fs';
import { ADMIN, bootstrapAndLogin, launchApp, login } from './helpers.mjs';

test('nhắc hạn ngoại kiểm khi đăng nhập theo tài khoản và điều hướng đúng lịch', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  const folder = '.cache/eqa-reminders';
  mkdirSync(folder, { recursive: true });
  const tech = { username: 'ktv_an', password: 'mat-khau-lich-123' };
  const dialog = page.getByRole('dialog', { name: 'Nhắc hạn nộp kết quả ngoại kiểm' });
  const signIn = async user => {
    await page.getByRole('button', { name: 'Đăng xuất' }).first().click();
    await login(page, user);
  };
  try {
    await bootstrapAndLogin(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    const seed = await page.evaluate(async credentials => {
      const api = window.qcApi;
      const must = result => { if (!result.ok) throw new Error(result.error.message); return result.data; };
      const person = must(await api.createUser({ data: { ...credentials, name: 'Nguyễn An', role: 'technician', pagePerms: ['eqa'] } }));
      const machines = [];
      for (const name of ['AU480', 'DxC 700 AU', 'EasyLyte Expand', 'XN-1000']) {
        machines.push(must(await api.saveInstrument({ data: { name } })).id);
      }
      const now = new Date();
      const add = async (sampleType, round, days, instrumentIds, assigneeId = '') => {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
        const dueDate = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
        return must(await api.saveEqaSchedule({ data: {
          programName: 'Ngoại kiểm ' + sampleType.toLowerCase(), year: d.getFullYear(), sampleType,
          round, dueDate, instrumentIds, assigneeId,
        } }));
      };
      const late = await add('Sinh hóa', 'ĐỢT 11', -1, machines.slice(0, 2), person.id);
      must(await api.markEqaSubmitted({ data: { id: late.id, instrumentIds: [machines[0]] } }));
      await add('Điện giải', 'W'.repeat(57) + '12', 0, [machines[2]]);
      await add('Huyết học', 'ĐỢT 12', 3, [machines[3]], person.id);
      await add('Đông máu', 'ĐỢT 12', 4, [], person.id);
      const done = await add('Nước tiểu', 'ĐỢT 12', -2, [], person.id);
      must(await api.markEqaSubmitted({ data: { id: done.id, submitted: true } }));
      return { late: late.id, machines: machines.slice(0, 2) };
    }, tech);
    await signIn(ADMIN);
    await dialog.waitFor();
    assert.deepEqual(await dialog.locator('tbody .tag').allTextContents(), ['Quá 1 ngày', 'Hôm nay', 'Còn 3 ngày']);
    assert.doesNotMatch(await dialog.innerText(), /AU480|Đông máu|Nước tiểu/);
    await dialog.getByText('Chưa nộp · DxC 700 AU').waitFor();
    for (const width of [480, 1366]) {
      await page.setViewportSize({ width, height: 768 });
      await checkDialogWidth(dialog);
      await checkDialogWidth(dialog.locator('.eqa-reminder-list'));
    }
    await page.mouse.move(0, 0);
    await checkColors(page, '.tag.warn[data-due=soon]', { 'background-color': '--due-soon-bg' });
    await checkColors(page, '.tag.warn[data-due=today]', { 'background-color': '--due-today-bg' });
    await dialog.screenshot({ path: folder + '/reminders.png' });
    await dialog.getByRole('button', { name: 'Mở lịch ngoại kiểm' }).click();
    await page.locator('.eqa-schedule-task').filter({ hasText: 'Ngoại kiểm sinh hóa' }).waitFor();
    assert.ok(page.url().includes('schedule=' + seed.late));
    await signIn(ADMIN);
    await page.locator('.eqa-schedule-main, .dash-list').first().waitFor();
    assert.equal(await dialog.count(), 0);
    await signIn(tech);
    await dialog.waitFor();
    assert.deepEqual(await dialog.locator('tbody .tag').allTextContents(), ['Quá 1 ngày', 'Còn 3 ngày']);
    const result = await page.evaluate(({late, machines}) => window.qcApi.markEqaSubmitted({ data: { id: late, instrumentIds: machines } }), seed);
    assert.ok(result.ok);
    await dialog.getByText('Quá 1 ngày').waitFor({ state: 'detached' });
    await dialog.getByRole('button', { name: 'Đóng', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  } catch (error) {
    await page.screenshot({ path: folder + '/failure.png' });
    throw error;
  } finally { await app.close(); }
});
