import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest, selectSeededTest, todayIn } from './helpers.mjs';

test('Chạy lại không lấp lần cũ, bỏ thông tin nổi cũ và phân biệt đã đo với chưa đo', async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const date = await todayIn(page);
    const add = async (level, val, n) => {
      const result = await page.evaluate(data => window.qcApi.addPoint({ data }), { testId, date, level, val, runId: date + '-' + n });
      assert.ok(result.ok, JSON.stringify(result.error));
      return result.data;
    };
    const one = await add(1, 5, 1);
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    const row = page.locator('.qc-sheet tr.today');
    const cell = i => row.locator('td').nth(i);
    await row.getByText('Chưa đủ mức', { exact: true }).waitFor();
    const chart = page.locator('[data-entry-section="charts"] canvas').first();
    await chart.scrollIntoViewIfNeeded();
    const rect = await chart.boundingBox();
    await chart.hover({ position: { x: rect.width / 2 - 11, y: rect.height / 2 - 7 } });
    const tip = page.locator('.qc-chart-tooltip');
    await tip.waitFor();
    await add(2, 17, 1);
    await row.getByText('R', { exact: true }).waitFor();
    await tip.waitFor({ state: 'hidden' });
    await page.locator('.range-band-body').filter({ hasText: 'Chưa có điểm đủ điều kiện thống kê' }).waitFor();
    const r = await page.evaluate(data => window.qcApi.voidPoint({ data }), {
      pointId: one.id, kind: 'data-entry', reason: 'Đối chiếu sổ phát hiện gõ nhầm điểm mức 1',
    });
    assert.ok(r.ok, JSON.stringify(r.error));
    await add(1, 5, 2);
    await add(2, 17, 2);
    await cell(1).locator('select.qc-run-choice').waitFor();
    for (const [level, val] of [[1, '5.1'], [2, '15.1']]) {
      const input = cell(level).locator('input');
      await input.fill(val);
      await input.press('Tab');
      await cell(level).locator('b.qc-value-cell').filter({ hasText: val }).waitFor();
    }
    await row.getByText('A', { exact: true }).waitFor();
    const runs = await page.evaluate(id => Promise.all([1, 2].map(async level =>
      (await window.qcApi.queryPoints(id, level)).at(-1).run_id)), testId);
    assert.deepEqual(runs, [date + '-3', date + '-3']);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Điểm trong khoảng xem ghép đúng ngày và lần chạy khi thiếu mức, huỷ và nhập lại', async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const today = await todayIn(page);
    await page.evaluate(async ({ testId, today }) => {
      for (let i = 10; i >= 0; i--) {
        const date = new Date(Date.parse(today) - i * 86400000).toISOString().slice(0, 10);
        for (const [level, val] of [[1, 5], [2, 15]]) {
          const result = await window.qcApi.addPoint({ data: { testId, date, level, val } });
          if (!result.ok) throw new Error(JSON.stringify(result.error));
        }
      }
      for (const [run, level, val] of [[10, 2, 15.1], [2, 1, 5.1]]) {
        const result = await window.qcApi.addPoint({ data: { testId, date: today, runId: today + '-' + run, level, val } });
        if (!result.ok) throw new Error(JSON.stringify(result.error));
      }
    }, { testId, today });
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    const cards = page.locator('.qc-table-card');
    const first = cards.nth(0);
    const second = cards.nth(1);
    const panel = page.locator('[data-entry-section="points"]');
    const pager = panel.getByRole('navigation');
    const latest = '1–10 / 13 lần chạy';
    const checkAligned = async count => {
      const positions = await cards.evaluateAll(items => items.map(card => Array.from(card.querySelectorAll('tbody tr'), row => {
        const rect = row.getBoundingClientRect();
        return [row.cells[0].innerText, rect.top, rect.bottom];
      })));
      assert.equal(positions[0].length, count);
      assert.deepEqual(positions[0], positions[1]);
    };
    const dateText = today.split('-').reverse().join('/');
    const charts = page.locator('[data-entry-section="charts"]');
    await pager.getByText(latest, { exact: true }).waitFor();
    // Khi xếp dọc, cả hai bảng vẫn phải có cùng thứ tự ngày và lần chạy.
    assert.deepEqual(await first.locator('tbody td:first-child').allInnerTexts(), await second.locator('tbody td:first-child').allInnerTexts());
    await resizeAndWaitForLayout(page, 1920, 960);
    await checkAligned(10);
    // Ngày mới nhất ở dòng đầu trang 1, cùng ngày thì lần chạy sau đứng trước.
    assert.ok((await first.locator('tbody td:first-child').first().innerText()).startsWith(dateText));
    const dates = await first.locator('tbody td:first-child').allInnerTexts();
    assert.deepEqual(dates.slice(0, 3), [dateText + '-10', dateText + '-2', dateText + '-1']);
    assert.ok(dates.slice(3).every(date => date.length === 10));
    assert.equal(await first.locator('tbody tr').first().locator('td').nth(1).innerText(), '—');
    assert.equal(await second.locator('tbody tr').nth(1).locator('button').count(), 0);
    assert.equal(await second.locator('tbody tr').nth(1).locator('td').nth(3).innerText(), '—');
    const stats = await first.locator('.qc-cumulative').innerText();
    const chartCounts = await charts.locator('.lj-point-count').allTextContents();
    assert.match(chartCounts[0], /12 điểm/);
    await pager.getByRole('button', { name: 'Trang sau' }).click();
    await checkAligned(3);
    assert.equal(await pager.getByRole('status').innerText(), '11–13 / 13 lần chạy');
    const oldest = new Date(Date.parse(today) - 10 * 86400000).toISOString().slice(0, 10);
    assert.equal(await first.locator('tbody td:first-child').last().innerText(), oldest.split('-').reverse().join('/'));
    assert.equal(await first.locator('.qc-cumulative').innerText(), stats);
    assert.deepEqual(await charts.locator('.lj-point-count').allTextContents(), chartCounts);
    await pager.getByRole('button', { name: 'Trang trước' }).click();
    assert.equal(await pager.getByRole('status').innerText(), latest);
    await pager.getByRole('button', { name: 'Trang sau' }).click();

    await charts.getByRole('button', { name: '7 ngày', exact: true }).click();
    await first.getByText('8 điểm trong khoảng', { exact: true }).waitFor();
    await checkAligned(9);
    assert.deepEqual(await charts.locator('.lj-point-count').allTextContents(), ['8 điểm', '8 điểm']);
    assert.equal(await pager.count(), 0);
    assert.equal(await first.locator('.qc-cumulative').innerText(), stats);
    await charts.getByRole('button', { name: '30 ngày', exact: true }).click();
    await pager.getByText(latest, { exact: true }).waitFor();
    assert.equal(await page.locator('.qc-sheet-title').count(), 1);

    await first.getByRole('button', { name: `Huỷ điểm QC ngày ${dateText} · Lần 1`, exact: true }).click();
    const dialog = page.locator('.modal[role=dialog]', { hasText: 'Huỷ điểm QC' });
    const summary = await dialog.locator('.void-point-summary').innerText();
    assert.ok(summary.includes('Lần chạy ' + today + '-1') && summary.includes('Lô '), summary);
    await dialog.locator('#voidKindInput').selectOption('data-entry');
    await dialog.locator('#voidReasonInput').fill('Gõ nhầm giá trị khi nhập tay.');
    await dialog.getByRole('button', { name: 'Huỷ điểm này' }).click();
    await page.locator('.qc-voided-table').getByText(dateText, { exact: true }).waitFor();
    assert.equal(await page.locator('.qc-sheet-title').count(), 1);
    await checkAligned(10);
    const firstRun = first.locator('tbody tr').nth(2);
    assert.equal(await firstRun.locator('td').first().innerText(), dateText + '-1');
    assert.equal(await firstRun.locator('td').nth(3).innerText(), 'Đã huỷ');
    assert.equal(await firstRun.locator('button').count(), 0);
    assert.equal(await first.locator('.qc-table-count').innerText(), '11 điểm trong khoảng');
    assert.equal(await second.locator('.qc-table-count').innerText(), '12 điểm trong khoảng');
    assert.equal(await pager.getByRole('status').innerText(), latest);

    // Đóng khoảng tại hôm qua. Bảng tháng vẫn giữ điểm hôm nay, nhưng cả
    // biểu đồ, phân trang và lịch sử huỷ chỉ lấy dữ liệu trong khoảng mới.
    const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
    const to = charts.getByRole('textbox', { name: 'Đến ngày', exact: true });
    await to.fill(yesterday.split('-').reverse().join('/'));
    await to.press('Enter');
    await first.getByText('10 điểm trong khoảng', { exact: true }).waitFor();
    assert.deepEqual(await charts.locator('.lj-point-count').allTextContents(), ['10 điểm', '10 điểm']);
    assert.equal(await page.locator('.qc-sheet tr.today .qc-value-cell').count(), 3);
    assert.equal(await panel.locator('.qc-voided-table').count(), 0);
    assert.equal(await pager.count(), 0);
    await checkAligned(10);
    await charts.getByRole('button', { name: '30 ngày', exact: true }).click();
    await pager.getByText(latest, { exact: true }).waitFor();
    await firstRun.getByText('Đã huỷ', { exact: true }).waitFor();

    const added = await page.evaluate(data => window.qcApi.addPoint({ data }), { testId, date: today, level: 1, val: 5 });
    assert.ok(added.ok, JSON.stringify(added.error));
    await firstRun.getByRole('button').waitFor();
    assert.equal(await first.getByText('Đã huỷ', { exact: true }).count(), 0);
    assert.equal(await page.locator('.qc-voided-table tbody tr').count(), 1);
    await checkAligned(10);
    const rejected = await page.evaluate(data => window.qcApi.addPoint({ data }), { testId, date: today, runId: today + '-2', level: 2, val: 17.1 });
    assert.ok(rejected.ok, JSON.stringify(rejected.error));
    await first.locator('.qc-run-excluded').waitFor();
    assert.equal(await first.locator('.qc-run-excluded').innerText(), 'Bị loại ở Mức 2');
    await checkAligned(10);
    // Không đủ 520px mỗi thẻ thì xếp dọc: cùng thứ tự dòng và không cột nào bị che.
    await resizeAndWaitForLayout(page, 1560, 820);
    const stacked = await cards.evaluateAll(items => items.map(card => ({
      top: card.getBoundingClientRect().top, hidden: card.scrollWidth - card.clientWidth,
      dates: Array.from(card.querySelectorAll('tbody tr'), row => row.cells[0].innerText),
    })));
    assert.ok(stacked[1].top > stacked[0].top);
    assert.ok(stacked.every(card => card.hidden <= 0));
    assert.deepEqual(stacked[0].dates, stacked[1].dates);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
