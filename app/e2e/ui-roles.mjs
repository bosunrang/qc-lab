import assert from 'node:assert/strict';
import { dataMetrics, headerMetrics, panelSpacing, roles } from '../tests/helpers/ui-roles.mjs';

const rules = [...roles, ...headerMetrics, ...dataMetrics];

export async function checkDialogWidth(box) {
  const { width, spill, label } = await box.evaluate(el => ({
    width: window.innerWidth,
    spill: el.scrollWidth - el.clientWidth,
    label: el.dataset.icon || el.className,
  }));
  assert.equal(spill, 0, `${label} tràn ngang ${spill} px ở cửa sổ ${width} px`);
}

// Những trạng thái cần dữ liệu hoặc thao tác riêng được đo ngay trong ca
// nghiệp vụ đang mở chúng. Mỗi ca phải tìm thấy đủ phần tử của mình.
export const states = {
  lis: ['.modal-b>h4:has(+ table,+ .empty-notice)'],
  inventory: ['.stock-link', '.stock-item-detail .rcfg-toolbar', '.stock-item-recent .rcfg-toolbar'],
  timeline: ['.nce-timeline-disclosure>summary'],
  eqaAnalysis: ['.eqa-analysis-head'],
  eqaImport: ['.eqa-import-block h3'],
  eqaReview: ['.eqa-history-open'],
  eqaDetails: ['.eqa-details>summary'],
  eqaRound: ['.eqa-strong', 'td .eqa-sub'],
  eqaFilter: ['.eqa-test-link', '.table-emphasis', '.dayseg button.on'],
  cusum: ['.wg-cusum-heading'],
  reagent: ['.rc-stat-section h4', '.rc-chart-box h3'],
};

export const navigationSelectors = [...new Set(rules.flatMap(rule => rule.selectors))]
  .filter(selector => !Object.values(states).flat().includes(selector));

// Đo sau khi trình duyệt đã áp dụng specificity, kế thừa và media query.
// Lấy chuẩn trên :root để một biến bị đổi ngay ở panel không che mất sai lệch.
function measureRoles(rules) {
  // Tách giá trị các token theo vai trò trong đúng một lượt đo đồng bộ.
  // Khôi phục trước khi trình duyệt vẽ hoặc React nhận thay đổi bố cục.
  const override = document.createElement('style');
  const sentinel = new Map();
  for (const { tokens } of rules) {
    for (const [prop, name] of Object.entries(tokens)) {
      if (sentinel.has(name)) continue;
      const i = sentinel.size + 1;
      const value = prop.endsWith('color') || prop === 'fill' || prop === 'stroke' ? 'rgb(7, 31, ' + i + ')'
        : prop === 'font-weight' ? String(500 + i)
        : (prop === 'font-size' ? 13 : 12) + i / 64 + 'px';
      sentinel.set(name, value);
    }
  }
  const values = [...sentinel].map(([key, value]) => key + ':' + value).join(';');
  // Chốt trạng thái cuối nếu vừa đổi bộ lọc và màu nền đang chuyển tiếp.
  const stopTransitions = '*{transition:none!important}';
  try {
    override.textContent = stopTransitions;
    document.head.append(override);
    const normal = readRoles();
    override.textContent = stopTransitions + ':root{' + values + '}';
    const changed = readRoles();
    normal.problems.push(...changed.problems.map(p => 'Tách token / ' + p));
    return normal;
  } finally {
    override.textContent = stopTransitions;
    void document.body.offsetHeight;
    override.remove();
  }

  function readRoles() {
    const root = getComputedStyle(document.documentElement);
    const probe = document.createElement('span');
    const expected = new Map();
    const problems = new Set();
    const seen = new Set();
    document.body.append(probe);
    try {
      for (const { selectors, rendered, tokens } of rules) {
        const values = Object.entries(tokens).map(([prop, name]) => {
          if (!expected.has(name)) {
            const value = root.getPropertyValue(name).trim();
            if (!value || !CSS.supports(prop, value)) throw new Error(`Token không hợp lệ: ${name} = ${value}`);
            probe.style.setProperty(prop, value);
            expected.set(name, getComputedStyle(probe).getPropertyValue(prop));
          }
          return [prop, name, expected.get(name)];
        });
        for (const el of document.querySelectorAll(rendered)) {
          if (!el.getClientRects().length) continue;
          const style = getComputedStyle(el);
          if (style.visibility !== 'visible') continue;
          for (const selector of selectors) if (el.matches(selector)) seen.add(selector);
          for (const [prop, name, normal] of values) {
            const actual = style.getPropertyValue(prop);
            // Bảng trong khung hẹp dùng mật độ gọn khai báo ở tokens.css
            // (@container qc-table). Chỉ nhận đúng các bậc khai báo ở đó.
            let wanted = normal;
            if (name === '--table-cell-px' && el.closest('table')) {
              const local = style.getPropertyValue(name).trim();
              if (['--space-1-5', '--space-1'].some(step => root.getPropertyValue(step).trim() === local)) {
                probe.style.setProperty(prop, local);
                wanted = getComputedStyle(probe).getPropertyValue(prop);
              }
            }
            // Lưới Mean/SD có lề gọn riêng ở cùng ngưỡng khung hẹp (manage.css).
            if (name === '--table-cell-px' && innerWidth <= 1100 && el.matches('.target-table .target-row')) {
              probe.style.setProperty(prop, root.getPropertyValue('--space-2'));
              wanted = getComputedStyle(probe).getPropertyValue(prop);
            }
            if (actual !== wanted) {
              const target = el.localName + [...el.classList].map(cls => '.' + cls).join('');
              problems.add(`${target} / ${prop} = ${actual}, cần ${name} (${wanted})`);
            }
          }
        }
      }
      return { problems: [...problems], seen: [...seen] };
    } finally { probe.remove(); }
  }
}

