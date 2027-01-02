// Hồi quy cho tải lại, cấu hình thay đổi và phản hồi chồng nhau ở hai màn chi tiết.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';
import { checkColors, checkRoles } from './ui-roles.mjs';

async function seed(page) {
  return page.evaluate(async () => {
    const api = window.qcApi;
    const must = (result) => { if (!result.ok) throw new Error(JSON.stringify(result.error)); return result.data; };
    const instrument = must(await api.saveInstrument({ data: { name: 'Máy rà soát' } }));
    const assay = must(await api.saveTest({ data: { name: 'Xét nghiệm gốc', instrumentId: instrument.id, unit: 'mmol/L' } }));
    let latest;
    for (const [year, round, z] of [[2025, 'ĐỢT 01', 0.4], [2026, 'ĐỢT 02', 3.4]]) {
      latest = must(await api.importEqaRound({ data: {
        round: { program: 'Chương trình rà soát', provider: 'Trung tâm ngoại kiểm', programCode: 'REVIEW', unitCode: 'E2E',
          year, round, reportCode: `REVIEW-${year}`, reportDate: `${year}-02-20`, assignedLevel: '' },
        rows: [{ ref: 'R', code: 'R', instrument: instrument.name, sample: 'A', unit: 'mmol/L', result: 100 + z,
          assigned: 100, sigmaP: 1, zProvider: z, method: '', peerGroup: '', peer: {} }],
        mappings: [{ code: 'R', instrument: instrument.name, testId: assay.id }], source: 'pdf', sourceName: 'review.pdf',
      } }));
    }
    return { instrument, assay, round: latest.round, resultId: latest.results[0].id };
  });
}

async function rename(page, context, name) {
  await page.evaluate(async ({ context, name }) => {
    const result = await window.qcApi.saveTest({ id: context.assay.id,
      data: { name, instrumentId: context.instrument.id, unit: 'mmol/L' } });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
  }, { context, name });
}

async function failNextRead(app, channel) {
  await app.evaluate(({ ipcMain }, channel) => {
    const handlers = ipcMain._invokeHandlers;
    const original = handlers.get(channel);
    handlers.set(channel, () => {
      handlers.set(channel, original);
      throw new Error('Lỗi đọc để kiểm tra màn chi tiết');
    });
  }, channel);
}

async function navigate(page, query) {
  await page.evaluate((query) => { location.hash = `/eqa?${new URLSearchParams(query)}`; }, query);
}

