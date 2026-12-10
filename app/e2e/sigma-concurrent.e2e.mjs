import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, login, openPage, seedOperationalTest, TECH, todayIn, watchErrors } from './helpers.mjs';

test('Sigma: máy trạm không ghi đè kỳ đã đổi khi đang sửa MU hoặc CV', { timeout: 120_000 }, async () => {
  const { app, page, errors, port, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const technician = { ...TECH, role: 'technician' };
    const period = (await todayIn(page)).slice(0, 7);
    await page.evaluate(async ({ testId, period, technician }) => {
      const api = window.qcApi;
      const must = (result) => { if (!result.ok) throw new Error(result.error.message); };
      must(await api.createUser({ data: technician }));
      must(await api.saveSigmaTeaConfig({ testId, source: 'eflm', tea: 10 }));
      must(await api.saveSigmaPeriod({ testId, period, tea: 10, teaSource: 'eflm', createOnly: true, levels: [
        { level: 1, cv: 2, biasEqa: 0.5, uCal: 0.1 },
        { level: 2, cv: 3, biasEqa: 0.7 },
      ] }));
    }, { testId, period, technician });

    const ca = readFileSync(path.join(userDataDir, 'lan-tls', 'ca-cert.pem'), 'utf8');
    const [station] = await Promise.all([
      app.waitForEvent('window'),
      app.evaluate(({ BrowserWindow, session }, { port, ca }) => {
        const { X509Certificate } = process.getBuiltinModule('node:crypto');
        const authority = new X509Certificate(ca);
        const stationSession = session.fromPartition('sigma-concurrent');
        // Mô phỏng máy trạm đã cài đúng chứng chỉ gốc của máy chủ thử nghiệm.
        stationSession.setCertificateVerifyProc((request, callback) => {
          if (request.verificationResult === 'net::OK') return callback(0);
          const leaf = new X509Certificate(request.certificate.data);
          const trusted = request.verificationResult === 'net::ERR_CERT_AUTHORITY_INVALID'
            && leaf.checkIssued(authority) && leaf.verify(authority.publicKey);
          callback(trusted ? 0 : -2);
        });
        const window = new BrowserWindow({ width: 1366, height: 900, webPreferences: { sandbox: true, contextIsolation: true, session: stationSession } });
        void window.loadURL(`https://127.0.0.1:${port}/`);
      }, { port, ca }),
    ]);
    station.setDefaultTimeout(20_000);
    await login(station, technician);
    const stationErrors = watchErrors(station);
    await openPage(page, 'Six Sigma & Sai số');
    await openPage(station, 'Six Sigma & Sai số');

    const cv = page.getByRole('spinbutton', { name: 'CV IQC mức 1', exact: true });
    const stationCv = station.getByRole('spinbutton', { name: 'CV IQC mức 1', exact: true });
    assert.equal(Number(await cv.inputValue()), 2);
    assert.equal(Number(await stationCv.inputValue()), 2);
    await station.locator('summary').filter({ hasText: 'Độ không đảm bảo đo (MU)' }).click();
    const editMu = station.getByRole('row').filter({ has: station.getByRole('cell', { name: 'Mức 1', exact: true }) })
      .getByRole('button', { name: /^(Sửa|Nhập) MU$/ });
    const modal = station.getByRole('dialog', { name: 'Ngân sách độ không đảm bảo đo (MU)', exact: true });
    const apply = modal.getByRole('button', { name: 'Áp dụng ngân sách MU', exact: true });
    const calibration = modal.locator('#mu-ucal');
    await editMu.click();
    assert.match(await modal.getByRole('row', { name: /u\(Rw\)/ }).innerText(), /2\.000/);
    await calibration.fill('0.25');

    await cv.fill('2.5');
    await cv.blur();
    // Máy trạm đã nhận CV mới ở bảng, nhưng hộp thoại vẫn giữ dữ liệu lúc mở.
    await station.waitForFunction(() => Number(document.querySelector('input[aria-label="CV IQC mức 1"]')?.value) === 2.5);
    assert.match(await modal.getByRole('row', { name: /u\(Rw\)/ }).innerText(), /2\.000/);

    const persistedLevel = () => page.evaluate(async ({ testId, period }) => {
      const row = (await window.qcApi.listSigmaPeriods(testId)).find((item) => item.period === period);
      const level = row.levels.find((item) => item.level === 1);
      return { cv: level.cv, uCal: level.uCal };
    }, { testId, period });
    assert.deepEqual(await persistedLevel(), { cv: 2.5, uCal: 0.1 });
    await apply.click();
    // Chờ cả hai kết cục để hồi quy ghi đè báo sai dữ liệu, thay vì chỉ hết thời gian chờ.
    await station.waitForFunction(() => document.querySelector('[role="alertdialog"]') || !document.querySelector('#mu-ucal'));
    assert.deepEqual(await persistedLevel(), { cv: 2.5, uCal: 0.1 }, 'kỳ người trước đã lưu phải giữ nguyên');
    const conflict = station.getByRole('alertdialog');
    assert.match(await conflict.innerText(), /Kỳ Sigma đã thay đổi/);
    await conflict.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
    assert.equal(await calibration.inputValue(), '0.25', 'bản nháp vẫn ở trong hộp thoại');

    await modal.getByRole('button', { name: 'Huỷ', exact: true }).click();
    await modal.waitFor({ state: 'detached' });
    await editMu.click();
    assert.match(await modal.getByRole('row', { name: /u\(Rw\)/ }).innerText(), /2\.500/);
    assert.equal(await calibration.inputValue(), '0.1');
    await calibration.fill('0.25');
    await apply.click();
    await modal.waitFor({ state: 'detached' });
    assert.deepEqual(await persistedLevel(), { cv: 2.5, uCal: 0.25 }, 'thử lại trên kỳ mới giữ kết quả của cả hai người');

    // Máy chính phải nhận ngân sách vừa lưu trước khi bắt đầu lượt sửa CV.
    await page.locator('.sg-mu-summary-table').getByText('0.2500', { exact: true }).waitFor({ state: 'attached' });
    await stationCv.focus();
    await stationCv.fill('4.25');
    await cv.fill('3.25');
    await cv.blur();
    await page.waitForFunction(async ({ testId, period }) => document.querySelector('[role="alertdialog"]')
      || (await window.qcApi.listSigmaPeriods(testId)).find((item) => item.period === period)?.levels.find((item) => item.level === 1)?.cv === 3.25, { testId, period });
    assert.deepEqual(await persistedLevel(), { cv: 3.25, uCal: 0.25 }, 'máy chính lưu trước khi máy trạm rời ô CV');
    await station.locator('.sg-mu-summary-table').getByText('3.2500', { exact: true }).waitFor();
    assert.equal(await stationCv.inputValue(), '4.25', 'lượt tải mới không xoá giá trị đang nhập');
    assert.equal(await stationCv.evaluate((input) => document.activeElement === input), true, 'ô đang sửa giữ focus');

    await stationCv.blur();
    assert.match(await conflict.innerText(), /Kỳ Sigma đã thay đổi/);
    assert.deepEqual(await persistedLevel(), { cv: 3.25, uCal: 0.25 }, 'CV đang nhập từ phiên cũ không ghi đè CV vừa lưu');
    await conflict.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
    assert.equal(Number(await stationCv.inputValue()), 3.25, 'ô CV hiển thị số đã lưu sau khi xử lý xung đột');
    assert.deepEqual(stationErrors, []);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
