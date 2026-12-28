import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage, todayIn } from './helpers.mjs';
import { checkColors } from './ui-roles.mjs';

async function assertFixedWorkspace(page) {
  const layout = await page.locator('.eqa-corrective-workspace').evaluate(workspace => {
    const main = workspace.closest('main');
    const table = workspace.querySelector('.eqa-results-scroll');
    const body = workspace.querySelector('.eqa-corrective-inspector > .eqa-section-body');
    const list = workspace.querySelector('.eqa-corrective-list');
    const last = workspace.querySelector('.eqa-corrective-inspector') ?? list;
    return {
      outer: main.scrollHeight - main.clientHeight,
      gutter: parseFloat(getComputedStyle(main).paddingBottom),
      bottom: main.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom,
      rowSpace: table && table.clientHeight - table.querySelector('thead').offsetHeight,
      evidence: body && body.clientHeight,
    };
  });
  assert.ok(layout.outer <= 1, 'không tạo thanh cuộn dọc ngoài bảng và căn cứ');
  assert.ok(Math.abs(layout.bottom - layout.gutter) <= 1, 'khung hồ sơ và căn cứ tận dụng hết chiều cao còn lại');
  if (layout.rowSpace !== null) assert.ok(layout.rowSpace >= 58, 'có chỗ đọc dữ liệu dưới hàng tiêu đề');
  if (layout.evidence !== null) assert.ok(layout.evidence > 0, 'phần thân căn cứ còn hiển thị');
}

async function assertAlignedPanels(page) {
  await page.waitForFunction(() => {
    const left = document.querySelector('.eqa-corrective-list')?.getBoundingClientRect();
    const right = document.querySelector('.eqa-corrective-inspector')?.getBoundingClientRect();
    return left && right && Math.abs(left.top - right.top) < 1 && Math.abs(left.bottom - right.bottom) < 1;
  });
}

