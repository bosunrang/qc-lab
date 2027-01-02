import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';

test('đợt báo cáo ngoại kiểm: bộ lọc máy riêng mặc định tất cả, mỗi dòng mở đúng máy', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const data = await page.evaluate(async () => {
      const api = window.qcApi, must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const machines = [], mappings = [], rows = [];
      for (const [name, zs] of [['Máy khí máu 1', [0, 1]], ['Máy khí máu 2', [0, 2.5, 3.5]]]) {
        const machine = must(await api.saveInstrument({ data: { name } }));
        machines.push(machine);
        for (const [index, z] of zs.entries()) {
          const code = `T${index + 1}`;
          must(await api.saveTest({ data: { name: `Thông số ${index + 1}`, instrumentIds: [machine.id], analyteId: code, unit: 'mmHg' } }));
          const assay = (await api.listTests()).find(t => t.instrument_id === machine.id && t.analyte_id === code);
          mappings.push({ code, instrument: name, testId: assay.id });
          rows.push({ ref: `${machine.id}-${code}`, code, instrument: name, sample: 'A', unit: 'mmHg', result: 100 + z, assigned: 100, sigmaP: 1, zProvider: z, peer: {} });
        }
      }
      const rounds = [];
      let focusedResultId;
      for (const [number, machineNames, cancelled] of [[1, machines.map(m => m.name), false], [2, [machines[0].name], false], [3, [machines[1].name], false], [4, machines.map(m => m.name), true], [5, [machines[0].name], true]]) {
        let view = must(await api.importEqaRound({ data: {
          source: 'pdf', sourceName: `bao-cao-${number}.pdf`,
          round: { program: 'Ngoại kiểm khí máu', provider: 'Kiểm thử', programCode: 'BG', unitCode: 'TEST', year: 2026, round: `ĐỢT ${number}`, reportDate: `2026-0${number}-20` },
          rows: rows.filter(row => machineNames.includes(row.instrument)), mappings,
        } }));
        if (cancelled) view = must(await api.cancelEqaRound({ data: { id: view.round.id, expectedVersion: view.round.row_version, reason: 'Huỷ báo cáo để kiểm tra đúng phạm vi máy' } }));
        if (number === 1) focusedResultId = view.results.find(row => row.instrument_id === machines[1].id).id;
        rounds.push(view.round);
      }
      must(await api.saveEqaSchedule({ data: { programId: rounds[0].program_id, provider: 'Kiểm thử', year: 2026, round: 'ĐỢT 1', receiveDate: '', runDate: '2026-11-18', dueDate: '2026-11-20', assignee: '', note: '', instrumentIds: [machines[0].id] } }));
      must(await api.importEqaRound({ data: {
        source: 'pdf', sourceName: 'bao-cao-2025.pdf',
        round: { program: 'Ngoại kiểm khí máu', provider: 'Kiểm thử', programCode: 'BG', unitCode: 'TEST', year: 2025, round: 'ĐỢT 1', reportDate: '2025-01-20' },
        rows: rows.filter(row => row.instrument === machines[1].name), mappings,
      } }));
      return { machines, rounds, focusedResultId, programId: rounds[0].program_id };
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openPage(page, 'Phân tích ngoại kiểm');
    const list = page.getByRole('region', { name: 'Danh sách đợt ngoại kiểm', exact: true });
    const topMachine = page.locator('#eqa-scope-machine');
    const reportMachine = list.getByRole('combobox', { name: 'Lọc máy trong danh sách đợt báo cáo' });
    const reportRound = list.getByRole('combobox', { name: 'Lọc đợt trong danh sách đợt báo cáo' });
    const reviewsView = list.getByRole('button', { name: 'Phiếu xem xét', exact: true });
    const resultsView = list.getByRole('button', { name: 'Kết quả', exact: true });
    const summaries = list.locator('tr.eqa-round-summary');
    const machineRows = list.locator('tr.eqa-round-machine');
    const toggle = list.getByRole('button', { name: 'Đợt 1', exact: true });
    const sharedSummary = summaries.filter({ has: page.getByRole('button', { name: 'Đợt 1', exact: true }) });
    const sharedRow = machineName => machineRows.filter({ hasText: machineName });
    const openShared = async () => {
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
      await sharedSummary.locator('[aria-expanded="true"]').waitFor();
      await machineRows.first().waitFor();
    };
    await summaries.first().waitFor();
    assert.equal(await reviewsView.getAttribute('aria-pressed'), 'true', 'lần đầu mở danh sách dùng Phiếu xem xét');
    assert.equal(await topMachine.inputValue(), data.machines[0].id);
    assert.equal(await reportMachine.inputValue(), '', 'danh sách đợt mặc định Tất cả máy');
    assert.equal(await summaries.count(), 3, 'đợt chung chỉ tính một lần');
    assert.equal(await summaries.first().locator('button[aria-expanded="true"]').count(), 1);
    await openShared();
    assert.equal(await machineRows.count(), 2);
    assert.equal(await sharedSummary.locator('.eqa-round-total').innerText(), '5');
    await sharedSummary.getByText('0/2 đã ký', { exact: true }).waitFor();
    await sharedRow(data.machines[0].name).getByText('Mẫu A', { exact: true }).waitFor();
    await list.screenshot({ path: path.join(userDataDir, 'eqa-round-reviews.png') });
    await toggle.click();
    await machineRows.first().waitFor({ state: 'detached' });
    assert.equal(await summaries.locator('[aria-expanded="true"]').count(), 0);
    assert.equal(await reportRound.inputValue(), '', 'mặc định Tất cả đợt');
    await page.getByRole('button', { name: 'Phân tích chuyên sâu', exact: true }).click();
    const advanced = page.getByRole('dialog', { name: /Phân tích chuyên sâu/ });
    await advanced.locator('[data-eqa-chart=pct] canvas').first().waitFor();
    const paired = advanced.getByRole('table', { name: 'So sánh với Máy khí máu 2' });
    await paired.waitFor();
    assert.deepEqual(await paired.locator('tbody tr td:nth-child(2)').allTextContents(), ['1/2', '1/2']);
    await advanced.getByText('Chi tiết ghép mẫu với Máy khí máu 2', { exact: true }).click();
    const details = advanced.getByRole('table', { name: 'Chi tiết ghép mẫu với Máy khí máu 2' });
    assert.deepEqual(await details.locator('tbody tr td:last-child').allTextContents(), ['Đã ghép', 'Chỉ có trên một máy', 'Chỉ có trên một máy']);
    await advanced.getByRole('button', { name: 'So sánh máy' }).click();
    await page.screenshot({ path: path.join(process.env.QCLAB_EQA_SCREENSHOT_DIR || userDataDir, 'eqa-advanced-pairs.png') });
    const day = advanced.getByLabel('Ngày sự kiện', { exact: true });
    await day.fill('17/11/2026');
    await day.press('Tab');
    await advanced.getByText(/Đã loại 1 mẫu thiếu ngày chạy/).waitFor();
    assert.deepEqual(await advanced.getByRole('table', { name: 'Đối chiếu trước và sau' }).locator('tbody tr td:nth-child(2)').allTextContents(), ['0/0', '1/1']);
    await advanced.getByRole('table', { name: 'Cảnh báo lặp lại' }).getByRole('button', { name: /Thông số 2/ }).click();
    await advanced.locator('.eqa-series-caption').getByText(/ĐỢT 3 · Mẫu A/).waitFor();
    const search = advanced.getByRole('combobox', { name: 'Xét nghiệm và máy' });
    assert.match(await search.inputValue(), /Máy khí máu 2/);
    await search.click();
    assert.equal(await advanced.getByRole('listbox').getByRole('option').count(), 5);
    // Chữ số máy khác chữ số trong mã để kiểm tra hai từ khoá độc lập.
    await search.fill('t2 may khi mau 1');
    assert.equal(await advanced.getByRole('listbox').getByRole('option').count(), 1);
    await search.press('Enter');
    assert.match(await search.inputValue(), /Thông số 2 · Máy khí máu 1/);
    await search.fill('thong so 2 may khi mau 2');
    await advanced.getByRole('option', { name: /Thông số 2 · Máy khí máu 2/ }).click();
    assert.match(await search.inputValue(), /Máy khí máu 2/);
    assert.equal(await topMachine.inputValue(), data.machines[0].id, 'đổi máy trong ngăn phân tích giữ nguyên máy trên Tổng quan');
    await advanced.getByRole('button', { name: 'Đóng', exact: true }).last().click();
    await reportRound.selectOption(data.rounds[0].id);
    await summaries.nth(1).waitFor({ state: 'detached' });
    assert.equal(await summaries.count(), 1);
    assert.equal(await machineRows.count(), 2, 'đợt 1 hiện đúng cả hai máy');
    await reportMachine.selectOption(data.machines[1].id);
    await machineRows.nth(1).waitFor({ state: 'detached' });
    assert.equal(await summaries.count(), 1, 'kết hợp bộ lọc đợt và máy');
    assert.equal(await sharedSummary.locator('.eqa-round-total').innerText(), '3');
    await reportRound.selectOption(data.rounds[1].id);
    await list.getByText('Không có đợt báo cáo khớp bộ lọc', { exact: true }).waitFor();
    assert.equal(await summaries.count(), 0, 'không hiện đợt khác khi máy chưa có dữ liệu của đợt đã chọn');
    assert.equal(await reportRound.inputValue(), data.rounds[1].id);
    await list.getByRole('button', { name: 'Xoá bộ lọc đợt và máy' }).click();
    await summaries.nth(2).waitFor();
    assert.equal(await reportRound.inputValue(), '');
    assert.equal(await reportMachine.inputValue(), '');
    assert.equal(await summaries.count(), 3);
    await reportRound.selectOption(data.rounds[1].id);
    await reportMachine.selectOption(data.machines[0].id);
    assert.equal(await summaries.count(), 1);
    assert.equal(await topMachine.inputValue(), data.machines[0].id, 'bộ lọc đợt không đổi phạm vi z-score');
    await reportRound.selectOption('');
    await reportMachine.selectOption('');
    await openShared();
    await sharedRow(data.machines[0].name).getByText('2 kết quả', { exact: true }).waitFor();
    await sharedRow(data.machines[1].name).getByText('3 kết quả', { exact: true }).waitFor();
    // Mở một dòng máy 2 ngay khi bộ lọc Tổng quan vẫn đang chọn máy 1.
    await sharedRow(data.machines[1].name).getByRole('button', { name: 'Xem', exact: true }).click();
    await page.locator('.eqa-overview-summary').getByText('1/3 kết quả', { exact: true }).waitFor();
    assert.equal(await page.locator('#eqaInstrument').count(), 0);
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await reportMachine.waitFor();
    assert.equal(await reportMachine.inputValue(), '');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true', 'quay lại giữ đợt đang mở');
    await reportRound.selectOption(data.rounds[0].id);
    await sharedRow(data.machines[1].name).getByRole('button', { name: 'Xem', exact: true }).click();
    await page.locator('.eqa-overview-summary').getByText('1/3 kết quả', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await reportRound.waitFor();
    assert.equal(await reportRound.inputValue(), data.rounds[0].id, 'quay lại giữ bộ lọc đợt');
    await reportRound.selectOption('');
    await topMachine.selectOption(data.machines[1].id);
    assert.equal(await summaries.count(), 3, 'đổi máy z-score không lọc danh sách đợt');
    await topMachine.selectOption(data.machines[0].id);
    await reportMachine.selectOption(data.machines[1].id);
    await openShared();
    await sharedRow(data.machines[1].name).waitFor();
    assert.equal(await topMachine.inputValue(), data.machines[0].id, 'bộ lọc danh sách không đổi máy của z-score');
    assert.equal(await summaries.count(), 2);
    const machineRow = sharedRow(data.machines[1].name);
    await machineRow.scrollIntoViewIfNeeded();
    await sharedSummary.getByRole('button', { name: /Phiếu tổng hợp.*Chưa ký/ }).click();
    await page.locator('.eqa-report-editor').getByRole('heading', { name: 'Phiếu tổng hợp', exact: true }).waitFor();
    assert.equal(await page.locator('#eqa-report-round').inputValue(), data.rounds[0].id);
    await page.getByRole('group', { name: 'Chế độ xem ngoại kiểm' }).getByRole('button', { name: 'Tổng quan', exact: true }).click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true', 'mở phiếu tổng hợp giữ đợt đang xem');
    await machineRow.getByRole('button', { name: /Máy khí máu 2.*Chưa ký/ }).click();
    await page.locator('.eqa-report-editor').getByRole('heading', { name: 'Máy khí máu 2', exact: true }).waitFor();
    assert.equal(await page.locator('#eqa-report-round').inputValue(), data.rounds[0].id);
    await page.getByRole('group', { name: 'Chế độ xem ngoại kiểm' }).getByRole('button', { name: 'Tổng quan', exact: true }).click();
    assert.equal(await reportMachine.inputValue(), data.machines[1].id);
    await resultsView.click();
    assert.deepEqual((await sharedSummary.locator('td').allInnerTexts()).slice(2), ['3', '1', '1', '1']);
    await machineRow.getByText('1/3 chấp nhận', { exact: true }).waitFor();
    await machineRow.getByText('1 cảnh báo', { exact: true }).waitFor();
    await machineRow.getByText('1 không chấp nhận', { exact: true }).waitFor();
    await reportMachine.selectOption(data.machines[0].id);
    await summaries.nth(2).waitFor({ state: 'detached' });
    assert.equal(await summaries.count(), 2);
    assert.equal(await sharedRow(data.machines[1].name).count(), 0);
    await reportMachine.selectOption('');
    await summaries.nth(2).waitFor();
    assert.equal(await summaries.count(), 3);
    assert.deepEqual((await sharedSummary.locator('td').allInnerTexts()).slice(2), ['5', '3', '1', '1']);
    for (const width of [1440, 820]) {
      await page.setViewportSize({ width, height: 900 });
      // Lấy cả hai vị trí trong cùng khung hình khi ứng dụng đang khôi phục vị trí cuộn.
      const positions = await list.getByRole('combobox').evaluateAll(fields => fields.map(field => field.getBoundingClientRect().top));
      assert.equal(positions.length, 2);
      assert.equal(positions[0], positions[1], 'hai bộ lọc luôn cùng hàng');
      assert(await reportMachine.evaluate(el => {
        const box = el.getBoundingClientRect(), head = el.closest('.panel-head').getBoundingClientRect();
        return box.left >= head.left && box.right <= head.right && box.top >= head.top && box.bottom <= head.bottom;
      }), 'ô chọn máy nằm gọn trong tiêu đề bảng');
      assert(await reportRound.evaluate(el => {
        const box = el.getBoundingClientRect(), head = el.closest('.panel-head').getBoundingClientRect();
        return box.left >= head.left && box.right <= head.right && box.top >= head.top && box.bottom <= head.bottom;
      }), 'ô chọn đợt nằm gọn trong tiêu đề bảng');
      await list.screenshot({ path: path.join(userDataDir, `eqa-round-machine-filter-${width}.png`) });
    }
    await reportMachine.selectOption(data.machines[1].id);
    await reportRound.selectOption(data.rounds[0].id);
    await page.reload();
    await reportMachine.waitFor();
    assert.equal(await reportMachine.inputValue(), data.machines[1].id, 'tải lại giữ bộ lọc danh sách');
    assert.equal(await reportRound.inputValue(), data.rounds[0].id, 'tải lại giữ bộ lọc đợt');
    assert.equal(await resultsView.getAttribute('aria-pressed'), 'true', 'tải lại giữ chế độ Kết quả');
    await list.getByRole('columnheader', { name: 'Không chấp nhận', exact: true }).waitFor();
    await page.locator('#eqa-scope-year').selectOption('2025');
    await summaries.first().waitFor();
    assert.equal(await reportMachine.inputValue(), '', 'đổi năm đặt lại Tất cả máy');
    assert.equal(await reportRound.inputValue(), '', 'đổi năm đặt lại Tất cả đợt');
    assert.equal(await resultsView.getAttribute('aria-pressed'), 'true', 'đổi năm không đặt lại chế độ xem');
    assert.equal(await summaries.count(), 1);
    await page.locator('#eqa-scope-year').selectOption('2026');
    assert.equal(await reportMachine.inputValue(), '');
    await reportMachine.selectOption(data.machines[1].id);
    await list.getByRole('checkbox', { name: 'Hiện đợt đã huỷ' }).check();
    assert.equal(await summaries.count(), 3, 'chỉ thêm đợt đã huỷ có máy 2');
    await reportRound.selectOption(data.rounds[3].id);
    await page.reload();
    await reportRound.waitFor();
    assert.equal(await list.getByRole('checkbox', { name: 'Hiện đợt đã huỷ' }).isChecked(), true, 'tải lại giữ trạng thái xem đợt đã huỷ');
    assert.equal(await reportRound.inputValue(), data.rounds[3].id, 'không tự bỏ bộ lọc đợt đã huỷ');
    assert.equal(await summaries.count(), 1);
    await list.getByRole('button', { name: 'Xem', exact: true }).click();
    await page.locator('.eqa-overview-summary').getByText('1/3 kết quả', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await reportRound.waitFor();
    assert.equal(await reportRound.inputValue(), data.rounds[3].id, 'quay lại giữ đợt đã huỷ đang xem');
    assert.equal(await resultsView.getAttribute('aria-pressed'), 'true', 'mở chi tiết rồi quay lại vẫn ở Kết quả');
    await list.getByRole('checkbox', { name: 'Hiện đợt đã huỷ' }).uncheck();
    assert.equal(await reportRound.inputValue(), '', 'ẩn đợt đã huỷ thì xoá lựa chọn đợt đã huỷ');
    assert.equal(await summaries.count(), 2);
    await list.getByRole('checkbox', { name: 'Hiện đợt đã huỷ' }).check();
    await page.getByRole('combobox', { name: 'Lọc xét nghiệm trong bảng tổng hợp z-score' }).selectOption('rej');
    assert.equal(await summaries.count(), 3, 'lọc xếp loại không đổi danh sách đợt');
    await openShared();
    await sharedRow(data.machines[1].name).getByRole('button', { name: 'Xem', exact: true }).click();
    const results = page.locator('.eqa-results-table');
    await results.locator('tbody>tr').first().waitFor();
    assert.equal(await page.locator('#eqaInstrument').count(), 0);
    assert.equal(await results.locator('tbody>tr').count(), 3);
    await page.locator('.eqa-overview-summary').getByText('1/3 kết quả', { exact: true }).waitFor();
    const info = page.getByRole('region', { name: 'Thông tin đợt', exact: true });
    assert.match(await info.innerText(), /Máy khí máu 2/);
    assert.doesNotMatch(await info.innerText(), /Máy khí máu 1/);
    assert.equal(await info.locator('dl').count(), 0);
    await info.getByRole('button', { name: 'Thông tin đợt', exact: true }).click();
    assert.match(await info.locator('dl').innerText(), /bao-cao-1\.pdf/);
    await info.getByRole('button', { name: /^Lịch sử/ }).click();
    assert.equal(await info.locator('dl').count(), 0);
    await info.getByRole('region', { name: 'Lịch sử đợt' }).getByText('Nhập đợt', { exact: true }).waitFor();
    await info.getByRole('button', { name: 'Thu gọn lịch sử', exact: true }).click();
    assert.equal(await results.locator('tbody > tr[data-eqa-attention="rej"]').count(), 1);
    assert.equal(await results.locator('tbody > tr[data-eqa-attention="warn"]').count(), 1);
    const markers = await results.locator('tbody > tr[data-eqa-attention] > td:first-child')
      .evaluateAll(cells => cells.map(cell => getComputedStyle(cell).boxShadow));
    assert.deepEqual(markers, ['none', 'none'], 'không vẽ vạch màu cạnh tên xét nghiệm trong bảng kết quả của đợt');
    const panel = page.getByRole('region', { name: 'Kết quả ngoại kiểm', exact: true });
    const filters = panel.getByRole('group', { name: 'Lọc kết quả', exact: true });
    assert.equal(await panel.getByRole('button', { name: /^Cần xem/ }).count(), 0);
    assert.deepEqual(await filters.getByRole('button').allInnerTexts(), ['Chấp nhận (1)', 'Cảnh báo (1)', 'Không chấp nhận (1)', 'Tất cả (3)']);
    const drawer = page.getByRole('dialog', { name: 'Chi tiết kết quả ngoại kiểm' });
    for (const label of ['Cảnh báo', 'Không chấp nhận']) {
      const filter = filters.getByRole('button', { name: new RegExp('^' + label) });
      await filter.click();
      assert.equal(await results.locator('tr[data-eqa-result]').count(), 1);
      const name = await results.locator('tbody .eqa-test-cell b').innerText();
      await results.getByText(label, { exact: true }).waitFor();
      await results.getByRole('button', { name: 'Chi tiết', exact: true }).click();
      await drawer.getByRole('heading', { name, exact: true }).waitFor();
      assert.equal(await results.locator('tbody>tr').count(), 1, 'không chèn dòng mở rộng vào bảng');
      assert.equal(await drawer.locator('.modal-f').innerText(), 'Đóng', 'chân khung chỉ còn nút Đóng');
      await drawer.getByRole('button', { name: 'Đóng', exact: true }).click();
      assert.equal(await filter.getAttribute('aria-pressed'), 'true', 'đóng khung giữ bộ lọc đang chọn');
    }
    await filters.getByRole('button', { name: /^Tất cả/ }).click();
    assert.equal(await results.locator('tr[data-eqa-result]').count(), 3);
    assert.equal(await page.getByRole('region', { name: 'Tổng hợp theo máy', exact: true }).count(), 0);
    assert.equal(await panel.getByRole('combobox').count(), 0, 'xếp loại được chọn trực tiếp trên tiêu đề');
    await page.screenshot({ path: path.join(userDataDir, 'eqa-round-fixed-machine.png') });
    await page.reload();
    await page.locator('.eqa-overview-summary').getByText('1/3 kết quả', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await reportMachine.waitFor();
    assert.equal(await reportMachine.inputValue(), data.machines[1].id, 'quay lại giữ bộ lọc danh sách');
    assert.equal(await resultsView.getAttribute('aria-pressed'), 'true');
    await reviewsView.click();
    await page.reload();
    await list.getByRole('columnheader', { name: 'Phiếu theo máy', exact: true }).waitFor();
    assert.equal(await reviewsView.getAttribute('aria-pressed'), 'true', 'chọn lại Phiếu xem xét thay thế lựa chọn cũ');
    // Máy không có dữ liệu trong đợt không được mở rộng sang máy khác.
    await page.evaluate(({ roundId, machineId }) => { location.hash = `#/eqa?id=${roundId}&machine=${machineId}`; }, { roundId: data.rounds[1].id, machineId: data.machines[1].id });
    await page.getByText('Máy này chưa có kết quả trong đợt', { exact: true }).waitFor();
    assert.equal(await results.count(), 0);
    await page.evaluate(roundId => { location.hash = `#/eqa?id=${roundId}`; }, data.rounds[1].id);
    await page.locator('.eqa-overview-summary').getByText('2/2 kết quả', { exact: true }).waitFor();
    assert.equal(await panel.getByRole('button', { name: /^Cần xem/ }).count(), 0, 'không mời rà soát khi không có lưu ý');
    assert.equal(await results.getByRole('columnheader', { name: 'Xu hướng' }).count(), 0, 'không hiện cột trống');
    await page.evaluate(({ roundId, point }) => { location.hash = `#/eqa?id=${roundId}&point=${point}`; }, { roundId: data.rounds[0].id, point: data.focusedResultId });
    await page.locator('.eqa-overview-summary').getByText('1/3 kết quả', { exact: true }).waitFor();
    await page.evaluate(roundId => { location.hash = `#/eqa?id=${roundId}`; }, data.rounds[0].id);
    await page.getByText('Chọn máy cần xem', { exact: true }).waitFor();
    assert.equal(await results.count(), 0, 'liên kết thiếu máy không gộp kết quả các máy');
    await page.getByRole('button', { name: 'Máy khí máu 1', exact: true }).click();
    await results.first().waitFor();
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await page.locator('.eqa-overview-summary').getByText('1/3 kết quả', { exact: true }).waitFor();
    await page.evaluate(machineId => { location.hash = `#/eqa?view=lich&machine=${machineId}`; }, data.machines[1].id);
    await page.getByRole('button', { name: 'Danh sách', exact: true }).click();
    // Lịch mở theo năm hiện tại, còn đợt mẫu thuộc năm 2026.
    await page.getByRole('combobox', { name: 'Năm trong lịch', exact: true }).selectOption('2026');
    await page.getByRole('button', { name: 'Mở đợt báo cáo', exact: true }).first().click();
    await page.locator('.eqa-overview-summary').getByText('2/2 kết quả', { exact: true }).waitFor();
    assert.match(await page.getByRole('region', { name: 'Thông tin đợt', exact: true }).innerText(), /Máy khí máu 1/);
    await page.evaluate(async (machineId) => {
      for (const round of await window.qcApi.listEqaRounds()) if (round.status === 'open' && round.year === 2026 && round.by_instrument.some(i => i.instrument_id === machineId)) {
        const result = await window.qcApi.cancelEqaRound({ data: { id: round.id, expectedVersion: round.row_version, reason: 'Huỷ các đợt của máy để thử tra cứu lịch sử' } });
        if (!result.ok) throw new Error(JSON.stringify(result.error));
      }
    }, data.machines[0].id);
    await page.evaluate(programId => { location.hash = `#/eqa?year=2026&program=${programId}`; }, data.programId);
    await summaries.first().waitFor();
    assert.equal(await topMachine.inputValue(), data.machines[1].id, 'ưu tiên máy còn đợt đang dùng cho z-score');
    assert.equal(await reportMachine.inputValue(), '');
    await reportMachine.selectOption(data.machines[0].id);
    await list.getByRole('checkbox', { name: 'Hiện đợt đã huỷ' }).check();
    assert.equal(await summaries.count(), 4);
    await page.evaluate(async () => {
      for (const round of await window.qcApi.listEqaRounds()) if (round.status === 'open') {
        const result = await window.qcApi.cancelEqaRound({ data: { id: round.id, expectedVersion: round.row_version, reason: 'Huỷ toàn bộ dữ liệu thử để kiểm tra tra cứu' } });
        if (!result.ok) throw new Error(JSON.stringify(result.error));
      }
    });
    await page.evaluate(({ programId, machineId }) => { location.hash = `#/eqa?year=2026&program=${programId}&machine=${machineId}&roundMachine=${machineId}`; }, { programId: data.programId, machineId: data.machines[1].id });
    await reportMachine.waitFor();
    assert.equal(await reportMachine.inputValue(), data.machines[1].id);
    await list.getByRole('checkbox', { name: 'Hiện đợt đã huỷ' }).check();
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Danh sách đợt ngoại kiểm"] tr.eqa-round-summary').length === 3);
    assert.deepEqual(errors, []);
    console.log(`Ảnh kiểm tra đợt theo máy: ${userDataDir}`);
  } finally { await app.close(); }
});
