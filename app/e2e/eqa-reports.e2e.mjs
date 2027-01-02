// Luồng chỉnh sửa và xem trước trên Electron thật, dữ liệu nằm trong profile tạm.
import { checkPanelSpacing, checkRoles } from './ui-roles.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { readFileSync, existsSync, statSync, unlinkSync } from 'node:fs';
import JSZip from 'jszip';
import { bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';

test('báo cáo ngoại kiểm: xem trước, lịch sử cạnh phiếu, bản nháp, ký và xuất nhiều trang', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await bootstrapAndLogin(page);
    await openPage(page, 'Phân tích ngoại kiểm');
    await page.getByRole('button', { name: 'Báo cáo', exact: true }).click();
    await page.getByText('Chưa có kết quả để lập báo cáo', { exact: true }).waitFor();
    const seed = await page.evaluate(async () => {
      const api = window.qcApi;
      const must = (r) => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const instrument = must(await api.saveInstrument({ data: { name: 'DxC 700 AU' } }));
      const today = new Date().toLocaleDateString('en-CA');
      const assays = [];
      for (let i = 1; i <= 18; i++) assays.push(must(await api.saveTest({ data: { name: `Thông số ${i}`, instrumentId: instrument.id, unit: 'mmol/L' } })));
      const input = { round: { program: 'Chương trình sinh hoá', provider: 'TTKCXN', programCode: 'BC20', unitCode: '10026', year: Number(today.slice(0, 4)), round: 'ĐỢT 01', reportDate: today, reportCode: 'BC-2026-01' }, source: 'pdf', sourceName: 'VEQAS-bao-cao.pdf',
        rows: assays.map((a, i) => ({ ref: a.id, code: `T${i}`, instrument: instrument.name, sample: 'M1', unit: 'mmol/L', result: i ? 5.5 : 7.5, assigned: 5, sigmaP: 1, zProvider: i ? 0.5 : 2.5, method: '', peerGroup: '', peer: {} })),
        mappings: assays.map((a, i) => ({ code: `T${i}`, instrument: instrument.name, testId: a.id })) };
      const round = must(await api.importEqaRound({ data: input })).round;
      const other = must(await api.importEqaRound({ data: { ...input, round: { ...input.round, round: 'ĐỢT 02', reportCode: 'BC-2026-02' } } })).round;
      const secondMachine = must(await api.saveInstrument({ data: { name: 'Cobas 6000' } }));
      const secondTest = must(await api.saveTest({ data: { name: 'Creatinine máy hai', instrumentId: secondMachine.id } }));
      must(await api.importEqaRound({ data: { ...input,
        rows: [{ ...input.rows[0], code: 'CREA', instrument: secondMachine.name, result: 8.5, zProvider: 3.5 }],
        mappings: [{ code: 'CREA', instrument: secondMachine.name, testId: secondTest.id }] } }));
      return { round, other, input, today, instrument, secondMachine };
    });
    await page.getByRole('button', { name: 'Tổng quan', exact: true }).click();
    await page.getByRole('button', { name: 'Báo cáo', exact: true }).click();
    const reports = page.locator('.eqa-reports');
    const editor = reports.getByRole('complementary', { name: 'Chỉnh sửa nội dung xem xét' });
    const historyEditor = reports.getByRole('complementary', { name: 'Thông tin phiếu xem xét đã lưu' });
    const preview = reports.getByRole('region', { name: 'Xem trước báo cáo' });
    const history = reports.getByRole('region', { name: 'Lịch sử phiếu xem xét', exact: true });
    const paper = preview.getByRole('article', { name: 'Phiếu xem xét ngoại kiểm', exact: true });
    const machine = reports.getByRole('combobox', { name: 'Máy xét nghiệm', exact: true });
    const toggle = reports.locator('.eqa-report-editor > .panel-head .eqa-history-toggle');
    const openHistory = async () => {
      if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
    };
    const signPreliminary = editor.getByRole('button', { name: 'Ký sơ khởi', exact: true });
    const signAnalysis = editor.getByRole('button', { name: 'Ký phân tích', exact: true });
    await paper.waitFor();
    assert.equal(await reports.getByRole('button', { name: /^(Dữ liệu gốc|Tệp nguồn)$/ }).count(), 0);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal((await toggle.innerText()).trim(), 'Lịch sử (0)');
    await openHistory();
    await history.getByText('Chưa có phiếu xem xét', { exact: true }).waitFor();
    await toggle.click();
    assert.equal(await preview.getByRole('button', { name: /^Lịch sử/ }).count(), 0);
    assert.equal(await reports.locator('.eqa-overview-summary').count(), 0);
    assert.equal(await machine.inputValue(), '');
    await page.selectOption('#eqa-report-round', seed.round.id);
    await paper.getByText(/19 kết quả: 17 chấp nhận, 1 cảnh báo, 1 không chấp nhận/).waitFor();
    assert.equal(await paper.locator('.eqa-bm-sheet').count(), 2);
    assert.equal(await paper.locator('.eqa-bm-sheet').first().locator('table tbody tr').count(), 19);
    assert.equal(await paper.locator('.eqa-bm-sheet').last().locator('table tbody tr').count(), 3);
    const borders = await paper.locator('.eqa-bm-grid').evaluateAll(tables => tables.map(table => {
      const style = getComputedStyle(table);
      return style.borderWidth === '1px' && style.borderStyle === 'solid' && style.borderRadius === '0px'
        && style.overflow === 'visible' && style.borderColor === getComputedStyle(table.querySelector('th')).borderColor;
    }));
    assert.ok(borders.length >= 2 && borders.every(Boolean), 'bảng từng máy và phụ lục giữ viền ngoài đồng màu, không bị cắt');
    await machine.selectOption(seed.instrument.id);
    await paper.getByText(/18 kết quả: 17 chấp nhận, 1 cảnh báo, 0 không chấp nhận/).waitFor();
    assert.equal(await paper.locator('.eqa-bm-sheet').count(), 1);
    assert.equal(await paper.locator('.eqa-bm-heading').count(), 5);
    assert.equal(await paper.locator('table tbody tr').count(), 18);
    assert.equal(await page.locator('#eqa-report-round').inputValue(), seed.round.id);
    assert.equal(await editor.locator('.eqa-review-warning').innerText(), 'Thông số 1 · z = +2.50');
    assert(await editor.locator('[name=communication]').isVisible());
    assert(await editor.locator('[name=carDecision]').isVisible());
    assert(await editor.locator('#eqa-appointment').isHidden());
    await signPreliminary.click();
    // Một lần bấm nêu mọi ô còn thiếu, tiêu điểm ở ô đầu tiên.
    await editor.locator('.date-text[aria-invalid=true]').waitFor();
    await editor.getByRole('alert').getByText(/Cần sửa thêm: Nhận xét sơ khởi/).waitFor();
    const preliminaryText = 'Đã đối chiếu đủ 18 kết quả, ghi nhận một cảnh báo cần theo dõi.';
    const analysisText = 'Chưa đủ dữ liệu kết luận xu hướng; tiếp tục theo dõi cảnh báo ở đợt kế tiếp.';
    await editor.locator('[name=conclusion]').fill(preliminaryText);
    assert.match(await paper.innerText(), /Đã đối chiếu đủ 18 kết quả/);
    assert.match(await paper.innerText(), /BẢN NHÁP/);
    await signPreliminary.click();
    await editor.getByRole('alert').getByText(/Cần sửa thêm: Xử lý cảnh báo, Truyền đạt cho nhân viên\./).waitFor();
    const initialWidth = (await preview.boundingBox()).width;
    await preview.getByRole('button', { name: 'Phóng to' }).click();
    assert(await editor.isHidden());
    assert((await preview.boundingBox()).width > initialWidth);
    await preview.getByRole('button', { name: 'Thu nhỏ' }).click();
    assert.equal(await editor.locator('[name=conclusion]').inputValue(), preliminaryText);
    await machine.selectOption(seed.secondMachine.id);
    await paper.getByText(/1 kết quả: 0 chấp nhận, 0 cảnh báo, 1 không chấp nhận/).waitFor();
    assert.equal(await editor.locator('[name=warningNote]').count(), 0);
    await editor.locator('[name=carDecision]').selectOption('recorded');
    await editor.locator('[name=carReference]').fill('NCE-01');
    await editor.locator('[name=carDecision]').selectOption('pending');
    assert.equal(await editor.locator('[name=carReference]').count(), 0);
    assert.equal(await editor.locator('[name=conclusion]').inputValue(), '');
    await editor.locator('[name=conclusion]').fill('Bản nháp riêng của máy Cobas 6000.');
    await page.selectOption('#eqa-report-round', seed.other.id);
    await reports.getByText('Chưa có kết quả để lập báo cáo', { exact: true }).waitFor();
    assert.equal(await preview.count(), 0);
    await page.selectOption('#eqa-report-round', seed.round.id);
    await paper.getByText(/Bản nháp riêng của máy Cobas 6000/).waitFor();
    await machine.selectOption('');
    await paper.getByText(/^19 kết quả: 17 chấp nhận/).waitFor();
    assert.equal(await editor.locator('[name=conclusion]').inputValue(), '');
    await machine.selectOption(seed.instrument.id);
    await paper.getByText(/Đã đối chiếu đủ 18 kết quả/).waitFor();
    await editor.getByRole('button', { name: 'Phân tích', exact: true }).click();
    await editor.locator('[name=conclusion]').fill(analysisText);
    assert.match(await paper.innerText(), /Đã đối chiếu đủ 18 kết quả/);
    assert.match(await paper.innerText(), /tiếp tục theo dõi cảnh báo/);
    assert.equal(await page.evaluate(async (id) => (await window.qcApi.getEqaRound(id)).decisions.filter(d => d.type.endsWith('_review')).length, seed.round.id), 0);
    await editor.getByRole('button', { name: 'Sơ khởi', exact: true }).click();
    assert.equal(await editor.locator('[name=conclusion]').inputValue(), preliminaryText);
    await page.selectOption('#eqa-report-round', seed.other.id);
    // Đợi đúng phiếu từ IPC trước khi kiểm tra nội dung nháp của từng đợt.
    await paper.getByText(/ĐỢT 02/).first().waitFor();
    assert.equal(await editor.locator('[name=conclusion]').inputValue(), '');
    await page.selectOption('#eqa-report-round', seed.round.id);
    await paper.getByText(/ĐỢT 01/).first().waitFor();
    assert.equal(await editor.locator('[name=conclusion]').inputValue(), preliminaryText);
    await page.getByRole('button', { name: 'Lịch', exact: true }).click();
    await page.getByRole('button', { name: 'Báo cáo', exact: true }).click();
    assert.equal(await machine.inputValue(), seed.instrument.id);
    await page.selectOption('#eqa-report-round', seed.round.id);
    await paper.getByText(/Đã đối chiếu đủ 18 kết quả/).waitFor();
    assert.equal(await editor.locator('[name=conclusion]').inputValue(), preliminaryText);
    await editor.getByRole('button', { name: 'Hẹn xem xét', exact: true }).click();
    assert(await editor.locator('#eqa-appointment').isVisible());
    for (const width of [1920, 1680, 1440, 1280, 1024]) {
      await page.setViewportSize({ width, height: width === 1440 ? 768 : 1000 });
      await page.waitForTimeout(250);
      const a = await editor.boundingBox(), b = await preview.boundingBox(), h = await toggle.boundingBox();
      const filter = await reports.locator('.eqa-scope-controls').boundingBox();
      const right = b;
      assert(Math.abs(a.x - filter.x) <= 1, `khung nhập thẳng mép trái với bộ chọn ở ${width}px`);
      assert(Math.abs(right.x + right.width - filter.x - filter.width) <= 1, `khung cuối thẳng mép phải với bộ chọn ở ${width}px`);
      assert(a.x + a.width <= b.x + 1, `hai cột không chồng ở ${width}px`);
      const header = await editor.locator('.panel-head').boundingBox();
      assert(h.y >= header.y && h.y + h.height <= header.y + header.height && h.x > a.x + a.width / 2, 'lịch sử ở bên phải tiêu đề khung nhập');
      const buttonsFit = await signPreliminary.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth);
      assert(buttonsFit, 'nút ký không bị cắt chữ');
      if (a.width >= 376) {
        for (const pair of await editor.locator('.eqa-review-pair').all()) {
          const cells = await pair.locator('.field').evaluateAll(els => els.map(el => el.getBoundingClientRect().top));
          assert.equal(cells.length, 2);
          assert(Math.abs(cells[0] - cells[1]) <= 1, 'hai ô cùng hàng khi khung đủ rộng');
        }
      }
      assert.equal(await reports.evaluate(el => el.scrollWidth > el.clientWidth), false, `không tràn ngang ở ${width}px`);
      await checkPanelSpacing(page, ['.eqa-report-editor-body']);
      const body = editor.locator('.eqa-report-editor-body');
      const footer = editor.locator('.eqa-editor-footer');
      const before = await footer.boundingBox();
      const viewport = preview.locator('.eqa-paper-viewport');
      const previewHead = await preview.locator('.eqa-preview-heading').boundingBox();
      assert(before.y + before.height <= page.viewportSize().height, 'hàng nút ký luôn nằm trong màn hình');
      assert.equal(await page.locator('main').evaluate(el => el.scrollHeight > el.clientHeight + 1), false, 'không cuộn cả trang khi xem hai cột');
      const previewScroll = await viewport.evaluate(el => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop;
      });
      assert(previewScroll > 0, 'phiếu dài cuộn riêng đến cuối');
      assert.deepEqual(await preview.locator('.eqa-preview-heading').boundingBox(), previewHead);
      assert.deepEqual(await reports.locator('.eqa-scope-controls').boundingBox(), filter);
      assert.deepEqual(await editor.boundingBox(), a);
      await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
      assert.equal(await viewport.evaluate(el => el.scrollTop), previewScroll, 'cuộn khung nhập giữ nguyên vị trí đọc phiếu');
      await viewport.evaluate(el => { el.scrollTop = 0; });
      const after = await footer.boundingBox(), bodyBox = await body.boundingBox();
      const lastField = await editor.getByLabel('Ngày hẹn xem xét tiếp theo (nếu có)', { exact: true }).boundingBox();
      assert(Math.abs(before.y - after.y) <= 1, 'hàng nút giữ vị trí khi phần nhập liệu cuộn');
      assert(bodyBox.y + bodyBox.height <= after.y + 1, 'phần nhập liệu không nằm dưới hàng nút');
      assert(lastField.y >= bodyBox.y && lastField.y + lastField.height <= after.y, 'cuộn tới được ô cuối mà không bị nút che');
      if (width === 1440) await page.screenshot({ path: path.join(userDataDir, 'eqa-report-editor-footer.png'), fullPage: true });
      await body.evaluate(el => { el.scrollTop = 0; });
    }
    await page.setViewportSize({ width: 900, height: 1000 });
    await page.waitForTimeout(250);
    const smallEditor = await editor.boundingBox(), smallPreview = await preview.boundingBox();
    await page.screenshot({ path: path.join(userDataDir, 'eqa-report-split-narrow.png'), fullPage: true });
    assert(Math.abs(smallPreview.y - smallEditor.y - smallEditor.height - 16) <= 1, 'cửa sổ hẹp xếp bản xem trước ngay dưới khung nhập');
    await editor.getByRole('button', { name: 'Ẩn ngày hẹn', exact: true }).click();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(userDataDir, 'eqa-report-split-draft.png'), fullPage: true });
    await editor.getByLabel('Ngày nhận báo cáo', { exact: true }).fill(seed.today);
    await editor.getByLabel('Ngày nhận báo cáo', { exact: true }).press('Tab');
    await editor.locator('[name=conclusion]').fill('Đã đối chiếu và xem xét kết quả theo báo cáo gốc. '.repeat(12).slice(0, 500));
    await editor.locator('[name=communication]').fill('Đã truyền đạt tại buổi giao ban với toàn bộ nhân viên.');
    await signPreliminary.click();
    await editor.locator('[name=warningNote][aria-invalid=true]').waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0, 'báo thiếu xử lý cảnh báo trước khi yêu cầu xác nhận ký');
    await editor.locator('[name=warningNote]').fill('Cảnh báo đã được ghi nhận và lên kế hoạch theo dõi.');
    await editor.locator('[name=carDecision]').selectOption('recorded');
    await signPreliminary.click();
    await editor.locator('[name=carReference][aria-invalid=true]').waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0, 'phải có mã hồ sơ trước khi xác nhận đã lập CAR');
    await editor.locator('[name=carDecision]').selectOption('pending');
    await editor.locator('[name=assessment]').selectOption('appropriate');
    await signPreliminary.click();
    await page.getByRole('button', { name: 'Xác nhận ký', exact: true }).click();
    await paper.locator('.eqa-paper-sign').first().getByText(/Quản trị E2E/).waitFor();
    await openHistory();
    await history.getByRole('button', { name: 'Xem xét sơ khởi', exact: true }).waitFor();
    await checkRoles(page, 'eqaReview');
    assert.equal(await history.getByRole('row').count(), 2);
    await history.getByRole('button', { name: 'Xem xét sơ khởi', exact: true }).click();
    await preview.getByRole('status').getByText('Phiếu đã lưu', { exact: true }).waitFor();
    await paper.getByText(/Đã đối chiếu và xem xét kết quả theo báo cáo gốc/).waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await history.getByRole('button', { name: 'Xem xét sơ khởi', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.doesNotMatch(await paper.innerText(), /BẢN NHÁP/);
    assert(!(await paper.innerText()).includes(analysisText));
    assert.equal(await historyEditor.locator('[name=conclusion]').inputValue(), 'Đã đối chiếu và xem xét kết quả theo báo cáo gốc. '.repeat(12).slice(0, 500).trim());
    assert.equal(await historyEditor.getByRole('button', { name: 'Sơ khởi', exact: true }).getAttribute('aria-pressed'), 'true');
    assert(await historyEditor.locator('[name=conclusion]').isDisabled());
    assert.equal(await historyEditor.getByRole('button', { name: /^Ký / }).count(), 0);
    await preview.getByRole('button', { name: 'Trở về bản đang sửa', exact: true }).click();
    await editor.getByRole('button', { name: 'Phân tích', exact: true }).click();
    assert.equal(await editor.locator('[name=conclusion]').inputValue(), analysisText);
    // Phần phân tích được soạn khi sơ khởi chưa ký. Phải đối chiếu với
    // chính lần ký vừa có trước khi ký tiếp hoặc xuất bản nháp.
    const staleDraft = reports.getByRole('alert').filter({ hasText: 'Dữ liệu nguồn hoặc chữ ký đã thay đổi' });
    await staleDraft.waitFor();
    assert.ok(await signAnalysis.isDisabled());
    for (const name of ['In PDF', 'Xuất Word']) assert.ok(await preview.getByRole('button', { name, exact: true }).isDisabled());
    await staleDraft.getByRole('button', { name: 'Giữ nội dung, dùng số liệu mới', exact: true }).click();
    await staleDraft.waitFor({ state: 'hidden' });
    assert.equal(await editor.locator('[name=conclusion]').inputValue(), analysisText);
    await editor.getByLabel('Ngày nhận báo cáo', { exact: true }).fill(seed.today);
    await editor.getByLabel('Ngày nhận báo cáo', { exact: true }).press('Tab');
    const longText = 'Đã rà soát dữ liệu và ghi nhận kế hoạch theo dõi ngoại kiểm. '.repeat(12).slice(0, 500);
    await editor.locator('[name=conclusion]').fill(longText);
    assert(await editor.locator('[name=communication]').isVisible());
    await editor.locator('[name=communication]').fill('Đã truyền đạt tại buổi giao ban với nhân viên. '.repeat(8).slice(0, 250));
    await editor.locator('[name=warningNote]').fill('Đã đối chiếu và ghi nhận theo dõi cảnh báo. '.repeat(8).slice(0, 250));
    await editor.locator('[name=assessment]').selectOption('appropriate');
    await editor.locator('[name=carDecision]').selectOption('not_required');
    await editor.getByLabel('Ngày truyền đạt', { exact: true }).fill(seed.today);
    await editor.getByLabel('Ngày truyền đạt', { exact: true }).press('Tab');
    assert.match(await paper.locator('.eqa-paper-sign').nth(1).innerText(), /Bản nháp chưa ký/);
    const paths = Object.fromEntries(['pdf', 'html', 'docx', 'draft-pdf', 'draft-html', 'draft-docx'].map(k => [k, path.join(userDataDir, `eqa-report.${k.replace('-', '.')}`)]));
    await app.evaluate(({ dialog, ipcMain }, files) => {
      const fs = process.getBuiltinModule('node:fs');
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: globalThis.__eqaPdfPath });
      const original = ipcMain._invokeHandlers.get('print:htmlToPdf');
      ipcMain.removeHandler('print:htmlToPdf');
      ipcMain.handle('print:htmlToPdf', async (event, input) => {
        globalThis.__eqaName = input.defaultFileName;
        const draft = input.defaultFileName.includes('Bản nháp');
        globalThis.__eqaPdfPath = files[draft ? 'draft-pdf' : 'pdf'];
        fs.writeFileSync(files[draft ? 'draft-html' : 'html'], input.html, 'utf8');
        const result = await original(event, input);
        globalThis.__finishEqaPdf(result);
        return result;
      });
    }, paths);
    async function exportPdf(draft) {
      const file = paths[draft ? 'draft-pdf' : 'pdf'];
      if (existsSync(file)) unlinkSync(file);
      // Tệp có thể xuất hiện trước khi handler trả kết quả. Chờ đúng lượt xuất đang kiểm tra.
      await app.evaluate(() => {
        globalThis.__eqaPdf = new Promise(resolve => { globalThis.__finishEqaPdf = resolve; });
      });
      await preview.getByRole('button', { name: 'In PDF', exact: true }).click();
      assert.equal((await app.evaluate(() => globalThis.__eqaPdf)).ok, true);
      assert.match(await app.evaluate(() => globalThis.__eqaName), /^Báo cáo ngoại kiểm - Đợt 1 - .* - \d{2}-\d{2}-\d{4}\.pdf$/);
      assert(existsSync(file) && statSync(file).size > 5000);
      const pages = readFileSync(file).toString('latin1').match(/\/Type\s*\/Pages\s*\/Count\s+(\d+)/);
      assert.ok(Number(pages?.[1]) >= 2, 'Phiếu dài phải in đủ trên nhiều trang A4');
    }
    async function exportWord(draft) {
      await app.evaluate(({ session }, file) => {
        globalThis.__eqaWord = new Promise(resolve => session.defaultSession.once('will-download', (_event, item) => {
          item.setSavePath(file); item.once('done', (_event, state) => resolve(state));
        }));
      }, paths[draft ? 'draft-docx' : 'docx']);
      await preview.getByRole('button', { name: 'Xuất Word', exact: true }).click();
      assert.equal(await app.evaluate(() => globalThis.__eqaWord), 'completed');
      const zip = await JSZip.loadAsync(readFileSync(paths[draft ? 'draft-docx' : 'docx']));
      return zip.file('word/document.xml').async('string');
    }
    await reports.getByRole('button', { name: 'Tổng kết năm' }).click();
    const annual = page.getByRole('dialog', { name: /Tổng kết ngoại kiểm năm/ });
    await annual.getByText(/2 đợt · 36 kết quả · 34 chấp nhận/).waitFor();
    assert.equal(await annual.getByRole('table', { name: 'Kết quả theo đợt' }).locator('tbody tr').count(), 2);
    assert.equal(await annual.locator('.eqa-table-wrap').evaluateAll(tables => tables.every(t => t.scrollWidth <= t.clientWidth + 1)), true);
    await app.evaluate(() => { globalThis.__eqaPdf = new Promise(resolve => { globalThis.__finishEqaPdf = resolve; }); });
    await annual.getByRole('button', { name: 'In PDF' }).click();
    assert.equal((await app.evaluate(() => globalThis.__eqaPdf)).ok, true);
    assert.match(readFileSync(paths.html, 'utf8'), /Tổng kết ngoại kiểm năm/);
    assert.doesNotMatch(readFileSync(paths.html, 'utf8'), /Creatinine máy hai/);
    await annual.getByRole('button', { name: 'Đóng', exact: true }).last().click();
    await exportPdf(true);
    assert.match(readFileSync(paths['draft-html'], 'utf8'), /BẢN NHÁP/);
    assert.match(readFileSync(paths['draft-html'], 'utf8'), /18 kết quả: 17 chấp nhận, 1 cảnh báo, 0 không chấp nhận/);
    assert.doesNotMatch(readFileSync(paths['draft-html'], 'utf8'), /Cobas 6000|Creatinine máy hai/);
    assert.match(await exportWord(true), /BẢN NHÁP/);
    assert.equal(await page.evaluate(async (id) => (await window.qcApi.getEqaRound(id)).decisions.filter(d => d.type.endsWith('_review')).length, seed.round.id), 1);
    await signAnalysis.click();
    await page.getByRole('button', { name: 'Xác nhận ký', exact: true }).click();
    await preview.getByRole('status').getByText('Đã ký', { exact: true }).waitFor();
    assert.equal(await history.getByRole('row').count(), 3);
    assert.match(await history.getByRole('row').nth(1).innerText(), /Xem xét phân tích/);
    await history.getByRole('button', { name: 'Xem xét sơ khởi', exact: true }).click();
    await paper.getByText(/Đã đối chiếu và xem xét kết quả theo báo cáo gốc/).waitFor();
    assert(!(await paper.innerText()).includes(longText));
    assert.equal(await historyEditor.locator('[name=communication]').inputValue(), 'Đã truyền đạt tại buổi giao ban với toàn bộ nhân viên.');
    assert.equal(await historyEditor.locator('[name=communicationDate]').inputValue(), '');
    assert.equal(await historyEditor.locator('[name=carDecision]').inputValue(), 'pending');
    await history.getByRole('button', { name: 'Xem xét phân tích', exact: true }).click();
    await paper.getByText(/Đã rà soát dữ liệu và ghi nhận kế hoạch theo dõi ngoại kiểm/).waitFor();
    assert.equal(await historyEditor.locator('[name=conclusion]').inputValue(), longText.trim());
    assert.equal(await historyEditor.locator('[name=carDecision]').inputValue(), 'not_required');
    await preview.getByRole('button', { name: 'Trở về bản đang sửa', exact: true }).click();
    await page.setViewportSize({ width: 1680, height: 1000 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(userDataDir, 'eqa-report-review-history.png'), fullPage: true });
    // Một máy khác vừa ký lại trên cùng bộ số liệu sau lúc mở bản xem trước.
    await app.evaluate(({ ipcMain }) => {
      const handlers = ipcMain._invokeHandlers;
      const read = handlers.get('eqa:getReport');
      handlers.set('eqa:getReport', async (...args) => {
        handlers.set('eqa:getReport', read);
        const report = await read(...args);
        return { ...report, reviews: report.reviews.map(r => ({ ...r, conclusion: 'Kết luận mới từ máy khác' })) };
      });
    });
    await preview.getByRole('button', { name: 'Xuất Word', exact: true }).click();
    const changed = page.getByRole('alertdialog');
    await changed.getByText('Phiếu xem xét đã thay đổi. Kiểm tra lại bản xem trước khi xuất.', { exact: true }).waitFor({ timeout: 8000 });
    await changed.getByRole('button', { name: 'Đã hiểu' }).click();
    // Mẫu in thay đổi ở máy khác, dù số liệu và nhận xét giữ nguyên.
    await app.evaluate(({ ipcMain }) => {
      const handlers = ipcMain._invokeHandlers;
      const key = 'report:getTemplateSettings';
      const read = handlers.get(key);
      handlers.set(key, async (...args) => {
        handlers.set(key, read);
        const templates = await read(...args);
        return { ...templates, eqa: { ...templates.eqa, formCode: 'BMQL-BAN-MOI' } };
      });
    });
    await preview.getByRole('button', { name: 'In PDF', exact: true }).click();
    await changed.getByText('Phiếu xem xét đã thay đổi. Kiểm tra lại bản xem trước khi xuất.', { exact: true }).waitFor({ timeout: 8000 });
    await changed.getByRole('button', { name: 'Đã hiểu' }).click();
    await exportPdf(false);
    const xml = await exportWord(false);
    assert.doesNotMatch(xml, /BẢN NHÁP|landscape/);
    assert.match(xml, /Thông số 18/);
    assert.match(xml, /<w:tblHeader/);
    assert.doesNotMatch(xml, /Cobas 6000|Creatinine máy hai/);
    assert.match(xml, /DxC 700 AU/);
    assert.match(xml, /Đã truyền đạt tại buổi giao ban/);
    assert.match(readFileSync(paths.html, 'utf8'), /Quản trị E2E/);
    await machine.selectOption('');
    await preview.getByRole('status').getByText('Chưa ký', { exact: true }).waitFor();
    await openHistory();
    await history.getByText('Chưa có phiếu xem xét', { exact: true }).waitFor();
    await machine.selectOption(seed.instrument.id);
    await preview.getByRole('status').getByText('Đã ký', { exact: true }).waitFor();
    await openHistory();
    assert.equal(await history.getByRole('row').count(), 3);
    await editor.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
    const fields = ['conclusion', 'assessment', 'warningNote', 'communication', 'carDecision', 'receivedDate', 'communicationDate', 'nextReviewDate'];
    const draftFields = await Promise.all(fields.map(name => editor.locator(`[name=${name}]`).inputValue()));
    await editor.locator('[name=conclusion]').fill('Nội dung cần giữ khi nguồn báo cáo được cập nhật.');
    await page.evaluate(async ({ input }) => {
      const result = await window.qcApi.importEqaRound({ data: { ...input, replaceReason: 'Trung tâm phát hành báo cáo bổ sung.',
        rows: input.rows.map((r, i) => i ? r : { ...r, result: 7.8, zProvider: 2.8 }) } });
      if (!result.ok) throw new Error(result.error.message);
    }, seed);
    await staleDraft.waitFor();
    assert.equal(await history.getByText('Căn cứ cũ', { exact: true }).count(), 2);
    await history.getByRole('button', { name: 'Xem xét phân tích', exact: true }).click();
    await preview.getByRole('status').getByText(/Căn cứ cũ/).waitFor();
    await paper.getByText(/Đã rà soát dữ liệu và ghi nhận kế hoạch theo dõi ngoại kiểm/).waitFor();
    assert((await paper.innerText()).includes(longText));
    assert.match(await paper.innerText(), /z=2.5/);
    assert.doesNotMatch(await paper.innerText(), /z=2.8|Nội dung cần giữ khi nguồn báo cáo/);
    assert.equal(await historyEditor.locator('[name=conclusion]').inputValue(), longText.trim());
    assert.equal(await historyEditor.getByRole('button', { name: 'Phân tích', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await historyEditor.locator('fieldset:disabled').count(), 1);
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.screenshot({ path: path.join(userDataDir, 'eqa-report-history-preview.png'), fullPage: true });
    await exportPdf(false);
    assert.ok((await app.evaluate(() => globalThis.__eqaName)).includes(' - Lần ký 2 - ' + seed.instrument.name + ' - '));
    assert.match(readFileSync(paths.html, 'utf8'), /z=2.5/);
    assert.doesNotMatch(readFileSync(paths.html, 'utf8'), /z=2.8|Nội dung cần giữ khi nguồn báo cáo|BẢN NHÁP/);
    const historyWord = await exportWord(false);
    assert.match(historyWord, /z=2.5/);
    assert.doesNotMatch(historyWord, /z=2.8|Nội dung cần giữ khi nguồn báo cáo|BẢN NHÁP/);
    await preview.getByRole('button', { name: 'Trở về bản đang sửa', exact: true }).click();
    assert.equal(await editor.locator('[name=conclusion]').inputValue(), 'Nội dung cần giữ khi nguồn báo cáo được cập nhật.');
    assert.deepEqual(await Promise.all(fields.slice(1).map(name => editor.locator(`[name=${name}]`).inputValue())), draftFields.slice(1));
    assert.equal(await editor.getByRole('button', { name: 'Phân tích', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await historyEditor.count(), 0);
    await history.getByRole('button', { name: 'Xem xét phân tích', exact: true }).click();
    await historyEditor.locator('[name=conclusion]').waitFor();
    await machine.selectOption('');
    await preview.getByRole('status').getByText('Chưa ký', { exact: true }).waitFor();
    assert.equal(await preview.getByRole('button', { name: 'Trở về bản đang sửa', exact: true }).count(), 0);
    await machine.selectOption(seed.instrument.id);
    await staleDraft.waitFor();
    assert.equal(await editor.locator('[name=conclusion]').inputValue(), 'Nội dung cần giữ khi nguồn báo cáo được cập nhật.');
    assert(await signAnalysis.isDisabled());
    assert(await preview.getByRole('button', { name: 'In PDF', exact: true }).isDisabled());
    await reports.getByRole('button', { name: 'Giữ nội dung, dùng số liệu mới', exact: true }).click();
    await staleDraft.waitFor({ state: 'hidden' });
    await editor.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
    await page.getByRole('dialog', { name: 'Bỏ bản nháp', exact: true }).getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
    await preview.getByText('Cần xem xét lại', { exact: true }).waitFor();
    assert.match(await paper.innerText(), /z=2.8/);
    await page.evaluate(async instrumentId => {
      const result = await window.qcApi.saveTest({ data: { name: 'Xét nghiệm chưa bao phủ', instrumentId } });
      if (!result.ok) throw new Error(result.error.message);
    }, seed.instrument.id);
    await page.selectOption('#eqa-report-round', '');
    await editor.locator('[name=conclusion]').fill('Đã xem xét kết quả và toàn bộ phạm vi bao phủ ngoại kiểm.');
    await editor.locator('[name=communication]').fill('Đã thông báo kế hoạch theo dõi cho nhân viên trong khoa.');
    await editor.locator('[name=warningNote]').fill('Đã xem xét các cảnh báo và lên kế hoạch theo dõi.');
    // Phiếu năm chỉ ký được khi mọi đợt của phạm vi đã ký đủ hai bước.
    await editor.getByRole('button', { name: 'Ký phiếu hệ thống', exact: true }).click();
    const unsigned = page.getByRole('alertdialog').filter({ hasText: /Còn 2 đợt chưa ký đủ sơ khởi và phân tích: ĐỢT 01; ĐỢT 02\./ });
    await unsigned.waitFor();
    await unsigned.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
    await page.evaluate(async ({ rounds, instrumentId, today, userId }) => {
      // Hai đợt liên tiếp vượt 2 SD cùng phía: đợt sau bắt buộc có hồ sơ khắc phục trước khi ký phân tích.
      const resultId = (await window.qcApi.getEqaRound(rounds[1].id)).results.find(r => r.z_official === 2.5).id;
      const evidence = await window.qcApi.getEqaCorrectiveEvidence({ resultId });
      const nce = await window.qcApi.createNce({ data: { source: 'eqa', eqaResultId: resultId, expectedEqaFingerprint: evidence.fingerprint, eqaRunDate: today,
        description: 'Hai đợt liên tiếp lệch cùng phía.', correction: 'Đã đối chiếu báo cáo và dữ liệu gốc.', holdResults: false, detectedAt: today, ownerUserId: userId } });
      if (!nce.ok) throw new Error(nce.error.message);
      for (const { id, program_id, year } of rounds) for (const kind of ['preliminary_review', 'analysis_review']) {
        const report = await window.qcApi.getEqaReport({ programId: program_id, year, roundId: id, instrumentId });
        const result = await window.qcApi.reviewEqaReport({ data: { scope: report.scope, expectedFingerprint: report.fingerprint, expectedEvidence: report.evidence_key,
          expectedReviewId: report.reviews[0]?.id ?? '', kind, conclusion: 'Đã đối chiếu toàn bộ báo cáo của đợt.', communication: 'Đã truyền đạt cho tổ chuyên môn.',
          warningNote: 'Đã ghi nhận và theo dõi cảnh báo.', receivedDate: today, nextReviewDate: '', assessment: 'appropriate', carDecision: 'proposed', alternatives: [] } });
        if (!result.ok) throw new Error(result.error.message);
      }
    }, { rounds: [seed.round, seed.other], instrumentId: seed.instrument.id, today: seed.today, userId: await page.evaluate(async () => (await window.qcApi.listNceUsers())[0].id) });
    await paper.getByText(/2\/2 đợt/).waitFor();
    assert.equal(await staleDraft.count(), 0, 'ký từng đợt không buộc soạn lại phiếu năm');
    await editor.getByRole('button', { name: 'Ký phiếu hệ thống', exact: true }).click();
    // Có kết quả bắt buộc điều tra thì phiếu năm phải ghi đề xuất khắc phục.
    await editor.locator('[name=carDecision][aria-invalid=true]').waitFor();
    await editor.locator('[name=carDecision]').selectOption('proposed');
    await editor.getByRole('button', { name: 'Ký phiếu hệ thống', exact: true }).click();
    await editor.locator('#eqa-appointment .date-text[aria-invalid=true]').waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0, 'phiếu hệ thống thiếu ngày hẹn không mở xác nhận ký');
    await editor.getByLabel('Ngày hẹn xem xét tiếp theo', { exact: true }).fill('2099-01-01');
    await editor.getByLabel('Ngày hẹn xem xét tiếp theo', { exact: true }).press('Tab');
    const coverage = editor.locator('.eqa-coverage-fields');
    await coverage.getByLabel('Phương pháp thay thế').fill('So sánh liên phòng');
    await coverage.getByLabel('Lý do').fill('xx');
    await coverage.getByLabel('Kết quả').fill('Đã đối chiếu kết quả');
    await editor.getByRole('button', { name: 'Ký phiếu hệ thống', exact: true }).click();
    await coverage.locator('[name^="reason-"][aria-invalid=true]').waitFor();
    await coverage.getByLabel('Lý do').fill('Chưa đăng ký được mẫu phù hợp');
    await editor.getByRole('button', { name: 'Ký phiếu hệ thống', exact: true }).click();
    await page.getByRole('button', { name: 'Xác nhận ký', exact: true }).click();
    await preview.getByRole('status').getByText('Đã ký', { exact: true }).waitFor();
    await openHistory();
    await history.getByRole('button', { name: 'Xem xét hệ thống', exact: true }).click();
    await historyEditor.locator('[name=conclusion]').waitFor();
    assert.equal(await historyEditor.locator('[name=conclusion]').inputValue(), 'Đã xem xét kết quả và toàn bộ phạm vi bao phủ ngoại kiểm.');
    assert.equal(await historyEditor.locator('[name=nextReviewDate]').inputValue(), '2099-01-01');
    assert(await historyEditor.locator('[name=nextReviewDate]').isDisabled());
    assert.equal(await historyEditor.getByLabel('Lý do', { exact: true }).inputValue(), 'Chưa đăng ký được mẫu phù hợp');
    assert(await historyEditor.getByLabel('Phương pháp thay thế').isDisabled());
    await preview.getByRole('button', { name: 'Trở về bản đang sửa', exact: true }).click();
    // Huỷ đợt đã chọn ở máy khác không được mở nhầm phiếu của đợt còn lại.
    await page.selectOption('#eqa-report-round', seed.other.id);
    await paper.getByText(/ĐỢT 02/).first().waitFor();
    await page.evaluate(async id => {
      const { round } = await window.qcApi.getEqaRound(id);
      const result = await window.qcApi.cancelEqaRound({ data: {
        id, expectedVersion: round.row_version, reason: 'Kiểm tra chọn đúng phiếu sau khi huỷ đợt',
      } });
      if (!result.ok) throw new Error(result.error.message);
    }, seed.other.id);
    await reports.getByText('Đợt báo cáo không còn trong phạm vi', { exact: true }).waitFor();
    assert.equal(await preview.count(), 0);
    assert.equal(await editor.count(), 0);
    await page.selectOption('#eqa-report-round', seed.round.id);
    await paper.getByText(/ĐỢT 01/).first().waitFor();
    assert.deepEqual(errors, []);
    assert.equal(await reports.getByRole('button', { name: /^(Dữ liệu gốc|Tệp nguồn)$/ }).count(), 0);
    console.log(`Ảnh và báo cáo kiểm tra: ${userDataDir}`);
  } finally { await app.close(); }
});
