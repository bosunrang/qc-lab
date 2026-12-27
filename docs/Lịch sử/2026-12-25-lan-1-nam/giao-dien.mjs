// Đọc từng thẻ bằng tài khoản quản trị của hồ sơ tạm, chỉ đổi lựa chọn hiển thị.
import assert from 'node:assert/strict';
import path from 'node:path';
import roles from '../../../app-dist/main/domain/page-roles.js';
import { openPage, resizeAndWaitForLayout } from '../../../app/e2e/helpers.mjs';

const clean = s => s.trim().replace(/\s+/g, ' ');
async function read(page, id, { instrumentName, name, lot1, lot2 }) {
  const main = page.locator('main');
  const text = async selector => clean(await main.locator(selector).first().innerText());
  async function selectTest(machine, picker) {
    const option = machine.locator('option', { hasText: instrumentName }).first();
    await machine.selectOption(await option.getAttribute('value'));
    await main.locator(picker).click();
    await page.getByRole('listbox').getByRole('option', { name: /Glucose/ }).first().click();
  }
  switch (id) {
    case 'dash': {
      const device = main.locator('.dash-device-button', { hasText: instrumentName }).first();
      await device.waitFor();
      return clean(await device.innerText());
    }
    case 'entry': {
      await main.getByRole('searchbox', { name: 'Tìm xét nghiệm hoặc máy trong danh mục' }).fill(name);
      await main.locator('.tn-config').getByText(name, { exact: true }).click();
      await main.locator('.qc-sheet-title strong', { hasText: name }).waitFor();
      await main.locator('.qc-sheet .qc-level-head').nth(1).waitFor();
      const mini = main.locator('[data-entry-section="charts"] .lj-mini');
      await mini.nth(1).locator('canvas').waitFor({ state: 'attached' });
      const levels = await mini.locator('.lj-mini-h h3').evaluateAll(nodes =>
        nodes.map(node => [...node.childNodes].map(child => child.textContent).join(' ')));
      assert.ok(levels.some(l => l.includes(lot1)) && levels.some(l => l.includes(lot2)));
      return name + ' · ' + levels.map(clean).join(' / ');
    }
    case 'westgard': {
      await selectTest(main.getByLabel('Máy xét nghiệm', { exact: true }), '#wgTestSelect');
      await main.locator('.wg-export-actions button:enabled').first().waitFor();
      await main.locator('.wg-lot-name', { hasText: lot2 }).first().waitFor();
      const levels = await main.locator('.wg-observed-meta').allInnerTexts();
      assert.ok(levels.length >= 2);
      return name + ' · ' + levels.map(l => l.match(/n=\d+/)?.[0] || clean(l)).join(' / ');
    }
    case 'sigma': {
      await selectTest(main.locator('#sgMachineSelect'), '#sgTestSelect');
      const periods = main.locator('.sg-period-history-item');
      await periods.first().or(main.getByText('Chưa có kỳ đánh giá', { exact: true })).first().waitFor();
      const n = await periods.count();
      return name + ' · ' + await main.locator('#sg-unit').inputValue() + ' · ' + n + ' kỳ'
        + (n ? ' · ' + await text('.sg-period-history-item.is-selected') : '');
    }
    case 'inventory': {
      await main.locator('.stock-summary button').nth(3).waitFor();
      const cards = await main.locator('.stock-summary button').allInnerTexts();
      assert.ok(cards.every(s => /\d/.test(s)));
      return cards.map(clean).join(' · ');
    }
    case 'reagent': {
      const select = main.locator('#rcSel');
      await select.waitFor();
      const matching = select.locator('option', { hasText: /^Glucose / });
      if (await matching.count()) await select.selectOption(await matching.last().getAttribute('value'));
      await main.locator('.rc-pair-row').first().waitFor();
      const selected = await select.evaluate(el => el.selectedOptions[0].textContent);
      const pairs = await main.locator('.rc-pair-row').evaluateAll(rows => rows.filter(row =>
        [...row.querySelectorAll('input')].filter(input => input.value.trim()).length >= 2).length);
      return clean(selected) + ' · ' + pairs + ' cặp có số liệu';
    }
    case 'eqa':
      await main.locator('.eqa-accept-value span', { hasText: /kết quả/ }).first().waitFor();
      await main.locator('.eqa-zmap-heading .count', { hasText: /\d/ }).waitFor();
      return text('.eqa-accept-summary');
    case 'actions':
      await main.locator('.nce-tabs .count').nth(1).waitFor();
      return text('.nce-tabs');
    case 'report': {
      const row = main.locator('tbody tr').filter({ hasText: name }).first();
      await row.waitFor();
      const summary = clean(await row.innerText());
      assert.match(summary, /Glucose\s+\d+/);
      const [, n, used, rejected, voided] = summary.split(' ');
      return 'Glucose · ' + n + ' điểm, ' + used + ' dùng thống kê, ' + rejected + ' bị loại, ' + voided + ' huỷ';
    }
    case 'manage':
      await main.locator('.manage-page').getByText(instrumentName, { exact: true }).first().waitFor({ state: 'attached' });
      return instrumentName;
    case 'users':
      await main.getByText('Kỹ thuật viên 1', { exact: true }).first().waitFor();
      return 'Kỹ thuật viên 1 · ' + await main.locator('tbody tr').count() + ' dòng tài khoản';
    case 'settings': {
      const lab = main.locator('#labName');
      await lab.waitFor({ state: 'attached' });
      await page.waitForFunction(() => document.querySelector('#labName')?.value === 'PXN MÔ PHỎNG LAN');
      return lab.inputValue();
    }
    case 'audit': {
      const row = main.locator('tbody tr').first();
      await row.waitFor();
      const seq = (await row.innerText()).match(/#\d+/)?.[0];
      assert.ok(seq);
      return 'Mới nhất ' + seq + ' · ' + await main.locator('tbody tr').count() + ' dòng hiển thị';
    }
    default: throw new Error('Chưa có đối chiếu cho thẻ ' + id);
  }
}

export async function giaoDien({ main, dir, glucose, stations, port }) {
  const screens = [];
  const defs = [...roles.PAGE_DEFS].sort((a, b) => Number(a.id === 'audit') - Number(b.id === 'audit'));
  assert.equal(defs.length, 13);
  await resizeAndWaitForLayout(main, 1440, 900);
  for (const { id, label, path: route } of defs) {
    const start = performance.now();
    await openPage(main, label);
    await main.waitForURL(u => u.hash.split('?')[0] === '#' + route);
    // Khi URL đã đổi, React vẫn có thể giữ nội dung thẻ trước trong lúc tải mã thẻ sau.
    await main.locator('main h1').getByText(label, { exact: true }).or(main.locator('main h1').filter({ hasText: label })).first().waitFor();
    await main.locator('main .head p', { hasText: 'Đang mở trang' }).waitFor({ state: 'hidden' });
    const seen = await read(main, id, glucose);
    const ms = Math.round(performance.now() - start);
    await resizeAndWaitForLayout(main, 1440, 900);
    const visible = await main.locator('main').innerText();
    assert.doesNotMatch(visible, /Đã xảy ra lỗi không|Cannot read properties|Unexpected Application Error|Đang mở trang|Không tải được dữ liệu/i);
    const image = 'the-' + id + '.png';
    await main.screenshot({ path: path.join(dir, image), animations: 'disabled' });
    screens.push({ id, label, ms, seen, image });
    console.log('Thẻ', id, ms, 'ms', seen);
  }
  // Ghi cả nội dung thanh bên và cổng HTTPS mà từng trạm đã thực sự dùng.
  const footer=p=>p.locator('.sidebar-runtime-copy').evaluate(el=>el.textContent);
  const server=await footer(main);
  const clients=await Promise.all(stations.map(async p=>({port:Number(new URL(p.url()).port),label:await footer(p)})));
  assert.ok(clients.every(c=>c.port===port));
  const mismatch=[server,...clients.map(c=>c.label)].filter(s=>!s.includes('Cổng '+port)).length;
  console.log('Cổng HTTPS thực',port,'Nhãn',server,'Khác cổng',mismatch);
  await stations[0].screenshot({path:path.join(dir,'may-tram.png'),animations:'disabled'});
  return {screens,connection:{port,server,clients,mismatch}};
}
