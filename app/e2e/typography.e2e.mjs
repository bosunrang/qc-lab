// Thang chữ dùng chung phải đọc được trên mọi trang và không làm cắt nhãn
// trong control khi cửa sổ hẹp. Dữ liệu chỉ nằm trong phiên Electron tạm.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

test('thang chữ 14/13.5/13: các trang và nhãn control không bị cắt', { timeout: 180_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1680, height: 1050 });
    await bootstrapAndLogin(page);
    const seed = await seedOperationalTest(page);
    await page.setViewportSize({ width: 1366, height: 900 });
    await openPage(page, 'Six Sigma & Sai số');
    await page.getByText('Chưa có kỳ đánh giá', { exact: true }).waitFor();
    const noPeriod = page.locator('.sg-status-panel .sg-status-empty');
    await noPeriod.waitFor();
    assert.match(await noPeriod.innerText(), /Chưa có kỳ Sigma\.?\s+Hãy thêm kỳ để bắt đầu\./);
    assert.equal(await page.locator('#sgStatus .sgbig').count(), 0);
    const emptyLayout = await page.locator('.sg-top-grid').evaluate(grid => {
      const setup = grid.firstElementChild.getBoundingClientRect();
      const status = grid.querySelector('.sg-status-panel').getBoundingClientRect();
      return { top: Math.abs(setup.top - status.top), bottom: Math.abs(setup.bottom - status.bottom) };
    });
    assert.ok(emptyLayout.top <= 1 && emptyLayout.bottom <= 1, 'hai khung thẳng hàng cả khi chưa có kỳ Sigma');
    await page.evaluate(async ({ testId, instrumentId }) => {
      const api = window.qcApi, must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      must(await api.saveSigmaTeaConfig({ testId, source: 'eflm', tea: 10, eflmAnalyte: 'Glucose', eflmLookupDate: '2026-11-01', eflmRef: 'Nguồn kiểm thử giao diện' }));
      for (const period of ['2026-10', '2026-11']) must(await api.saveSigmaPeriod({ testId, period, teaSource: 'eflm', tea: 10,
        levels: [{ level: 1, cv: 1.2, biasEqa: .5 }, { level: 2, cv: 1.5, biasEqa: .8 }] }));
      const machine = (await api.listInstruments()).find(i => i.id === instrumentId);
      for (const month of [9, 10, 11]) must(await api.importEqaRound({ data: { source: 'pdf',
        round: { program: 'Chương trình ngoại kiểm Sinh hoá có tên dài để kiểm tra xuống dòng và dấu tiếng Việt', provider: 'Dữ liệu kiểm thử', year: 2026, round: `ĐỢT ${month}`, reportDate: `2026-${String(month).padStart(2, '0')}-16` },
        rows: [{ code: 'GLU', instrument: machine.name, sample: `Mẫu thử ${month}`, result: 5.05, assigned: 5, sigmaP: .1, zProvider: .5, unit: 'mmol/L', peer: {} }],
        mappings: [{ code: 'GLU', instrument: machine.name, testId }] } }));
    }, seed);
    const navigation = page.getByRole('navigation', { name: 'Điều hướng chính' });
    const labels = (await navigation.getByRole('link').allInnerTexts()).map(s => s.trim());
    const clipped = [];
    async function checkTypography(label, width) {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(120);
      const result = await page.evaluate(() => {
        const flat = token => getComputedStyle(document.body).getPropertyValue(token).trim();
        const problems = [];
        for (const el of document.querySelectorAll('label, th, button.btn, .hint, .meta, .hint-inline, .sg-level-source, .cell-missing, nav a')) {
          const rect = (el.matches('.cell-missing') ? el.closest('td') : el).getBoundingClientRect(), style = getComputedStyle(el);
          if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight || style.visibility === 'hidden') continue;
          if (style.textOverflow === 'ellipsis' || el.closest('.sr-only') || el.querySelector('input,select,textarea')) continue;
          const textNodes = [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
          for (const node of textNodes) {
            const range = document.createRange(); range.selectNodeContents(node);
            for (const ink of range.getClientRects()) {
              if (ink.left < rect.left - 1 || ink.right > rect.right + 1 || ink.top < rect.top - 1 || ink.bottom > rect.bottom + 1)
                problems.push({ selector: el.className || el.tagName, text: node.textContent.trim(), box: [rect.width, rect.height], textBox: [ink.width, ink.height] });
            }
          }
        }
        return { body: getComputedStyle(document.body).fontSize, table: flat('--table-body-size'), label: flat('--text-sm'), caption: flat('--text-xs'), problems };
      });
      assert.equal(result.body, '14px');
      assert.equal(result.table, '13.5px');
      assert.equal(result.label, '13.5px');
      assert.equal(result.caption, '13px');
      clipped.push(...result.problems.map(problem => ({ width, page: label, ...problem })));
    }

    const eqaViews = [
      ['Tổng quan', page.getByRole('heading', { name: /Bảng tổng hợp z-score/ })],
      ['Lịch', page.getByRole('region', { name: 'Lịch và danh sách đợt' })],
      ['Báo cáo', page.getByRole('heading', { name: 'Xem trước biểu mẫu' })],
      ['Khắc phục', page.getByRole('heading', { name: 'Kết quả & hồ sơ khắc phục' })],
    ];
    for (const width of [1680, 1366, 1050]) {
      await page.setViewportSize({ width, height: 1050 });
      const icons = await navigation.locator('a .ic svg').evaluateAll(elements => elements.map(el => {
        const bounds = el.getBoundingClientRect();
        return [bounds.width, bounds.height];
      }));
      assert.deepEqual(icons, labels.map(() => [16, 16]), `icon thanh điều hướng giữ cỡ 16 px ở cửa sổ ${width}px`);
      for (const label of labels) {
        await openPage(page, label);
        await page.locator('main .head').first().waitFor();
        if (label === 'Phân tích ngoại kiểm') {
          const tabs = page.getByRole('group', { name: 'Chế độ xem ngoại kiểm' });
          for (const [tab, content] of eqaViews) {
            await tabs.getByRole('button', { name: tab, exact: true }).click();
            await content.waitFor();
            await checkTypography(`${label} / ${tab}`, width);
          }
        } else {
          await checkTypography(label, width);
        }
        if (['Nhập QC & Biểu đồ', 'Six Sigma & Sai số', 'Cấu hình chung'].includes(label) && width !== 1050)
          await page.screenshot({ path: path.join(userDataDir, `type-${width}-${label.startsWith('Six') ? 'sigma' : label.startsWith('Cấu') ? 'manage' : 'entry'}.png`) });
      }
    }
    await page.setViewportSize({ width: 1366, height: 900 });
    await openPage(page, 'Six Sigma & Sai số');
    const periodTable = page.getByRole('table', { name: /^Dữ liệu Sigma.*11\/2026$/ });
    await periodTable.waitFor();
    const guide = page.locator('details.sg-tea-guide');
    const guideSummary = guide.locator('summary');
    const counts = guide.getByText(/≥30 điểm mới dùng để gợi ý QC/);
    const dpmo = guide.getByText('DPMO/Yield chỉ là quy đổi tham khảo với dịch 1,5σ.', { exact: true });
    const statusValues = page.locator('#sgStatus .sgbig .v');
    await page.getByText(/^TEa đang dùng:.*nguồn EFLM/).waitFor();
    assert.equal(await guideSummary.innerText(), 'Cách đọc kết quả');
    assert.equal(await guide.evaluate(el => el.open), false, 'hướng dẫn thu gọn khi mở trang');
    assert.equal(await counts.isVisible(), false);
    assert.equal(await dpmo.isVisible(), false);
    assert.deepEqual(await statusValues.allInnerTexts(), ['7.92', '6.13']);
    for (const width of [1366, 1680]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(async () => {
        document.querySelector('main').scrollTop = 0;
        await document.fonts.ready;
      });
      const layout = await page.locator('.sg-top-grid').evaluate(grid => {
        const setup = grid.firstElementChild.getBoundingClientRect();
        const status = grid.querySelector('.sg-status-panel').getBoundingClientRect();
        const heading = document.querySelector('.sg-data-head').getBoundingClientRect();
        const firstLevel = document.querySelector('.sg-level-matrix .sg-level-row').getBoundingClientRect();
        const cardHeights = [...grid.querySelectorAll('#sgStatus .sgbig')].map(card => card.getBoundingClientRect().height);
        return { twoColumns: Math.abs(setup.top - status.top) <= 1 && setup.right <= status.left,
          panelBottomDifference: Math.abs(setup.bottom - status.bottom),
          headingTop: heading.top, headingBottom: heading.bottom, firstLevelBottom: firstLevel.bottom,
          topPanelsBottom: Math.max(setup.bottom, status.bottom), cardHeights, viewportHeight: innerHeight };
      });
      assert.equal(layout.twoColumns, true, `hai khung vẫn nằm cạnh nhau ở ${width}px`);
      assert.ok(layout.panelBottomDifference <= 1, `đáy hai khung thẳng hàng ở ${width}px`);
      assert.equal(layout.cardHeights.length, 2);
      assert.ok(layout.cardHeights.every(height => height <= 250), `thẻ Sigma gọn ở ${width}px: ${layout.cardHeights.join(', ')}`);
      assert.ok(layout.headingTop >= layout.topPanelsBottom && layout.headingBottom < layout.firstLevelBottom && layout.firstLevelBottom <= layout.viewportHeight,
        `đọc được cả dòng số liệu đầu mà không cuộn ở ${width} × 900: ${JSON.stringify(layout)}`);
    }
    await guideSummary.click();
    await counts.waitFor();
    await dpmo.waitFor();
    assert.deepEqual(await statusValues.allInnerTexts(), ['7.92', '6.13'], 'mở hướng dẫn không đổi kết quả');
    await guideSummary.click();
    assert.equal(await guide.evaluate(el => el.open), false);
    await page.setViewportSize({ width: 1366, height: 1050 });
    const trend = page.getByRole('img', { name: 'Xu hướng Sigma theo kỳ', exact: true });
    const mdc = page.getByRole('img', { name: 'Biểu đồ quyết định phương pháp MDC', exact: true });
    const numberTick = /^-?\d+(?:\.\d+)?$/;
    const qcLevel = /^Mức \d+$/;
    const chartLabels = [
      ['Sigma / X', trend, 'text[text-anchor="middle"]', /^(10|11)\/2026$/, ['10/2026', '11/2026']],
      ['Sigma / Y', trend, 'text[text-anchor="end"]', numberTick, 5],
      ['Sigma / Chú giải', trend, 'text', qcLevel, ['Mức 1', 'Mức 2']],
      ['MDC / X', mdc, 'text[text-anchor="middle"]', numberTick, 5],
      ['MDC / Y', mdc, 'text[text-anchor="end"]', numberTick, 5],
      ['MDC / Chú giải', mdc, 'text', qcLevel, ['Mức 1', 'Mức 2']],
    ];
    for (const [name, chart, selector, text, expected] of chartLabels) {
      await chart.waitFor();
      const labels = await chart.locator(selector).filter({ hasText: text, visible: true }).evaluateAll(elements => {
        const pixel = document.createElement('canvas');
        pixel.width = 1;
        pixel.height = 1;
        const context = pixel.getContext('2d');
        const luminance = ([red, green, blue]) => {
          const [r, g, b] = [red, green, blue].map(channel => {
            const srgb = channel / 255;
            return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        return elements.map(el => {
          const { fill, fontSize } = getComputedStyle(el);
          // Nhãn trục và chú giải nằm ngoài vùng vẽ, trên nền của khung.
          const background = getComputedStyle(el.closest('.sg-chart-box')).backgroundColor;
          context.clearRect(0, 0, 1, 1);
          context.fillStyle = background;
          context.fillRect(0, 0, 1, 1);
          const backdrop = context.getImageData(0, 0, 1, 1).data;
          context.fillStyle = fill;
          context.fillRect(0, 0, 1, 1);
          const foreground = context.getImageData(0, 0, 1, 1).data;
          const behind = luminance(backdrop), ink = luminance(foreground);
          return { text: el.textContent, fill, background, fontSize, opaqueBackground: backdrop[3] === 255,
            contrast: (Math.max(behind, ink) + 0.05) / (Math.min(behind, ink) + 0.05) };
        });
      });
      if (Array.isArray(expected)) assert.deepEqual(labels.map(label => label.text), expected, name);
      else assert.ok(labels.length >= expected, `${name}: chỉ có ${labels.length} nhãn đang hiển thị`);
      assert.ok(labels.every(label => label.fontSize === '13px' && label.opaqueBackground && label.contrast >= 4.5),
        `${name}: nhãn 13px cần tương phản tối thiểu 4,5:1 trên nền thực tế — ${JSON.stringify(labels)}`);
    }
    const divider = page.getByRole('separator', { name: 'Độ rộng danh sách kỳ Sigma', exact: true });
    await divider.focus(); await divider.press('Home');
    const filters = await page.locator('.sg-period-history-filter select').evaluateAll(fields => fields.map(field => {
      const style = getComputedStyle(field), icon = getComputedStyle(field, '::picker-icon');
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return { size: style.fontSize, height: field.getBoundingClientRect().height,
        text: ctx.measureText(field.selectedOptions[0].textContent).width,
        available: field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(icon.width) - parseFloat(icon.marginLeft) };
    }));
    assert.ok(filters.every(field => field.size === '13.5px' && field.height === 32 && field.text <= field.available), 'khung hẹp nhất vẫn đọc đủ nhãn kỳ/năm và giữ control 32px');
    await page.getByTitle('Nhập hoặc rà soát các vòng EQA/EQC cho mức 1', { exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Bias% cho Six Sigma', exact: true });
    await modal.getByRole('button', { name: 'Lấy từ ngoại kiểm', exact: true }).click();
    await modal.locator('.sg-eqa-selection').waitFor();
    const sourceCells = await modal.locator('.sg-eqa-label').evaluateAll(cells => cells.map(cell => ({
      size: getComputedStyle(cell).fontSize, full: cell.scrollHeight, visible: cell.clientHeight,
    })));
    assert.equal(sourceCells.length, 3);
    assert.ok(sourceCells.every(cell => cell.size === '13.5px' && cell.full <= cell.visible + 1), 'nguồn ngoại kiểm dài xuống dòng đủ, không cắt chữ');
    assert.equal(await modal.locator('.sg-eqa-summary span').first().evaluate(el => getComputedStyle(el).fontSize), '13px');
    await modal.screenshot({ path: path.join(userDataDir, 'type-bias-long-source.png') });
    assert.deepEqual(clipped, [], JSON.stringify(clipped, null, 2));
    assert.deepEqual(errors, []);
    console.log(`Ảnh rà soát thang chữ: ${userDataDir}`);
  } finally { await app.close(); }
});