test('ngoại kiểm: liên kết cũ trên hồ sơ trống kết thúc tải cả danh sách lẫn chuỗi', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await navigate(page, { test: 'xet-nghiem-khong-con' });
    await page.getByText('Không tìm thấy xét nghiệm trên máy đã chọn', { exact: true }).waitFor();
    await page.getByText('Không có xét nghiệm phù hợp', { exact: true }).waitFor();
    assert.equal(await page.locator('.eqa-assay-list').getByText('Đang tải danh sách…').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('ngoại kiểm: đổi tên xét nghiệm cập nhật bảng z, kết quả đang chọn và phân tích chuyên sâu', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const context = await seed(page);
    await openPage(page, 'Phân tích ngoại kiểm');
    const grid = page.getByRole('region', { name: 'Bảng tổng hợp z-score', exact: true });
    const inspector = page.getByRole('region', { name: 'Kết quả đang chọn' });
    await grid.locator('.eqa-cell-button').click();
    await inspector.getByRole('heading', { name: context.assay.name }).waitFor();
    const selected = grid.locator('.eqa-cell-button[aria-pressed=true]');
    await selected.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const ring = await selected.evaluate(el => {
      const s = getComputedStyle(el);
      return { visible: el.matches(':focus-visible'), inset: -parseFloat(s.outlineOffset),
        width: parseFloat(s.outlineWidth), shadow: s.boxShadow };
    });
    assert.ok(ring.visible && ring.width > 0 && ring.inset > ring.width + 2, 'vòng lấy nét cách viền chọn 2 px');
    assert.match(ring.shadow, /inset/);
    await checkColors(page, '.eqa-spark-point.is-rej', { fill: '--chart-point-reject' });
    await page.keyboard.press('Escape');
    await inspector.waitFor({ state: 'detached' });
    await grid.getByRole('button', { name: 'Phân tích chuyên sâu' }).click();
    const assay = page.getByRole('combobox', { name: 'Xét nghiệm và máy' });
    await assay.waitFor();
    const name = 'Xét nghiệm đã cập nhật';
    await rename(page, context, name);
    await grid.getByRole('button', { name, exact: true }).waitFor({ timeout: 10_000 });
    await page.waitForFunction(name => document.querySelector('#eqa-assay')?.value.includes(name), name, { timeout: 10_000 });
    await page.keyboard.press('Escape');
    await assay.waitFor({ state: 'detached' });
    await grid.locator('.eqa-cell-button').click();
    await inspector.getByRole('heading', { name }).waitFor({ timeout: 10_000 });
    assert.equal(await grid.locator('.eqa-cell-button[aria-pressed=true]').innerText(), '3.40');
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('ngoại kiểm: chi tiết xét nghiệm cập nhật cả chuỗi và danh sách, khôi phục được khi đọc lỗi', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const context = await seed(page);
    await openPage(page, 'Phân tích ngoại kiểm');
    await navigate(page, { test: context.assay.id, year: '2026', program: context.round.program_id, machine: context.instrument.id });
    await page.getByRole('heading', { name: 'Diễn biến Xét nghiệm gốc', exact: true }).waitFor();
    await rename(page, context, 'Xét nghiệm đã đổi tên');
    await page.getByRole('heading', { name: 'Diễn biến Xét nghiệm đã đổi tên', exact: true }).waitFor();
    await page.locator('.eqa-series-context').getByText('Máy rà soát', { exact: true }).waitFor();
    const list = page.getByRole('region', { name: 'Danh sách xét nghiệm', exact: true });
    await list.getByText('Xét nghiệm đã đổi tên', { exact: true }).waitFor();
    assert.equal(await list.getByText('Xét nghiệm gốc', { exact: true }).count(), 0, 'chuỗi và danh sách không dùng hai phiên bản tên khác nhau');
    await checkColors(page, '[data-eqa-chart=z] .qc-mark.rej', { 'background-color': '--chart-point-reject' });
    await page.getByRole('button', { name: '% lệch / TEa', exact: true }).click();
    await page.getByText('Chưa có đối chiếu TEa', { exact: true }).waitFor();
    await checkColors(page, '[data-eqa-chart=pct] .eqa-chart-unrated', { 'background-color': '--chart-point-neutral' });
    const canvas = page.locator('[data-eqa-chart] canvas');
    await canvas.focus();
    await page.keyboard.press('End');
    // Chỉ đợt 2026 có mặt, điểm 3,4 nằm giữa trục X. Thang phần trăm từ -4 đến +4.
    assert.equal(await page.locator('.eqa-series-results tbody tr').count(), 1);
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + 66 + (box.width - 100) / 2, box.y + 8 + (4 - 3.4) / 8 * (box.height - 40));
    await page.locator('.qc-chart-tooltip').getByText('Đối chiếu TEa: Chưa khai TEa', { exact: true }).waitFor();

    await failNextRead(app, 'eqa:getInstrumentGrid');
    await rename(page, context, 'Xét nghiệm cập nhật lần hai');
    await list.getByText('Không tải được danh sách', { exact: true }).waitFor();
    await list.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await list.getByText('Xét nghiệm cập nhật lần hai', { exact: true }).waitFor();

    const detailScope = { test: context.assay.id, year: '2026', program: context.round.program_id, machine: context.instrument.id };
    await navigate(page, { ...detailScope, point: context.resultId, round: 'dot-khac' });
    await page.getByText('Mẫu đã chọn không có trong phạm vi hiện tại.', { exact: true }).waitFor();
    assert.ok(await page.getByRole('button', { name: 'Mở đợt báo cáo', exact: true }).isDisabled());
    await navigate(page, { ...detailScope, round: context.round.id, sample: 'A' });
    await page.locator('.eqa-series-results tr.is-selected').waitFor();
    assert.ok(await page.getByRole('button', { name: 'Mở đợt báo cáo', exact: true }).isEnabled());
    await navigate(page, { ...detailScope, point: 'mau-khong-con' });
    await page.getByText('Mẫu đã chọn không có trong phạm vi hiện tại.', { exact: true }).waitFor();
    assert.equal(await page.locator('.eqa-test .eqa-test-link[aria-pressed=true]').count(), 0, 'không tự chọn mẫu khác');
    assert.ok(await page.getByRole('button', { name: 'Mở đợt báo cáo', exact: true }).isDisabled());

    // Giữ lỗi qua cả lượt tải trước và sau khi danh sách kỳ khởi tạo xong.
    await app.evaluate(({ ipcMain }) => {
      const handlers = ipcMain._invokeHandlers;
      ipcMain.__eqaReviewSeries = handlers.get('eqa:getSeries');
      handlers.set('eqa:getSeries', () => { throw new Error('Lỗi đọc chuỗi để kiểm tra tải lại'); });
    });
    await page.reload();
    const main = page.locator('.eqa-analysis-main');
    await main.getByText('Không tải được chuỗi ngoại kiểm', { exact: true }).waitFor();
    await list.getByText('Xét nghiệm cập nhật lần hai', { exact: true }).waitFor();
    await app.evaluate(({ ipcMain }) => { ipcMain._invokeHandlers.set('eqa:getSeries', ipcMain.__eqaReviewSeries); });
    await main.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await page.getByRole('heading', { name: 'Diễn biến Xét nghiệm cập nhật lần hai', exact: true }).waitFor();
    await main.getByRole('region', { name: 'Kết quả từng đợt', exact: true }).getByRole('button', { name: 'Mở đợt báo cáo', exact: true }).first().waitFor();
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('ngoại kiểm: chi tiết kỳ bỏ phản hồi cũ, thử lại đúng khi đọc lỗi và xử lý kỳ không tồn tại', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const context = await seed(page);
    await openPage(page, 'Phân tích ngoại kiểm');
    await app.evaluate(({ ipcMain }) => {
      const handlers = ipcMain._invokeHandlers;
      const original = handlers.get('eqa:getRound');
      const held = { started: false, release: null };
      ipcMain.__eqaReviewHeld = held;
      handlers.set('eqa:getRound', async (...args) => {
        const data = await original(...args);
        if (!held.started) {
          held.started = true;
          await new Promise((resolve) => { held.release = resolve; });
          handlers.set('eqa:getRound', original);
        }
        return data;
      });
    });
    await navigate(page, { id: context.round.id, point: context.resultId });
    await page.getByText('Đang tải đợt ngoại kiểm…', { exact: true }).waitFor();
    await rename(page, context, 'Tên mới khi đang tải kỳ');
    const results = page.locator('.eqa-results-table');
    await results.getByText('Tên mới khi đang tải kỳ', { exact: true }).waitFor();
    await app.evaluate(({ ipcMain }) => { ipcMain.__eqaReviewHeld.release(); });
    await page.waitForTimeout(150);
    assert.equal(await results.getByText('Xét nghiệm gốc', { exact: true }).count(), 0, 'phản hồi cũ không thay dữ liệu đã cập nhật');
    assert.equal(await results.locator(`tr[data-eqa-result="${context.resultId}"].is-selected`).count(), 1);

    await failNextRead(app, 'eqa:getRound');
    await page.reload();
    await page.getByText('Không tải được đợt ngoại kiểm', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await results.getByText('Tên mới khi đang tải kỳ', { exact: true }).waitFor();
    await app.evaluate(({ ipcMain }) => {
      const handlers = ipcMain._invokeHandlers;
      const original = handlers.get('eqa:getRound');
      handlers.set('eqa:getRound', () => { handlers.set('eqa:getRound', original); return null; });
    });
    await page.reload();
    await page.getByText('Không tìm thấy đợt ngoại kiểm', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Về danh sách', exact: true }).click();
    await page.getByRole('region', { name: 'Bảng tổng hợp z-score', exact: true }).waitFor();
    // Một kết quả ngoại kiểm chấp nhận vẫn cần rà soát khi vượt TEa nội bộ.
    const older = await page.evaluate(async () => (await window.qcApi.listEqaRounds()).find((round) => round.year === 2025));
    await app.evaluate(({ ipcMain }) => {
      const handlers = ipcMain._invokeHandlers;
      const original = handlers.get('eqa:getRound');
      handlers.set('eqa:getRound', async (...args) => {
        handlers.set('eqa:getRound', original);
        const view = await original(...args);
        return { ...view, results: view.results.map((row) => ({ ...row, tea_pct: 0.1, within_tea: false })) };
      });
    });
    await navigate(page, { id: older.id });
    await results.getByText('Chấp nhận', { exact: true }).waitFor();
    const filters = page.getByRole('group', { name: 'Lọc kết quả', exact: true });
    await filters.getByRole('button', { name: /^Chấp nhận/ }).click();
    assert.equal(await results.locator('tbody>tr').count(), 1, 'vượt TEa nội bộ không thay đổi xếp loại chính thức');
    await results.getByText('Vượt TEa 0.1%', { exact: true }).waitFor();
    await checkRoles(page, 'eqaRound');
    await results.getByText('Chấp nhận', { exact: true }).waitFor();
    await results.getByRole('button', { name: 'Chi tiết', exact: true }).click();
    const detail = page.getByRole('dialog', { name: 'Chi tiết kết quả ngoại kiểm' });
    await detail.getByText('Vượt TEa 0.1%', { exact: true }).waitFor();
    await detail.getByText('Chấp nhận', { exact: true }).waitFor();
    await detail.getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.locator('.eqa-overview-summary').getByText('1/1 kết quả', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.evaluate(({ ipcMain }) => { ipcMain.__eqaReviewHeld?.release?.(); });
    await app.close();
  }
});

test('Ngoại kiểm hiển thị rõ hai phía TEa, điểm loại không bị mẫu cảnh báo che', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const context = await page.evaluate(async () => {
      const api = window.qcApi;
      const must = r => { if (!r.ok) throw new Error(r.error.message); return r.data; };
      const instrument = must(await api.saveInstrument({ data: { name: 'Máy kiểm tra' } }));
      must(await api.saveTeaRef({ data: {
        analyteId: 'qclab-sodium', name: 'Sodium', unit: 'mmol/L', labValue: 1.5, levelValues: [],
        labSource: 'regulation', reference: 'Tiêu chí kiểm thử', reason: 'Dữ liệu kiểm tra hiển thị kết quả ngoại kiểm',
        effectiveDate: '2026-01-01', approvedDate: '2026-01-01', nextReviewDate: '2027-01-01', preparedBy: 'KTV A', approvedBy: 'Trưởng khoa',
      } }));
      const assay = must(await api.saveTest({ data: { name: 'Sodium (Na)', teaRefKey: 'qclab-sodium',
        operationalTeaSource: 'lab', instrumentId: instrument.id, unit: 'mmol/L' } }));
      let latest;
      for (const [year, values] of [[2025, [1.5]], [2026, [1.501, 3, 2.99]]]) {
        latest = must(await api.importEqaRound({ data: {
          round: { program: 'Chương trình thử', provider: 'Trung tâm ngoại kiểm', programCode: 'CHECK', unitCode: 'E2E',
            year, round: 'ĐỢT ' + year, reportCode: 'CHECK-' + year, reportDate: year + '-02-20', assignedLevel: '' },
          rows: values.map((z, i) => ({ ref: 'R' + i, code: 'R', instrument: instrument.name, sample: ['A', 'B', 'C'][i],
            unit: 'mmol/L', result: 100 + z, assigned: 100, sigmaP: 1, zProvider: z, method: '', peerGroup: '', peer: {} })),
          mappings: [{ code: 'R', instrument: instrument.name, testId: assay.id }], source: 'pdf', sourceName: 'eqa.pdf',
        } }));
      }
      return { test: assay.id, year: '2026', program: latest.round.program_id, machine: instrument.id };
    });
    await openPage(page, 'Phân tích ngoại kiểm');
    const trend = page.locator('.eqa-row-trend').first();
    await trend.waitFor();
    const circles = await trend.locator('circle').evaluateAll(nodes => nodes.map(n => [n.classList[1], n.r.baseVal.value]));
    assert.equal(circles.at(-1)[0], 'is-rej');
    assert.ok(circles.find(c => c[0] === 'is-warn')[1] > circles.at(-1)[1]);
    for (const tone of ['warn', 'rej']) {
      const cell = page.locator('.eqa-zcell.is-' + tone + ' .eqa-cell-button').first();
      await cell.hover();
      assert.ok(await cell.evaluate(el => {
        const style = getComputedStyle(el);
        const probe = document.createElement('span');
        probe.style.boxShadow = 'var(--cell-hover-mark)';
        el.append(probe);
        const expected = getComputedStyle(probe).boxShadow;
        probe.remove();
        return expected !== 'none' && style.boxShadow === expected;
      }));
    }
    await navigate(page, context);
    await page.getByRole('button', { name: '% lệch / TEa', exact: true }).click();
    const canvas = page.locator('[data-eqa-chart=pct] canvas');
    // Mỗi năm có một đợt. Năm 2026 có ba mẫu, A cách tâm nhóm 14 px.
    for (const [year, limit, offset, pair] of [
      ['2026', 4, 14, '1.501% · TEa: 1.500%'],
      ['2025', 2, 0, '1.50% · TEa: 1.50%'],
    ]) {
      if (year !== context.year) await navigate(page, { ...context, year });
      await page.locator('.eqa-series-results .eqa-test-link').filter({ hasText: 'ĐỢT ' + year }).first().waitFor();
      assert.equal(await page.locator('.eqa-series-results tbody tr').count(), year === '2026' ? 3 : 1);
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      const x = 66 + (box.width - 100) / 2 - offset;
      await canvas.hover({ position: { x, y: 8 + (limit - 1.5) / (2 * limit) * (box.height - 40) } });
      await page.locator('.qc-chart-tooltip').getByText('% lệch: ' + pair, { exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