// Đo giá trị thực và thay thử token để phát hiện màu trùng nhưng sai vai trò.
export async function checkColors(page, selector, tokens) {
  // Sau khi cuộn trong hộp thoại, Chromium có thể nhận con trỏ ở khung hình kế tiếp.
  if (selector.includes(':hover')) await page.locator(selector).first().waitFor({ state: 'visible', timeout: 5000 });
  const { seen, problems } = await page.evaluate(measureRoles, [
    { selectors: [selector], rendered: selector, tokens },
  ]);
  assert.ok(seen.includes(selector), 'Chưa đo được ' + selector);
  assert.deepEqual(problems, [], selector + ' / ' + problems.join('\n'));
}

export async function checkDeleteButton(page, scope) {
  const selector = scope + ' .row-action.is-danger';
  await page.mouse.move(0, 0);
  await checkColors(page, selector, {
    color: '--danger-text', 'background-color': '--surface', 'border-top-color': '--danger-border-soft',
    width: '--control-h-compact', height: '--control-h-compact',
  });
  await checkColors(page, selector + ' svg', { width: '--icon-sm', height: '--icon-sm' });
  try {
    await page.locator(selector + ':enabled').first().hover();
    await checkColors(page, selector + ':hover', {
      color: '--danger-text', 'background-color': '--danger-surface', 'border-top-color': '--danger-accent',
    });
  } finally {
    await page.mouse.move(0, 0);
  }
}

export async function checkRowColors(page, selector, idle = '--table-row-bg', hover = idle === '--table-row-bg' ? '--table-row-hover-bg' : idle) {
  await page.mouse.move(0, 0);
  await checkColors(page, selector, { 'background-color': idle });
  try {
    const row = page.locator(selector).first();
    await row.evaluate(el => {
      if (el.closest('.modal-b')) el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    });
    await row.hover({ timeout: 5000 });
    await checkColors(page, selector + ':hover', { 'background-color': hover });
  } finally {
    await page.mouse.move(0, 0);
  }
}

