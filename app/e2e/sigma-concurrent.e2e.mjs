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
      must(await api.saveSigmaTeaConfig({ testId, expectedVersion: (await api.listTests()).find(row => row.id === testId).tea_version, source: 'eflm', tea: 10, eflmLookupDate: '2025-06-01' }));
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
    const month = period.split('-').reverse().join('/');
    for (const [client, allowed] of [[page, true], [station, false]]) {
      assert.ok(await client.getByLabel('Lọc lịch sử theo tháng', { exact: true }).isVisible());
      assert.ok(await client.getByLabel('Lọc lịch sử theo năm', { exact: true }).isVisible());
      const more = client.locator('.sg-data-head .more-actions-trigger');
      assert.equal(await more.count(), allowed ? 1 : 0, 'Ẩn menu khi không có quyền xoá kỳ');
      if (!allowed) continue;
      await more.click();
      const remove = client.getByRole('button', { name: 'Xoá kỳ ' + month, exact: true });
      await remove.waitFor();
      assert.equal(await client.getByRole('group', { name: 'Tuỳ chọn kỳ Sigma' }).getByRole('button').count(), 1);
      await client.keyboard.press('Escape');
    }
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
    await station.getByRole('button', { name: 'Nhập lại 4.25', exact: true }).waitFor();
    assert.deepEqual(stationErrors, []);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('S07–S08 · giải thích Mean 0 và hiện đúng giới hạn CV cho mức còn lại', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    await page.evaluate(async id => {
      const api = window.qcApi;
      const lot = (await api.listTestLevels(id)).find(row => row.level === 1);
      const tea = await api.saveSigmaTeaConfig({ testId: id, expectedVersion: (await api.listTests()).find(row => row.id === id).tea_version, source: 'eflm', tea: 10, eflmAnalyte: 'Glucose',
        eflmLookupDate: '2026-09-01', eflmRef: 'Nguồn kiểm thử' });
      if (!tea.ok) throw new Error(tea.error.message);
      const result = await api.saveTestLevel({ testId: id, data: { level: 1, qcLotId: lot.qc_lot_id, mean: 0, sd: 0.2 } });
      if (!result.ok) throw new Error(result.error.message);
    }, testId);
    await openPage(page, 'Six Sigma & Sai số');
    await page.getByRole('button', { name: '+ Thêm kỳ', exact: true }).click();
    await page.getByRole('button', { name: 'Thêm kỳ', exact: true }).click();
    await page.locator('.sg-level-sigma').filter({ hasText: 'Mean mục tiêu bằng 0' }).waitFor();
    assert.equal(await page.getByRole('spinbutton', { name: 'CV IQC mức 1', exact: true }).isDisabled(), true);
    await page.getByRole('spinbutton', { name: 'CV IQC mức 2', exact: true }).fill('1.5');
    const bias = page.getByRole('spinbutton', { name: 'Bias EQA mức 2', exact: true });
    await bias.fill('4.01');
    await bias.blur();
    await page.getByText(/giảm CV ≤ 1\.4975%/).first().waitFor();
    const [first, second] = await page.evaluate(async id => (await window.qcApi.listSigmaPeriods(id))[0].levels, testId);
    assert.equal(first.sigma, null);
    assert.equal(first.targetMean, 0);
    assert.ok(Math.abs(second.sigma.sigma - 3.993333333333333) < 1e-12);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('S03–S04: lưu nối tiếp CV rồi Bias, thấy trước mức nạp và mức giữ nguyên', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const date = await todayIn(page);
    await page.evaluate(async ({ testId, date }) => {
      const api = window.qcApi;
      const must = result => { if (!result.ok) throw new Error(result.error.message); };
      must(await api.saveSigmaTeaConfig({ testId, expectedVersion: (await api.listTests()).find(row => row.id === testId).tea_version, source: 'eflm', tea: 10, eflmLookupDate: '2025-06-01' }));
      must(await api.saveSigmaPeriod({ testId, period: date.slice(0, 7), tea: 10, teaSource: 'eflm',
        levels: [1, 2].map(level => ({ level, targetMean: level === 1 ? 5 : 15, cv: 2, biasEqa: .5 })) }));
      must(await api.addPoint({ data: { testId, level: 1, date, runId: '1', val: 5 } }));
      for (let i = 1; i <= 5; i++) {
        must(await api.addPoint({ data: { testId, level: 2, date, runId: String(i), val: i % 2 ? 15.1 : 14.9 } }));
      }
    }, { testId, date });
    await openPage(page, 'Six Sigma & Sai số');
    const cv = page.getByLabel('CV IQC mức 1', { exact: true });
    const bias = page.getByLabel('Bias EQA mức 1', { exact: true });
    await cv.fill('2.5');
    await bias.click();
    await page.waitForFunction(() => Number(document.querySelector('input[aria-label="CV IQC mức 1"]')?.value) === 2.5);
    await bias.fill('1.5');
    await bias.blur();
    await page.waitForFunction(() => document.querySelector('[role="alertdialog"]')
      || Number(document.querySelector('input[aria-label="Bias EQA mức 1"]')?.value) === 1.5);
    const read = () => page.evaluate(async id => (await window.qcApi.listSigmaPeriods(id))[0].levels, testId);
    const [saved] = await read();
    assert.equal(saved.cv, 2.5);
    assert.equal(saved.biasEqa, 1.5);
    assert.equal(saved.sigma.sigma, 3.4);
    await page.getByRole('button', { name: 'Nạp lô', exact: true }).first().click();
    const modal = page.getByRole('dialog', { name: /Chọn dữ liệu CV IQC theo lô/ });
    assert.equal(await modal.getByRole('radio', { name: 'Giữ nguyên' }).first().isChecked(), true, 'CV nhập tay mặc định được giữ');
    assert.equal(await modal.locator('input[name="cohort-1"]').nth(1).isDisabled(), true);
    const offsets = await modal.getByRole('radio').evaluateAll(radios => {
      const centerY = element => {
        const box = element.getBoundingClientRect();
        return box.top + box.height / 2;
      };
      return radios.map(radio => Math.abs(centerY(radio) - centerY(radio.closest('label'))));
    });
    assert.ok(offsets.length >= 2 && offsets.every(offset => offset <= 0.5), `Nút chọn lệch tâm nhãn lô (px): ${offsets}`);
    assert.match(await modal.innerText(), /ít nhất 2 điểm/);
    assert.match(await modal.innerText(), /Chưa chọn lô nào để nạp CV/);
    assert.equal(await modal.getByRole('button', { name: 'Dùng dữ liệu đã chọn' }).isDisabled(), true);
    await modal.getByRole('radio', { name: 'Lô E2E-2A' }).check();
    assert.match(await modal.innerText(), /Nạp CV cho Mức 2.*Giữ nguyên Mức 1/);
    await modal.getByRole('button', { name: 'Dùng dữ liệu đã chọn' }).click();
    const confirm = page.getByRole('dialog', { name: 'Xác nhận rà soát IQC' });
    assert.match(await confirm.innerText(), /Nạp CV cho Mức 2.*Giữ nguyên Mức 1/);
    await confirm.getByRole('button', { name: 'Xác nhận và dùng dữ liệu' }).click();
    await page.waitForFunction(() => document.querySelector('[role="alertdialog"]') || !document.querySelector('.sg-cohort-table'));
    assert.deepEqual(await page.getByRole('alertdialog').allInnerTexts(), []);
    await modal.waitFor({ state: 'detached' });
    const [kept, adopted] = await read();
    assert.equal(kept.cv, 2.5);
    assert.equal(kept.cvSource, 'manual');
    assert.equal(adopted.cvSource, 'iqc-cohort');
    assert.equal(adopted.cohortN, 5);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
