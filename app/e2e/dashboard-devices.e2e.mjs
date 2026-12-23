import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, login, openPage, resizeAndWaitForLayout } from './helpers.mjs';
import { checkColors, checkRowColors } from './ui-roles.mjs';

test('Tổng quan theo máy: tiến độ, lọc, hạn chế tràn và truy cập đúng mức QC', { timeout: 120_000 }, async () => {
  const { page, app, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Cấu hình chung');
    await page.evaluate(async () => {
      const api = window.qcApi;
      const must = result => {
        if (!result.ok) throw new Error(result.error.message);
        return result.data;
      };
      const { today } = await api.getBusinessClock();
      const at = offset => {
        const date = new Date(today + 'T12:00:00Z');
        date.setUTCDate(date.getUTCDate() + offset);
        return date.toISOString().slice(0, 10);
      };
      const devices = [
        ['AU480', 'Sinh hoá', 'Glucose'], ['cobas e 411', 'Miễn dịch', 'TSH'],
        ['XN-550', 'Huyết học', 'HGB'], ['AU680', 'Sinh hoá', 'Creatinin'],
        ['ACL TOP 350', 'Đông máu', 'PT'], ['EasyLyte', 'Điện giải', 'Natri'],
      ];
      for (const [index, [name, section, analyte]] of devices.entries()) {
        const machine = must(await api.saveInstrument({ data: { name, section } }));
        const test = must(await api.saveTest({ data: { name: analyte, instrumentId: machine.id } }));
        const lots = [];
        for (const level of [1, 2]) {
          const lot = must(await api.saveLot({ data: { lotNo: 'QC-' + (101 + index) + '-' + level, level } }));
          lots.push(lot.id);
        }
        must(await api.saveLotGroup({ data: { name: 'Nhóm ' + name, lotIds: lots } }));
        for (const level of [1, 2]) {
          must(await api.saveTestLevel({ testId: test.id, data: { level, mean: level * 5, sd: 0.2, qcLotId: lots[level - 1] } }));
        }
        must(await api.savePanel({ data: { name: 'Panel ' + name, instrumentId: machine.id, testIds: [test.id] } }));
        if (index === 2) continue;
        for (let day = index === 0 ? -29 : -7; day <= 0; day++) {
          if (day > -29 && day < -7) continue;
          for (const level of [1, 2]) {
            let val = level * 5 + (day % 2 ? 0.1 : -0.1);
            if ((day === 0 || day === -29) && index === 0 && level === 2) val = 10.8;
            if (day === 0 && index === 1 && level === 1) val = 5.45;
            if ((day === -4 || day === -2) && index === 4 && level === 2) val = 10.45;
            must(await api.addPoint({ data: { testId: test.id, level, date: at(day), val } }));
          }
        }
      }
    });
    await openPage(page, 'Tổng quan');
    const board = page.getByRole('region', { name: 'Giám sát theo máy' });
    const cards = board.locator('.dash-device');
    await cards.nth(5).waitFor();
    await board.locator('.mz-bars').first().waitFor();
    const list = board.locator('.dash-devices-grid');
    console.log('Ảnh kiểm tra Tổng quan:', userDataDir);
    for (const [width, height] of [[1680, 1050], [1366, 768], [1050, 768]]) {
      await resizeAndWaitForLayout(page, width, height);
      await page.screenshot({ path: path.join(userDataDir, 'dashboard-' + width + '.png') });
      const spacing = await list.evaluate(el => {
        const bounds = el.getBoundingClientRect();
        const cards = [...el.children].map(card => card.getBoundingClientRect());
        return {
          top: cards[0].top - bounds.top + el.scrollTop,
          sides: cards.flatMap(card => [card.left - bounds.left, bounds.left + el.clientWidth - card.right]),
          gaps: cards.slice(1).map((card, i) => card.top - cards[i].bottom),
        };
      });
      assert.ok([spacing.top, ...spacing.sides].every(px => Math.abs(px - 12) <= 1), JSON.stringify(spacing));
      assert.ok(spacing.gaps.every(px => Math.abs(px - 8) <= .5), JSON.stringify(spacing));
      assert.ok(await page.locator('.dash-trend .panel-head').evaluate(el => {
        const title = el.querySelector('h2').getBoundingClientRect();
        const tabs = el.querySelector('.dayseg');
        const box = tabs.getBoundingClientRect();
        return title.right < box.left && title.bottom > box.top && tabs.scrollWidth <= tabs.clientWidth;
      }), 'Bốn nút chọn kỳ phải vừa hàng tiêu đề ở ' + width);
      assert.ok(await page.locator('.dash-rate').evaluate(el => {
        const center = node => {
          const box = node.getBoundingClientRect();
          return box.top + box.height / 2;
        };
        const rate = center(el.querySelector('strong'));
        const bar = center(el.querySelector('.dash-progress'));
        const period = center(el.querySelector('.dash-rate-period'));
        return Math.abs(rate - bar) <= 1 && period > rate
          && [...el.querySelectorAll('.dash-counts>span')].every(label => Math.abs(center(label) - period) <= 1);
      }), 'Tâm tỷ lệ và thanh QC phải ngang nhau, các nhãn thẳng hàng ở ' + width);
      assert.ok(await cards.evaluateAll(els => els.every(el => el.scrollWidth <= el.clientWidth + 1)));
      assert.ok(await cards.evaluateAll(els => els.every(el => el.clientHeight <= 100)), 'Thẻ quá cao ở ' + width);
      assert.ok(await cards.evaluateAll(els => els.every(el => {
        const bar = el.querySelector('.dash-progress').getBoundingClientRect();
        const row = el.querySelector('.dash-device-button b').closest('.dash-split').getBoundingClientRect();
        return bar.top > row.bottom && bar.left === row.left && bar.right === row.right;
      })), 'Thanh QC phải nằm dưới và rộng bằng dòng số liệu trên mọi thẻ máy ở ' + width);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const [left, right] = await Promise.all([board.locator('.dash-machines').boundingBox(), board.locator('.mz-panel').boundingBox()]);
      assert.ok(left.x + left.width < right.x && left.y === right.y && left.height === right.height, JSON.stringify({ width, left, right }));
      const headers = await board.locator('.dash-monitor .panel-head').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().bottom));
      assert.equal(headers[0], headers[1], 'Hai tiêu đề phải thẳng hàng ở ' + width);
      assert.ok(await page.locator('main').evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'Trang cuộn ở ' + width);
      // Tính theo chiều cao thật của thẻ, kể cả khi chữ xuống dòng hoặc có thêm lề.
      const scroll = await list.evaluate(el => {
        const last = el.lastElementChild;
        const contentHeight = last.offsetTop + last.offsetHeight + parseFloat(getComputedStyle(el).paddingBottom);
        el.scrollTop = el.scrollHeight;
        return {
          expected: Math.max(0, contentHeight - el.clientHeight),
          actual: el.scrollTop,
          lastVisible: last.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 1,
        };
      });
      assert.ok(Math.abs(scroll.actual - scroll.expected) <= 1 && scroll.lastVisible, JSON.stringify(scroll));
      if (height === 768) assert.ok(scroll.actual > 0, 'Danh sách máy phải cuộn riêng ở cửa sổ thấp');
      assert.equal((await board.locator('.mz-panel').boundingBox()).y, right.y);
      await list.evaluate(el => { el.scrollTop = 0; });
    }
    await resizeAndWaitForLayout(page, 1050, 520);
    assert.ok(await page.locator('main').evaluate(el => el.scrollHeight > el.clientHeight));
    await resizeAndWaitForLayout(page, 1366, 768);
    assert.equal(await cards.count(), 6);
    const tags = cards.locator('.dash-device-label .tag');
    assert.equal(await tags.count(), 6);
    await checkColors(page, '.dash-devices-grid', { 'background-color': '--surface' });
    await checkColors(page, '.dash-device', {
      'background-color': '--surface',
      'border-top-color': '--surface-divider', 'border-right-color': '--surface-divider', 'border-bottom-color': '--surface-divider',
    });
    const checkStripes = async () => {
      for (const [index, tone] of ['danger', 'warning', 'neutral', 'success', 'success', 'success'].entries()) {
        await checkColors(page, `.dash-device:nth-child(${index + 1})`, { 'border-left-color': `--${tone}-accent` });
      }
    };
    await checkStripes();
    assert.ok(await cards.evaluateAll(nodes => nodes.every(node => {
      const css = getComputedStyle(node);
      return css.borderRadius === '8px' && css.borderWidth === '1px 1px 1px 3px' && css.boxShadow === 'none';
    })), 'Mọi máy đều có viền trạng thái bên trái, ba cạnh còn lại mảnh và không đổ bóng');
    await checkRowColors(page, '.dash-device-button[aria-current="false"]', '--table-row-bg', '--table-row-hover-bg');
    await checkRowColors(page, '.dash-device-button[aria-current="true"]', '--table-row-selected-bg');
    assert.ok(await tags.evaluateAll(nodes => nodes.every(tag => tag.childElementCount === 0 && tag.textContent.trim())),
      'Nhãn trạng thái máy chỉ hiển thị chữ theo màu trạng thái');
    await cards.first().getByText('Có vi phạm').waitFor();
    await cards.first().getByText('1/1', { exact: true }).waitFor();
    await cards.nth(1).getByText('Cảnh báo', { exact: true }).waitFor();
    assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(el =>
      Array.from(el.querySelectorAll('.dash-progress>span'), part => part.dataset.status))),
    [['rej'], ['warn'], [], ['ok'], ['ok'], ['ok']]);
    const violation = cards.first().locator('.dash-device-button');
    const warning = cards.nth(1).locator('.dash-device-button');
    assert.equal(await violation.getAttribute('aria-current'), 'true');
    assert.equal(await violation.evaluate(el => getComputedStyle(el).boxShadow), 'none');
    const selectedBg = await violation.evaluate(el => getComputedStyle(el).backgroundColor);
    const red = await violation.locator('.tag').evaluate(el => getComputedStyle(el).backgroundColor);
    await warning.click();
    await board.getByRole('heading', { name: 'Z-score · cobas e 411' }).waitFor();
    await warning.click();
    assert.equal(await cards.count(), 6);
    assert.equal(await cards.locator('.dash-device-test').count(), 0);
    assert.equal(await page.locator('.dash-tests-drawer').count(), 0);
    assert.equal(await board.locator('.dash-machines>.panel-head button').count(), 0);
    const showWarning = cards.getByRole('button', { name: 'Xem xét nghiệm trên cobas e 411' });
    assert.equal(await showWarning.getAttribute('aria-haspopup'), 'dialog');
    await showWarning.press('Enter');
    const warningDrawer = page.getByRole('dialog', { name: 'Xét nghiệm · cobas e 411' });
    await warningDrawer.getByRole('link', { name: /TSH.*M1 · Cảnh báo/ }).waitFor();
    assert.equal(await page.locator('.dash-device').count(), 6);
    assert.equal(await page.locator('.dash-device .dash-device-test').count(), 0);
    await warningDrawer.getByRole('button', { name: 'Đóng hộp thoại' }).click();
    await warningDrawer.waitFor({ state: 'hidden' });
    assert.ok(await showWarning.evaluate(el => el === document.activeElement));
    assert.equal(await cards.count(), 6);
    await checkStripes();
    assert.equal(await violation.getAttribute('aria-current'), 'false');
    assert.equal(await violation.evaluate(el => getComputedStyle(el).boxShadow), 'none');
    assert.equal(await violation.evaluate(el => getComputedStyle(el).borderLeftWidth), '0px');
    assert.equal(await warning.getAttribute('aria-current'), 'true');
    assert.equal(await warning.evaluate(el => getComputedStyle(el).boxShadow), 'none');
    assert.equal(await warning.evaluate(el => getComputedStyle(el).backgroundColor), selectedBg);
    assert.notEqual(await violation.evaluate(el => getComputedStyle(el).backgroundColor), selectedBg);
    assert.equal(await violation.locator('.tag').evaluate(el => getComputedStyle(el).backgroundColor), red);
    const showAU480 = cards.getByRole('button', { name: 'Xem xét nghiệm trên AU480' });
    await showAU480.click();
    const drawer = page.getByRole('dialog', { name: 'Xét nghiệm · AU480' });
    await drawer.waitFor();
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    assert.equal(await cards.count(), 6);
    assert.equal(await violation.getAttribute('aria-current'), 'true');
    await board.getByRole('heading', { name: 'Z-score · AU480' }).waitFor();
    await board.getByRole('button', { name: 'Chưa chạy, 1 máy' }).click();
    await board.getByText('5/6 máy đã chạy · 5/6 XN đủ mức').waitFor();
    assert.equal(await cards.getByRole('button', { name: 'Xem xét nghiệm trên XN-550' }).count(), 1);
    assert.equal(await cards.count(), 1);
    await cards.first().getByText('XN-550').waitFor();
    await board.locator('.mz-panel').getByText('Chưa có kết quả QC của lô đang dùng trong ngày này').waitFor();
    await board.getByRole('button', { name: 'Đạt, 3 máy' }).click();
    assert.equal(await cards.count(), 3);
    await board.getByRole('button', { name: 'Chưa đủ mức, 0 máy' }).click();
    assert.equal(await cards.count(), 0);
    assert.equal(await board.locator('.mz-panel').count(), 0);
    await board.getByRole('button', { name: 'Cảnh báo, 1 máy' }).click();
    await cards.first().getByText('cobas e 411').waitFor();
    await board.locator('.mz-test').getByText('TSH', { exact: true }).waitFor();
    const violations = board.getByRole('button', { name: 'Vi phạm, 1 máy' });
    assert.match(await violations.getAttribute('title'), /^1 máy · Vi phạm/);
    await violations.click();
    assert.equal(await cards.count(), 1);
    const chart = page.locator('.dash-trend');
    const checkPeriod = async (period, rate, counts, dots) => {
      const label = period === 1 ? 'Hôm nay' : period + ' ngày';
      const total = counts.reduce((sum, n) => sum + n, 0);
      assert.equal(await chart.getByRole('button', { name: label, pressed: true }).count(), 1);
      assert.equal(await chart.locator('.dash-rate-period').innerText(), label);
      assert.equal(await chart.locator('.dash-trend-caption').innerText(), 'Xu hướng ' + (period === 1 ? 7 : period) + ' ngày gần nhất');
      assert.ok((await chart.locator('.dash-counts>span').last().getAttribute('title')).startsWith(counts[2] + ' điểm QC bị loại'));
      assert.equal(await chart.locator('.dash-rate strong').innerText(), rate);
      assert.deepEqual(await chart.locator('.dash-counts b').allTextContents(), counts.map(String));
      const progress = chart.locator('.dash-progress');
      const title = await progress.getAttribute('title');
      assert.ok(title.startsWith(label + ' · ') && title.includes(counts[0] + '/' + total + ' điểm đạt'));
      assert.deepEqual(await progress.locator('span').evaluateAll((nodes, n) => nodes.map(el =>
        [el.dataset.status, Math.round(parseFloat(el.style.width) * n / 100)]), total),
      [['ok', counts[0]], ['warn', counts[1]], ['rej', counts[2]]]);
      assert.equal(await chart.locator('.dash-day').count(), period === 1 ? 7 : period);
      assert.equal(await chart.locator('.dash-dot').count(), dots);
      assert.match(await chart.locator('.dash-dot').last().getAttribute('title'), /70% \(7\/10\) · Cảnh báo 1 · Bị loại 2/);
      assert.match(await cards.first().locator('.dash-progress').getAttribute('title'), /^Xét nghiệm hôm nay .*Bị loại 1/);
    };
    await checkPeriod(1, '70%', [7, 1, 2], 7);
    assert.ok(await chart.locator('.dash-rate strong').evaluate(el => {
      const style = getComputedStyle(el);
      const probe = document.createElement('span');
      probe.style.color = 'var(--text-primary)';
      el.append(probe);
      const matches = style.color === getComputedStyle(probe).color;
      probe.remove();
      return matches;
    }));
    await chart.getByRole('button', { name: '14 ngày' }).click();
    await checkPeriod(14, '93,8%', [75, 3, 2], 8);
    await chart.getByRole('button', { name: '30 ngày' }).click();
    await checkPeriod(30, '91,5%', [75, 3, 4], 9);
    await chart.getByRole('button', { name: '7 ngày' }).click();
    await checkPeriod(7, '92,9%', [65, 3, 2], 7);
    await chart.getByRole('button', { name: 'Hôm nay' }).click();
    await checkPeriod(1, '70%', [7, 1, 2], 7);
    await showAU480.click();
    const link = drawer.getByRole('link', { name: /Glucose.*M2 · Bị loại/ });
    await link.click();
    await page.locator('.qc-sheet-title strong', { hasText: 'Glucose' }).waitFor();
    await page.locator('.qc-sheet tr.today .qc-value-cell.rej:focus').waitFor();
    await page.getByRole('group', { name: 'Chọn mức QC cho thống kê và dải kiểm soát' })
      .getByRole('button', { name: 'Mức 2', pressed: true }).waitFor();
    const viewer = { username: 'dash_viewer', password: 'mat-khau-dash-123' };
    const created = await page.evaluate(user => window.qcApi.createUser({
      data: { ...user, name: 'Người xem Tổng quan', role: 'viewer', pagePerms: ['dash'] },
    }), viewer);
    assert.ok(created.ok);
    await page.getByRole('button', { name: 'Đăng xuất' }).first().click();
    await login(page, viewer);
    await showAU480.click();
    await drawer.locator('.dash-device-test').filter({ hasText: /Glucose.*M2 · Bị loại/ }).waitFor();
    assert.equal(await drawer.getByRole('link').count(), 0);
    await drawer.getByRole('searchbox').fill('glucose');
    await drawer.locator('.dash-device-test').filter({ hasText: /Glucose.*M2 · Bị loại/ }).waitFor();
    assert.equal(await drawer.getByRole('link').count(), 0);
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    assert.ok(await showAU480.isVisible());
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