// Đo hình học sau khi áp dụng CSS. Việc chỉ kiểm tra từng thuộc tính
// không phát hiện được hai lề gộp nhau hoặc đệm lồng nhiều lớp.
// Đo tới viền thật của bảng để bắt cả margin, gap của khối cha và đệm vùng cuộn.
export async function checkTableHeadingGap(headings, count = 1) {
  const gaps = await headings.evaluateAll(items => items.map(heading => {
    const next = heading.nextElementSibling;
    const table = next?.matches('table') ? next : next?.querySelector('table');
    if (!table?.getClientRects().length || !heading.getClientRects().length) return null;
    return table.getBoundingClientRect().top - heading.getBoundingClientRect().bottom;
  }));
  assert.equal(gaps.length, count, 'Đủ tiêu đề cần kiểm tra');
  for (const gap of gaps) {
    assert.notEqual(gap, null, 'Cần có bảng hiển thị ngay sau tiêu đề');
    assert.ok(Math.abs(gap) <= 0.5, `Khoảng cách từ tiêu đề đến bảng là ${gap}px, cần 0px`);
  }
}

// Chữ của base-select có thể tràn ngay cả khi CSS khai báo overflow:hidden.
// Đo lớp che chữ và mũi tên trên ô đóng với dữ liệu dài thực sự.
export async function checkLongSelect(field, mustOverflow = true) {
  const metrics = await field.evaluate(el => {
    const style = getComputedStyle(el), cover = getComputedStyle(el, '::before');
    const icon = getComputedStyle(el, '::picker-icon'), spacer = getComputedStyle(el, '::after');
    const text = el.selectedOptions[0].text;
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = [style.fontWeight, style.fontSize, style.fontFamily].join(' ');
    const space = parseFloat(spacer.flexBasis);
    return {
      long: ctx.measureText(text).width > el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - space,
      clipped: style.contain.includes('paint'), title: el.title, text,
      protected: cover.content !== 'none' && cover.backgroundColor === style.backgroundColor
        && cover.paddingRight === style.paddingRight && parseFloat(cover.width) === space && space > parseFloat(icon.width),
      anchored: icon.position === 'absolute' && icon.right === '0px' && icon.paddingRight === style.paddingRight
        && parseFloat(icon.zIndex) > parseFloat(cover.zIndex) && icon.maskImage !== 'none',
    };
  });
  if (mustOverflow) assert.ok(metrics.long, 'Dữ liệu thử phải dài hơn phần chữ được hiển thị');
  assert.equal(metrics.title, metrics.text);
  assert.ok(metrics.clipped && metrics.protected && metrics.anchored, JSON.stringify(metrics));
}

export async function checkEntrySpacing(page) {
  const result = await page.evaluate(() => {
    const errors = [], root = getComputedStyle(document.documentElement);
    const check = (name, actual, token) => {
      const expected = parseFloat(root.getPropertyValue(token));
      if (!(Math.abs(actual - expected) <= 0.5)) errors.push([name, actual, token, expected]);
    };
    const rect = el => el.getBoundingClientRect();
    const sheet = document.querySelector('.qc-sheet-wrap');
    const panel = sheet.parentElement;
    check('Đầu bảng nhập', rect(sheet).top - rect(sheet.previousElementSibling).bottom, '--panel-content-gap');
    check('Đáy bảng nhập', rect(panel).bottom - panel.clientTop - rect(sheet).bottom, '--panel-content-gap');
    const tree = document.querySelector('.tree-tools');
    if (tree?.getClientRects().length) check('Tìm danh mục', rect(tree).top - rect(tree.previousElementSibling).bottom, '--panel-header-py');
    const bodies = document.querySelectorAll('.entry-secondary-body');
    for (const body of bodies) {
      const box = rect(body), children = [...body.children].filter(e => e.getClientRects().length);
      let bottom = rect(body.previousElementSibling).bottom;
      for (const item of children) {
        const b = rect(item);
        check(item.className + ' / trên', b.top - bottom, '--panel-content-gap');
        check(item.className + ' / trái', b.left - box.left, '--panel-padding');
        check(item.className + ' / phải', box.right - b.right, '--panel-padding');
        bottom = b.bottom;
      }
      check(body.parentElement.className + ' / đáy', box.bottom - bottom, '--panel-content-gap');
    }
    return { count: bodies.length, errors };
  });
  assert.equal(result.count, 2);
  assert.deepEqual(result.errors, []);
}

