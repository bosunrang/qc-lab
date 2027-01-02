import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage, todayIn } from './helpers.mjs';

async function assertFixedWorkspace(page) {
  const layout = await page.locator('.eqa-corrective-list').evaluate(list => {
    const main = list.closest('main');
    const table = list.querySelector('.eqa-results-scroll');
    return {
      outer: main.scrollHeight - main.clientHeight,
      gutter: parseFloat(getComputedStyle(main).paddingBottom),
      bottom: main.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom,
      rowSpace: table && table.clientHeight - table.querySelector('thead').offsetHeight,
      freeWidth: list.parentElement.clientWidth - list.offsetWidth,
    };
  });
  assert.ok(layout.outer <= 1, 'không tạo thanh cuộn dọc ngoài bảng và căn cứ');
  assert.ok(Math.abs(layout.bottom - layout.gutter) <= 1, 'bảng tận dụng hết chiều cao còn lại');
  assert.ok(Math.abs(layout.freeWidth) <= 1, 'bảng luôn chiếm trọn chiều rộng');
  if (layout.rowSpace !== null) assert.ok(layout.rowSpace >= 58, 'có chỗ đọc dữ liệu dưới hàng tiêu đề');
}

async function expandEvidence(evidence) {
  const sections = evidence.locator('.eqa-evidence-disclosures > details');
  await sections.first().waitFor();
  for (const section of await sections.all()) {
    if (!await section.evaluate(el => el.open)) await section.locator('summary').click();
  }
}

async function assertEvidenceDrawer(page) {
  const drawer = page.locator('.eqa-corrective-inspector');
  await page.waitForFunction(() => {
    const rect = document.querySelector('.eqa-corrective-inspector')?.getBoundingClientRect();
    return rect && Math.abs(rect.right - innerWidth) < 0.01;
  });
  const { width, height } = page.viewportSize();
  const drawerWidth = Math.min(500, width);
  assert.deepEqual(await drawer.boundingBox(), { x: width - drawerWidth, y: 0, width: drawerWidth, height });
  const footer = await drawer.locator('.modal-f').boundingBox();
  const create = await drawer.locator('.modal-f .btn.teal').boundingBox();
  assert.equal(footer.y + footer.height, height, 'chân ngăn sát mép dưới cửa sổ');
  assert.equal(create.height, 36);
  assert.ok(create.x > footer.x + footer.width / 2, 'nút lập hồ sơ nằm bên phải');
  assert.ok(await drawer.locator('.modal-b').evaluate(el => el.clientHeight > 0 && el.scrollWidth <= el.clientWidth + 1));
}

