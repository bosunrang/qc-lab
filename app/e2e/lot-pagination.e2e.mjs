import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout } from './helpers.mjs';

test('Lô và nhóm lô giữ chân bảng khi cuộn, chuyển trang và lọc độc lập', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await page.evaluate(async () => {
      const api = window.qcApi;
      for (let i = 1; i <= 9; i++) {
        const lotIds = [];
        for (const level of [1, 2]) {
          const lot = await api.saveLot({ data: { lotNo: 'QC-' + i + '-' + level, level } });
          if (!lot.ok) throw new Error(lot.error.message);
          lotIds.push(lot.data.id);
        }
        const group = await api.saveLotGroup({ data: { name: 'Nhóm ' + i, lotIds } });
        if (!group.ok) throw new Error(group.error.message);
      }
    });
    await openPage(page, 'Cấu hình chung');
    await page.locator('#config-label-lots').click();
    const lots = page.getByRole('navigation', { name: 'Phân trang lô QC' });
    const groups = page.getByRole('navigation', { name: 'Phân trang nhóm lô' });
    const left = page.locator('.lot-config-left');
    const right = page.locator('.lot-config-right');
    const next = footer => footer.getByRole('button', { name: 'Trang sau' });
    await lots.getByText('1–10 / 18 lô QC').waitFor();
    await groups.getByText('1–8 / 9 nhóm lô').waitFor();
    assert.equal(await right.locator('.lot-group-card').count(), 8);

    for (const [width, height] of [[1920, 1080], [1024, 720], [1366, 768]]) {
      await resizeAndWaitForLayout(page, width, height);
      for (const footer of [lots, groups]) {
        assert.ok(await footer.evaluate(el => {
          const box = el.getBoundingClientRect();
          const count = el.querySelector('[role=status]').getBoundingClientRect();
          const arrows = el.querySelector('div').getBoundingClientRect();
          return box.bottom <= innerHeight && box.top >= 0 && count.right < arrows.left
            && Math.abs(count.top + count.bottom - arrows.top - arrows.bottom) < 2
            && el.contains(document.elementFromPoint(box.left + 5, box.top + 5));
        }), 'Khoảng kết quả và nút phân trang phải nằm trên một hàng trong cửa sổ ' + width);
      }
    }
    const before = await lots.boundingBox();
    assert.equal(before.y, (await groups.boundingBox()).y);
    for (const list of [left, right]) {
      assert.ok(await list.evaluate(el => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop > 0;
      }));
    }
    assert.deepEqual(await lots.boundingBox(), before);
    await next(lots).click();
    await lots.getByText('11–18 / 18 lô QC').waitFor();
    assert.equal(await left.evaluate(el => el.scrollTop), 0);
    assert.ok(await right.evaluate(el => el.scrollTop > 0));
    await next(groups).click();
    await groups.getByText('9–9 / 9 nhóm lô').waitFor();
    assert.equal(await right.locator('.lot-group-card').count(), 1);
    assert.ok(await next(groups).isDisabled());
    const search = page.getByRole('textbox', { name: 'Tìm nhóm lô QC' });
    await search.fill('QC-1-');
    await groups.getByText('1–1 / 1 nhóm lô').waitFor();
    await search.fill('không tồn tại');
    await groups.getByText('0–0 / 0 nhóm lô').waitFor();
    assert.equal(await groups.locator('button:disabled').count(), 2);
    await search.clear();
    await groups.getByText('1–8 / 9 nhóm lô').waitFor();
    await lots.getByText('11–18 / 18 lô QC').waitFor();
    assert.deepEqual(await lots.boundingBox(), before);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