export async function checkPanelSpacing(page, required = []) {
  const result = await page.evaluate(metrics => {
    const root = getComputedStyle(document.documentElement);
    const seen = new Set(), errors = [];
    const verify = (label, actual, token) => {
      const expected = parseFloat(root.getPropertyValue(token));
      if (!Number.isFinite(expected) || Math.abs(actual - expected) > 0.5) {
        errors.push(`${label} = ${actual}px, cần ${token} (${expected}px)`);
      }
    };
    for (const heading of document.querySelectorAll('.panel > :is(h2.panel-title,.panel-head):first-child')) {
      if (!heading.getClientRects().length) continue;
      const name = heading.textContent.trim().slice(0, 55);
      const bottom = heading.getBoundingClientRect().bottom;
      if (parseFloat(getComputedStyle(heading).marginBottom)) errors.push(name + ' có lề dưới tiêu đề');
      const body = heading.nextElementSibling;
      if (!body?.getClientRects().length) continue;
      const style = getComputedStyle(body);
      const gap = body.getBoundingClientRect().top - bottom;
      // Đo đến viền hộp thông báo. Đệm bên trong hộp chỉ tạo khoảng cách tới chữ.
      const alertBox = body.matches('.alert') && metrics.some(([selector]) => body.matches(selector));
      if (!alertBox && gap > 0.5 && parseFloat(style.paddingTop) > 0) errors.push(name + ' có cả lề ngoài và đệm trên');
      for (const [selector, token, child] of metrics) {
        if (!body.matches(selector)) continue;
        // Khung con CAPA, biểu đồ và vùng cuộn ngoại kiểm có chế độ thu gọn riêng.
        if (body.closest('.nce-capa-group,.eqa-series-chart-panel,.eqa-analysis-main,.eqa-corrective-inspector')) continue;
        const target = child ? body.querySelector(child) : body;
        if (!target?.getClientRects().length) continue;
        seen.add(selector);
        const box = target.getBoundingClientRect();
        verify(name, box.top - bottom + (child ? body.scrollTop : 0), token);
        if (target.matches('label')) {
          verify(name + ' / lề trái', box.left - heading.getBoundingClientRect().left, '--panel-padding');
          verify(name + ' / nhãn đến ô nhập', target.control.getBoundingClientRect().top - box.bottom, '--field-label-gap');
        }
      }
    }
    return { width: window.innerWidth, errors, seen: [...seen] };
  }, panelSpacing);
  for (const selector of required) assert.ok(result.seen.includes(selector), 'Chưa đo khoảng cách ' + selector);
  assert.deepEqual(result.errors, [], result.width + 'px / ' + result.errors.join('\n'));
  return result.seen;
}

export async function checkRoles(page, state) {
  const required = state && states[state];
  if (state) assert.ok(required, state);
  const active = required ? rules.flatMap(rule => {
    const selectors = rule.selectors.filter(s => required.includes(s));
    if (!selectors.length) return [];
    return [{ ...rule, selectors, rendered: rule.rendered === rule.selectors.join(', ') ? selectors.join(', ') : rule.rendered }];
  }) : rules;
  const result = await page.evaluate(measureRoles, active);
  if (required) {
    for (const selector of required) assert.ok(result.seen.includes(selector), state + ' chưa đo được ' + selector);
    assert.deepEqual(result.problems, [], state + ' / ' + result.problems.join('\n'));
  }
  return result;
}