test('khắc phục ngoại kiểm: hàng chờ, phạm vi máy, lập NCE và quay lại hồ sơ đã liên kết', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1680, height: 1000 });
    await bootstrapAndLogin(page);
    await openPage(page, 'Phân tích ngoại kiểm');
    await page.getByRole('button', { name: 'Khắc phục', exact: true }).click();
    await page.getByText('Chưa có kết quả cần khắc phục', { exact: true }).waitFor();
    assert.equal(await page.locator('.eqa-corrective .nce-summary-card').count(), 0);
    const footer = page.getByRole('navigation', { name: 'Phân trang khắc phục ngoại kiểm' });
    assert.equal(await footer.getByRole('status').innerText(), '0–0 / 0 kết quả');
    assert.ok(await footer.getByRole('button', { name: 'Trang trước' }).isDisabled());
    assert.ok(await footer.getByRole('button', { name: 'Trang sau' }).isDisabled());
    await assertFixedWorkspace(page);
    const today = await todayIn(page);
    const seed = await page.evaluate(async (date) => {
      const api = window.qcApi;
      const must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const user = await api.currentUser();
      const a = must(await api.saveInstrument({ data: { name: 'DxC 700' } }));
      const b = must(await api.saveInstrument({ data: { name: 'Máy điện giải' } }));
      const assays = [];
      for (const [name, machine] of [['Glucose', a], ['Urê', a], ['Calcium', b]]) assays.push(must(await api.saveTest({ data: { name, instrumentId: machine.id } })));
      const input = { round: { program: 'Chương trình sinh hoá', provider: 'TTKCXN', programCode: 'BC', unitCode: '100', year: Number(date.slice(0, 4)), round: 'ĐỢT 01', reportDate: date, reportCode: 'EQA-01' }, source: 'pdf',
        rows: assays.map((t, i) => ({ code: t.name, instrument: i === 2 ? b.name : a.name, sample: 'M1', unit: 'mmol/L', result: i === 0 ? 8.5 : i === 1 ? 5.5 : 7.5, assigned: 5, sigmaP: 1, zProvider: i === 0 ? 3.5 : i === 1 ? 0.5 : 2.5,
          method: 'Phương pháp kiểm thử', peerGroup: 'Nhóm máy kiểm thử', peer: { all: { n: 120, mean: 5, sd: 1, cv: 20 }, method: { n: 90, mean: 5, sd: 1, cv: 20 }, instrument: { n: 80, mean: 5, sd: 1, cv: 20 } } })),
        mappings: assays.map((t, i) => ({ code: t.name, instrument: i === 2 ? b.name : a.name, testId: t.id })) };
      const imported = must(await api.importEqaRound({ data: input }));
      return { a, b, assays, input, user, imported };
    }, today);
    const root = page.locator('.eqa-corrective');
    const list = root.getByRole('region', { name: 'Danh sách khắc phục ngoại kiểm' });
    await list.getByRole('button', { name: 'Glucose', exact: true }).waitFor();
    assert.equal(await list.locator('tbody tr').count(), 2);
    assert.equal(await page.locator('.eqa-corrective-inspector').count(), 0);
    const status = list.getByLabel('Trạng thái khắc phục');
    await status.selectOption('required');
    assert.deepEqual(await list.locator('tbody tr td:first-child button').allTextContents(), ['Glucose']);
    await status.selectOption('warning');
    assert.deepEqual(await list.locator('tbody tr td:first-child button').allTextContents(), ['Calcium']);
    await status.selectOption('pending');
    assert.equal(await footer.getByRole('status').innerText(), '1–2 / 2 kết quả');
    const fullWidth = (await list.boundingBox()).width;
    await assertFixedWorkspace(page);
    await page.screenshot({ path: path.join(userDataDir, 'eqa-corrective-full-width.png'), fullPage: true });
    assert.equal(await list.getByRole('button', { name: 'Urê', exact: true }).count(), 0);
    await page.selectOption('#eqa-fix-machine', seed.b.id);
    await list.getByRole('button', { name: 'Calcium', exact: true }).waitFor();
    assert.equal(await list.locator('tbody tr').count(), 1);
    await assertFixedWorkspace(page);
    await page.selectOption('#eqa-fix-machine', '');
    const showEvidence = list.locator('tbody tr', { hasText: 'Glucose' }).getByRole('button', { name: 'Xem căn cứ', exact: true });
    await showEvidence.click();
    const evidence = page.getByRole('region', { name: 'Căn cứ khắc phục ngoại kiểm', exact: true });
    const create = evidence.getByRole('button', { name: 'Lập hồ sơ', exact: true });
    const close = evidence.getByRole('button', { name: 'Đóng căn cứ điều tra', exact: true });
    await evidence.getByRole('heading', { name: 'Glucose', exact: true }).waitFor();
    await assertEvidenceDrawer(page);
    assert.equal((await list.boundingBox()).width, fullWidth);
    assert.equal(await evidence.locator('details[open] summary').innerText(), 'Số liệu báo cáo');
    assert.equal(await evidence.locator('.modal-h button').count(), 1);
    assert.equal(await root.getByRole('separator').count(), 0);
    await close.click();
    await evidence.waitFor({ state: 'detached' });
    assert.ok(await showEvidence.evaluate(el => el === document.activeElement));
    await showEvidence.press('Enter');
    const calcium = list.getByRole('button', { name: 'Calcium', exact: true });
    await evidence.getByRole('heading', { name: 'Glucose', exact: true }).waitFor();
    assert.ok(await evidence.locator('.modal-b').evaluate(el => el === document.activeElement));
    await calcium.click();
    await evidence.getByRole('heading', { name: 'Calcium', exact: true }).waitFor();
    assert.equal(await showEvidence.getAttribute('aria-expanded'), 'false');
    assert.equal(await calcium.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    await evidence.waitFor({ state: 'detached' });
    assert.ok(await calcium.evaluate(el => el === document.activeElement));
    await list.locator('tbody tr', { hasText: 'Glucose' }).locator('td').nth(1).click();
    await evidence.getByRole('heading', { name: 'Glucose', exact: true }).waitFor();
    await list.locator('h2').click();
    await evidence.waitFor({ state: 'detached' });
    await showEvidence.click();
    await evidence.getByRole('heading', { name: 'Glucose', exact: true }).waitFor();
    assert.match(await evidence.innerText(), /Bắt buộc điều tra/);
    const iqcDetails = evidence.locator('details').filter({ hasText: /^Nội kiểm/ });
    await iqcDetails.locator(':scope > summary').click();
    assert.match(await evidence.innerText(), /Chưa có dữ liệu nội kiểm/);
    const runDate = evidence.getByRole('textbox', { name: 'Ngày chạy mẫu' });
    await runDate.focus();
    await runDate.press('Tab');
    await page.evaluate(async ({ programId, machine, date }) => {
      const result = await window.qcApi.saveEqaSchedule({ data: {
        programId, instrumentIds: [machine], year: Number(date.slice(0, 4)), round: 'ĐỢT 01',
        sampleType: 'Sinh hóa', runDate: date, dueDate: date,
      } });
      if (!result.ok) throw new Error(result.error.message);
    }, { programId: seed.imported.round.program_id, machine: seed.a.id, date: today });
    await page.waitForFunction(date => document.querySelector('.eqa-corrective-inspector .native-date')?.value === date, today);
    assert.equal(await runDate.inputValue(), today.split('-').reverse().join('/'), 'rời ô không sửa vẫn nhận ngày mới từ lịch');
    await runDate.fill('31/02/2026');
    await runDate.press('Tab');
    assert.ok(await create.isDisabled(), 'không dùng dữ liệu cũ khi ô ngày không hợp lệ');
    await runDate.fill('31/12/2099');
    await runDate.press('Tab');
    await evidence.getByText(/sau hôm nay/).waitFor();
    assert.ok(await create.isDisabled());
    await runDate.fill(today);
    await runDate.press('Tab');
    await iqcDetails.locator('summary').click();
    await iqcDetails.getByText('Chưa có dữ liệu nội kiểm để đối chiếu.').waitFor();
    assert.ok(await create.isEnabled(), 'có thể sửa ngày và tải lại ngay trong ngăn');
    await iqcDetails.locator('.datepick').click();
    await page.locator('#vnDatePicker').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#vnDatePicker').waitFor({ state: 'hidden' });
    assert.ok(await evidence.isVisible(), 'Esc chỉ đóng lịch chọn ngày');
    await create.click();
    const preview = page.getByRole('dialog', { name: 'Lập hồ sơ ngoại kiểm', exact: true });
    await preview.locator('.nce-create-summary', { hasText: 'Glucose' }).waitFor();
    await preview.getByRole('button', { name: 'Huỷ', exact: true }).click();
    await preview.waitFor({ state: 'hidden' });
    assert.ok(await evidence.isVisible(), 'huỷ lập hồ sơ vẫn giữ căn cứ đang xem');
    await iqcDetails.locator(':scope > summary').click();
    for (const [width, height] of [[1680, 1000], [1280, 720], [1024, 660], [820, 800]]) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(250);
      await assertFixedWorkspace(page);
      assert.equal(await root.evaluate(el => el.scrollWidth > el.clientWidth + 1), false, `không tràn ở ${width}px`);
      await assertEvidenceDrawer(page);
    }
    await page.setViewportSize({ width: 1680, height: 1000 }); await page.waitForTimeout(250);
    await expandEvidence(evidence);
    const evidenceBody = evidence.getByRole('region', { name: 'Nội dung căn cứ điều tra', exact: true });
    await evidenceBody.evaluate(el => { el.scrollTop = 0; });
    assert.ok(await evidenceBody.evaluate(el => el.scrollHeight > el.clientHeight), 'chi tiết dài cuộn trong phần thân');
    const headerBefore = await evidence.locator('.modal-h').boundingBox();
    const mainScroll = await page.locator('main').evaluate(el => el.scrollTop);
    await evidenceBody.hover();
    await page.mouse.wheel(0, 1200);
    await page.waitForFunction(() => document.querySelector('.eqa-corrective-inspector > .modal-b').scrollTop > 0);
    await page.mouse.wheel(0, 1200);
    assert.ok(Math.abs((await evidence.locator('.modal-h').boundingBox()).y - headerBefore.y) < 1, 'cuộn nội dung giữ nguyên header');
    assert.equal(await page.locator('main').evaluate(el => el.scrollTop), mainScroll, 'không cuộn lây sang trang');
    assert.ok(await create.isVisible());
    await assertEvidenceDrawer(page);
    await page.setViewportSize({ width: 1680, height: 760 });
    await assertEvidenceDrawer(page);
    assert.ok(await evidenceBody.evaluate(el => el.clientHeight > 0));
    await page.screenshot({ path: path.join(userDataDir, 'eqa-corrective-fixed-header.png'), fullPage: true });
    await page.setViewportSize({ width: 1680, height: 1000 });
    await page.screenshot({ path: path.join(userDataDir, 'eqa-corrective-queue.png'), fullPage: true });
    await evidence.getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Lập hồ sơ ngoại kiểm', exact: true });
    await dialog.locator('.nce-create-summary', { hasText: 'Glucose' }).waitFor();
    assert.equal(await dialog.locator('#nceEqaRunDate').getAttribute('aria-required'), 'true');
    await page.waitForFunction(() => document.querySelector('#nceDue')?.value);
    const expectedDue = await dialog.locator('#nceDue').inputValue();
    await dialog.locator('#nceEqaRunDate').fill(today); await dialog.locator('#nceEqaRunDate').press('Tab');
    const expectedEvidence = await page.evaluate(({ id, date }) => window.qcApi.getEqaCorrectiveEvidence({ resultId: id, runDate: date }), { id: seed.imported.results.find(r => r.test_name === 'Glucose').id, date: today });
    await dialog.locator('#nceCorrection').fill('Đã đối chiếu báo cáo gốc và giữ các kết quả liên quan để rà soát.');
    await dialog.getByRole('radio', { name: 'Không cần', exact: true }).check();
    await dialog.locator('#nceOwner').selectOption(seed.user.id);
    await dialog.getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' }).waitFor();
    const created = await page.evaluate(async () => (await window.qcApi.listNce()).find(r => r.source === 'eqa'));
    assert(created.eqa_result_id); assert.equal(created.tier, 'capa');
    assert.equal(expectedDue, created.due_date.split('-').reverse().join('/'), 'hạn dự kiến trùng hạn CAPA thực lưu');
    const savedDossier = await page.evaluate(id => window.qcApi.getNce(id), created.id);
    const withoutCaptureTime = ({ captured_at, ...rest }) => rest;
    assert.deepEqual(withoutCaptureTime(JSON.parse(savedDossier.record.eqa_snapshot_json)), withoutCaptureTime(expectedEvidence));
    const context = page.getByRole('region', { name: 'Căn cứ hồ sơ ngoại kiểm', exact: true });
    await context.locator('details').first().locator(':scope > summary').click();
    assert.match(await context.innerText(), /Glucose|3.50/);
    for (const summary of await context.locator('.eqa-evidence-disclosures > details > summary').all()) await summary.click();
    assert.match(await context.innerText(), /Phương pháp kiểm thử/);
    assert.match(await context.innerText(), /Nhóm máy kiểm thử/);
    assert.match(await context.innerText(), /EQA-01/);
    assert.equal(await context.getByRole('table', { name: 'Thống kê nhóm so sánh', exact: true }).locator('tbody tr').count(), 5);
    assert.equal(await context.getByRole('table', { name: 'Kết quả ngoại kiểm liên quan', exact: true }).locator('tbody tr').count(), 2);
    assert.match(await context.innerText(), /Chưa có dữ liệu nội kiểm/);
    const nav = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
    await page.setViewportSize({ width: 1050, height: 768 });
    const stepPicker = nav.getByRole('combobox', { name: 'Chọn bước xử lý hồ sơ' });
    assert.equal(await stepPicker.locator('option').count(), 6);
    assert.equal(await stepPicker.locator('option[value="technical"]').count(), 0);
    await stepPicker.selectOption('release');
    await page.getByRole('button', { name: 'Phạm vi quyết định' }).click();
    assert.match(await page.locator('.nce-release-intro:visible').innerText(), /Ngoại kiểm phản ánh lần chạy mẫu đã qua/);
    assert.equal(await page.locator('.nce-incident-context').innerText(), expectedEvidence.result.instrument_name);
    await stepPicker.selectOption('check');
    assert.match(await stepPicker.locator('option:checked').innerText(), /Bước 2\/6 · Rà soát & phân loại nguyên nhân/);
    await page.setViewportSize({ width: 1680, height: 1000 });
    await nav.getByRole('button', { name: /Rà soát & phân loại nguyên nhân/, pressed: true }).waitFor();
    const checks = page.getByRole('region', { name: 'Rà soát nguyên nhân ngoại kiểm', exact: true });
    await checks.getByRole('button', { name: 'Sửa', exact: true }).click();
    assert.equal(await checks.getByRole('button', { name: 'Nguyên nhân gốc', exact: true }).count(), 11);
    assert.equal(await checks.getByRole('button', { name: /Đánh dấu.*Đạt/ }).count(), 0);
    await checks.getByRole('button', { name: 'Nghi ngờ', exact: true }).first().click();
    assert.match(await checks.locator('.nce-checklist-summary').innerText(), /Thiếu bằng chứng 1/);
    await checks.locator('textarea').first().fill('Đã gửi yêu cầu đối chiếu đánh giá cho nhà cung cấp.');
    await checks.getByRole('button', { name: 'Lưu', exact: true }).click();
    await page.screenshot({ path: path.join(userDataDir, 'eqa-corrective-dossier.png'), fullPage: true });
    await page.getByRole('button', { name: 'Về danh sách', exact: true }).click();
    await list.getByText(created.nce_id, { exact: true }).waitFor();
    assert.equal(await list.locator('tbody tr').count(), 2);
    await page.evaluate(async ({ input }) => {
      const changed = await window.qcApi.importEqaRound({ data: { ...input, replaceReason: 'Trung tâm phát hành báo cáo thay thế.', rows: input.rows.map((r, i) => i ? r : { ...r, result: 9, zProvider: 4 }) } });
      if (!changed.ok) throw new Error(changed.error.message);
    }, seed);
    await list.getByText(/Nguồn đã thay đổi/).waitFor();
    assert.equal(await list.locator('tbody tr').count(), 3);
    const archived = list.locator('tbody tr', { hasText: created.nce_id });
    await archived.getByRole('button', { name: 'Glucose', exact: true }).click();
    await evidence.getByText(/Báo cáo nguồn đã thay đổi/).waitFor();
    assert.equal(await create.count(), 0, 'không cho lập thêm hồ sơ cho căn cứ đã lưu');
    await close.click();
    await archived.getByRole('button', { name: 'Mở hồ sơ', exact: true }).click();
    const after = await page.evaluate(async id => window.qcApi.getNce(id), created.id);
    assert.equal(JSON.parse(after.record.eqa_snapshot_json).result.result, 8.5);
    assert.equal(await page.getByRole('button', { name: 'Khắc phục', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
    console.log(`Ảnh kiểm tra Khắc phục ngoại kiểm: ${userDataDir}`);
  } finally { await app.close(); }
});