test('khắc phục ngoại kiểm: hàng chờ, phạm vi máy, lập NCE và quay lại hồ sơ đã liên kết', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1680, height: 1000 });
    await bootstrapAndLogin(page);
    await openPage(page, 'Phân tích ngoại kiểm');
    await page.getByRole('button', { name: 'Khắc phục', exact: true }).click();
    await page.getByText('Chưa có kết quả cần khắc phục', { exact: true }).waitFor();
    const card = '.eqa-corrective-summary button';
    const first = page.locator(card).first();
    await first.click();
    await first.hover();
    await checkColors(page, card + '[aria-pressed=true]:hover', { 'background-color': '--filter-selected-bg' });
    await page.locator(card).nth(1).hover();
    await checkColors(page, card + '[aria-pressed=false]:hover', { 'background-color': '--filter-hover-bg' });
    await checkColors(page, card + '[aria-pressed=true]', { 'background-color': '--filter-selected-bg' });
    assert.match(await first.evaluate(el => getComputedStyle(el).boxShadow), /inset/);
    await first.click();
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
    assert.equal(await root.locator('.eqa-corrective-inspector').count(), 0);
    const fullWidth = (await list.boundingBox()).width;
    assert.ok(Math.abs(fullWidth - (await root.locator('.eqa-corrective-workspace').boundingBox()).width) < 1);
    await page.screenshot({ path: path.join(userDataDir, 'eqa-corrective-full-width.png'), fullPage: true });
    assert.equal(await list.getByRole('button', { name: 'Urê', exact: true }).count(), 0);
    await page.selectOption('#eqa-fix-machine', seed.b.id);
    await list.getByRole('button', { name: 'Calcium', exact: true }).waitFor();
    assert.equal(await list.locator('tbody tr').count(), 1);
    await assertFixedWorkspace(page);
    await page.selectOption('#eqa-fix-machine', '');
    const showEvidence = list.locator('tbody tr', { hasText: 'Glucose' }).getByRole('button', { name: 'Xem căn cứ', exact: true });
    await showEvidence.click();
    const evidence = root.getByRole('region', { name: 'Căn cứ khắc phục ngoại kiểm' });
    await evidence.getByRole('button', { name: 'Lập hồ sơ', exact: true }).waitFor();
    await assertAlignedPanels(page);
    assert.ok((await list.boundingBox()).width < fullWidth);
    const divider = root.getByRole('separator', { name: 'Độ rộng khung căn cứ điều tra' });
    const originalWidth = (await evidence.boundingBox()).width;
    await divider.focus();
    await page.keyboard.press('ArrowLeft');
    assert.ok(Math.abs((await evidence.boundingBox()).width - originalWidth - 20) < 1, 'mũi tên trái mở rộng khung bên phải');
    const handle = await divider.boundingBox(), dragY = handle.y + Math.min(80, handle.height / 2);
    await page.mouse.move(handle.x + handle.width / 2, dragY);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 - 60, dragY, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(expected => Math.abs(document.querySelector('.eqa-corrective-inspector').getBoundingClientRect().width - expected) < 1, originalWidth + 80);
    assert.ok(Math.abs((await evidence.boundingBox()).width - originalWidth - 80) < 1, 'kéo đường chia sang trái mở rộng đúng độ dịch chuyển');
    await assertAlignedPanels(page);
    await page.screenshot({ path: path.join(userDataDir, 'eqa-corrective-resized.png'), fullPage: true });
    await divider.press('Home');
    assert.equal(Math.round((await evidence.boundingBox()).width), 340);
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.waitForFunction(() => Number(document.querySelector('.eqa-corrective-resize')?.getAttribute('aria-valuemax')) < 640);
    assert.equal(Math.round((await evidence.boundingBox()).width), 340, 'cập nhật trần khi cửa sổ co lại dù khung con không đổi');
    await page.setViewportSize({ width: 1680, height: 1000 });
    await page.waitForFunction(() => Number(document.querySelector('.eqa-corrective-resize')?.getAttribute('aria-valuemax')) === 640);
    await divider.press('End');
    const maximum = Number(await divider.getAttribute('aria-valuemax'));
    assert.ok(Math.abs((await evidence.boundingBox()).width - maximum) < 1, 'giới hạn rộng nhất khớp cửa sổ');
    await divider.press('ArrowRight');
    const savedWidth = (await evidence.boundingBox()).width;
    assert.ok(Math.abs(savedWidth - maximum + 20) < 1, 'mũi tên phải thu khung bên phải');
    assert.ok(Math.abs(Number(await page.evaluate(() => localStorage.getItem('qclab.eqaCorrectiveEvidenceWidth'))) - savedWidth) < 1);
    await evidence.getByRole('button', { name: 'Đóng căn cứ điều tra', exact: true }).click();
    await evidence.waitFor({ state: 'detached' });
    assert.ok(Math.abs((await list.boundingBox()).width - fullWidth) < 1);
    assert.equal(await showEvidence.evaluate(el => el === document.activeElement), true);
    await showEvidence.click();
    await evidence.getByRole('button', { name: 'Lập hồ sơ', exact: true }).waitFor();
    assert.ok(Math.abs((await evidence.boundingBox()).width - savedWidth) < 1, 'mở lại giữ độ rộng đã chọn');
    await page.reload();
    await showEvidence.click();
    await evidence.getByRole('button', { name: 'Lập hồ sơ', exact: true }).waitFor();
    assert.ok(Math.abs((await evidence.boundingBox()).width - savedWidth) < 1, 'tải lại trang vẫn nhớ độ rộng');
    assert.match(await evidence.innerText(), /Bắt buộc điều tra/);
    const iqcDetails = evidence.locator('details').filter({ hasText: /^Nội kiểm/ });
    await iqcDetails.locator(':scope > summary').click();
    assert.match(await evidence.innerText(), /Chưa có dữ liệu nội kiểm/);
    await iqcDetails.locator(':scope > summary').click();
    for (const [width, height] of [[1680, 1000], [1280, 720], [1024, 660], [820, 800]]) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(250);
      await assertFixedWorkspace(page);
      assert.equal(await root.evaluate(el => el.scrollWidth > el.clientWidth + 1), false, `không tràn ở ${width}px`);
      assert.equal(await divider.isVisible(), width > 1100, 'cửa sổ hẹp ẩn thanh kéo');
      if (width > 1100) await assertAlignedPanels(page);
    }
    await page.setViewportSize({ width: 1680, height: 1000 }); await page.waitForTimeout(250);
    for (const summary of await evidence.locator('.eqa-evidence-disclosures > details > summary').all()) await summary.click();
    const evidenceBody = evidence.getByRole('region', { name: 'Nội dung căn cứ điều tra', exact: true });
    await evidenceBody.evaluate(el => { el.scrollTop = 0; });
    assert.ok(await evidenceBody.evaluate(el => el.scrollHeight > el.clientHeight), 'chi tiết dài cuộn trong phần thân');
    const headerBefore = await evidence.locator('.panel-head').boundingBox();
    const mainScroll = await page.locator('main').evaluate(el => el.scrollTop);
    await evidenceBody.hover();
    await page.mouse.wheel(0, 1200);
    await page.waitForFunction(() => document.querySelector('.eqa-corrective-inspector > .eqa-section-body').scrollTop > 0);
    await page.mouse.wheel(0, 1200);
    assert.ok(Math.abs((await evidence.locator('.panel-head').boundingBox()).y - headerBefore.y) < 1, 'cuộn nội dung giữ nguyên header');
    assert.equal(await page.locator('main').evaluate(el => el.scrollTop), mainScroll, 'không cuộn lây sang trang');
    assert.equal(await evidence.getByRole('button', { name: 'Lập hồ sơ', exact: true }).isVisible(), true);
    await page.setViewportSize({ width: 1680, height: 760 });
    await page.waitForFunction(() => document.querySelector('.eqa-corrective-inspector').getBoundingClientRect().bottom <= innerHeight - 15);
    await assertAlignedPanels(page);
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
    await list.locator('tbody tr', { hasText: created.nce_id }).getByRole('button', { name: 'Mở hồ sơ', exact: true }).click();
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
    const cards = await page.locator('.eqa-corrective-summary button').evaluateAll(nodes => nodes.map(node => ({
      height: node.clientHeight,
      numberLeft: node.querySelector('b').getBoundingClientRect().left,
      labelRight: node.querySelector('span').getBoundingClientRect().right,
    })));
    assert.equal(cards.length, 4);
    assert.ok(cards.every(card => card.height <= 80 && card.numberLeft > card.labelRight), 'thống kê gọn, số nằm bên phải nhãn');
    assert.equal(await scroll.locator('tbody tr').count(), 24);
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
    await list.getByRole('button', { name: 'Xét nghiệm 12', exact: true }).click();
    const evidence = page.getByRole('region', { name: 'Căn cứ khắc phục ngoại kiểm', exact: true });
    await evidence.getByRole('button', { name: 'Lập hồ sơ', exact: true }).waitFor();
    for (const summary of await evidence.locator('.eqa-evidence-disclosures > details > summary').all()) await summary.click();
    const body = evidence.getByRole('region', { name: 'Nội dung căn cứ điều tra', exact: true });
    await assertAlignedPanels(page);
    await body.evaluate(el => { el.scrollTop = 0; });
    const leftTop = await scroll.evaluate(el => el.scrollTop);
    const pageTop = await page.locator('main').evaluate(el => el.scrollTop);
    await body.hover(); await page.mouse.wheel(0, 720);
    await page.waitForFunction(() => document.querySelector('.eqa-corrective-inspector > .eqa-section-body').scrollTop > 100);
    assert.equal(await scroll.evaluate(el => el.scrollTop), leftTop, 'cuộn căn cứ không kéo bảng hồ sơ');
    const rightTop = await body.evaluate(el => el.scrollTop);
    await scroll.hover(); await page.mouse.wheel(0, 300);
    await page.waitForFunction(top => document.querySelector('.eqa-corrective-list > .eqa-table-wrap').scrollTop > top, leftTop);
    assert.equal(await body.evaluate(el => el.scrollTop), rightTop, 'cuộn bảng hồ sơ không kéo căn cứ');
    assert.equal(await page.locator('main').evaluate(el => el.scrollTop), pageTop);
    await list.getByRole('searchbox', { name: 'Tìm kết quả hoặc hồ sơ' }).fill('Xét nghiệm 24');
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