test('khắc phục ngoại kiểm: bảng hồ sơ cuộn riêng, giữ header và bộ lọc', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1680, height: 900 });
    await bootstrapAndLogin(page);
    const date = await todayIn(page);
    await page.evaluate(async date => {
      const api = window.qcApi, must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const machine = must(await api.saveInstrument({ data: { name: 'Máy kiểm tra cuộn' } }));
      const assays = [];
      for (let i = 1; i <= 24; i++) assays.push(must(await api.saveTest({ data: { name: `Xét nghiệm ${String(i).padStart(2, '0')}`, instrumentId: machine.id } })));
      must(await api.importEqaRound({ data: { source: 'pdf', round: { program: 'Chương trình kiểm tra cuộn', provider: 'Mô phỏng', programCode: 'SCROLL', unitCode: '99999', year: Number(date.slice(0, 4)), round: 'ĐỢT 11', reportDate: date },
        rows: assays.map(t => ({ code: t.name, instrument: machine.name, sample: '11-01', unit: 'mmol/L', assigned: 5, sigmaP: 1, result: 8.5, zProvider: 3.5, peer: {} })),
        mappings: assays.map(t => ({ code: t.name, instrument: machine.name, testId: t.id })) } }));
    }, date);
    await openPage(page, 'Phân tích ngoại kiểm');
    await page.getByRole('button', { name: 'Khắc phục', exact: true }).click();
    const list = page.getByRole('region', { name: 'Danh sách khắc phục ngoại kiểm', exact: true });
    await list.getByRole('button', { name: 'Xét nghiệm 01', exact: true }).waitFor();
    const scroll = list.getByRole('region', { name: 'Vùng cuộn hồ sơ khắc phục', exact: true });
    await assertFixedWorkspace(page);
    const footer = list.getByRole('navigation', { name: 'Phân trang khắc phục ngoại kiểm' });
    const next = footer.getByRole('button', { name: 'Trang sau' });
    const prev = footer.getByRole('button', { name: 'Trang trước' });
    const range = footer.getByRole('status');
    assert.equal(await range.innerText(), '1–5 / 24 kết quả');
    assert.equal(await scroll.locator('tbody tr').count(), 5);
    assert.ok(await prev.isDisabled());
    const edges = await list.evaluate(el => {
      const box = el.getBoundingClientRect();
      const wrap = el.querySelector('.eqa-results-scroll');
      const head = el.querySelector('.panel-head').getBoundingClientRect();
      const body = wrap.getBoundingClientRect();
      const bottom = el.querySelector('nav').getBoundingClientRect();
      return [body.left - box.left, box.right - body.right, body.top - head.bottom,
        bottom.top - body.bottom, box.bottom - bottom.bottom, parseFloat(getComputedStyle(wrap).borderWidth)];
    });
    assert.ok(edges.every(v => Math.abs(v) <= 1) && edges.at(-1) === 0, 'bảng sát khung ngoài, không có viền lồng');
    for (let i = 0; i < 4; i++) await next.click();
    assert.equal(await range.innerText(), '21–24 / 24 kết quả');
    assert.equal(await scroll.locator('tbody tr').count(), 4);
    assert.ok(await next.isDisabled());
    await prev.click();
    assert.equal(await range.innerText(), '16–20 / 24 kết quả');
    await list.getByLabel('Trạng thái khắc phục').selectOption('required');
    assert.equal(await range.innerText(), '1–5 / 24 kết quả');
    await page.setViewportSize({ width: 1680, height: 600 });
    await assertFixedWorkspace(page);
    const footerY = (await footer.boundingBox()).y;
    assert.ok(await scroll.evaluate(el => el.scrollHeight > el.clientHeight));
    const headerY = (await list.locator('.panel-head').boundingBox()).y;
    const toolbarY = (await list.locator('.eqa-corrective-toolbar').boundingBox()).y;
    const columnsY = (await scroll.locator('thead th').first().boundingBox()).y;
    const mainTop = await page.locator('main').evaluate(el => el.scrollTop);
    await scroll.hover();
    await page.mouse.wheel(0, 720);
    await page.waitForFunction(() => document.querySelector('.eqa-corrective-list > .eqa-table-wrap').scrollTop > 100);
    assert.ok(Math.abs((await list.locator('.panel-head').boundingBox()).y - headerY) < 1);
    assert.ok(Math.abs((await list.locator('.eqa-corrective-toolbar').boundingBox()).y - toolbarY) < 1);
    assert.ok(Math.abs((await scroll.locator('thead th').first().boundingBox()).y - columnsY) < 1, 'tiêu đề cột đứng yên khi cuộn');
    assert.equal(await page.locator('main').evaluate(el => el.scrollTop), mainTop);
    await page.screenshot({ path: path.join(userDataDir, 'eqa-corrective-list-scroll.png'), fullPage: true });
    assert.equal((await footer.boundingBox()).y, footerY);
    await next.click();
    assert.equal(await scroll.evaluate(el => el.scrollTop), 0);
    await next.click();
    assert.equal(await range.innerText(), '11–15 / 24 kết quả');
    await list.getByRole('button', { name: 'Xét nghiệm 12', exact: true }).click();
    const evidence = page.getByRole('region', { name: 'Căn cứ khắc phục ngoại kiểm', exact: true });
    await evidence.getByRole('button', { name: 'Lập hồ sơ', exact: true }).waitFor();
    await expandEvidence(evidence);
    const body = evidence.getByRole('region', { name: 'Nội dung căn cứ điều tra', exact: true });
    await assertEvidenceDrawer(page);
    await body.evaluate(el => { el.scrollTop = 0; });
    await scroll.evaluate(el => { el.scrollTop = 0; });
    const leftTop = await scroll.evaluate(el => el.scrollTop);
    const pageTop = await page.locator('main').evaluate(el => el.scrollTop);
    await body.hover(); await page.mouse.wheel(0, 720);
    await page.waitForFunction(() => document.querySelector('.eqa-corrective-inspector > .modal-b').scrollTop > 100);
    assert.equal(await scroll.evaluate(el => el.scrollTop), leftTop, 'cuộn căn cứ không kéo bảng hồ sơ');
    const rightTop = await body.evaluate(el => el.scrollTop);
    await scroll.hover(); await page.mouse.wheel(0, 300);
    await page.waitForFunction(top => document.querySelector('.eqa-corrective-list > .eqa-table-wrap').scrollTop > top, leftTop);
    assert.equal(await body.evaluate(el => el.scrollTop), rightTop, 'cuộn bảng hồ sơ không kéo căn cứ');
    assert.equal(await page.locator('main').evaluate(el => el.scrollTop), pageTop);
    await next.press('Enter');
    assert.equal(await evidence.count(), 0, 'chuyển trang đóng căn cứ của trang trước');
    await list.getByRole('searchbox', { name: 'Tìm kết quả hoặc hồ sơ' }).fill('Xét nghiệm 24');
    assert.equal(await range.innerText(), '1–1 / 1 kết quả');
    await list.getByRole('button', { name: 'Xét nghiệm 24', exact: true }).waitFor();
    assert.equal(await scroll.locator('tbody tr').count(), 1);
    assert.equal(await scroll.evaluate(el => el.scrollTop), 0, 'tìm kiếm đưa bảng về đầu');
    assert.equal(await evidence.count(), 0);
    await assertFixedWorkspace(page);
    await list.getByRole('searchbox', { name: 'Tìm kết quả hoặc hồ sơ' }).fill('Không có hồ sơ phù hợp');
    await list.getByText('Không có kết quả khớp bộ lọc', { exact: true }).waitFor();
    await assertFixedWorkspace(page);
    assert.deepEqual(errors, []);
    console.log(`Ảnh kiểm tra cuộn bảng hồ sơ: ${userDataDir}`);
  } finally { await app.close(); }
});
