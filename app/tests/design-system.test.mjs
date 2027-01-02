// Quy tắc giao diện và thang giá trị dùng chung, xem docs/DESIGN-SYSTEM.md.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
import { parse as parseCss } from 'postcss';
import { contrastRatio, flat, FONT_SIZE_TOKENS, TOKEN, tokensSrc, validTracking, validWeight, weights } from './helpers/design-tokens.mjs';
import { cssViolations, hasRawColor, primitiveColors, references } from './helpers/css-roles.mjs';
import { states } from '../e2e/ui-roles.mjs';
import { column, dataMetrics, gridHeaders, headerMetrics, panelSpacing, roles, standaloneTableHeadings } from './helpers/ui-roles.mjs';
import { readEntryPageSources, readSigmaPageSources } from './helpers/page-source.mjs';
import { REPORT_TYPOGRAPHY_CSS } from '../main/domain/report-typography.ts';
import { PLAIN_HTTP_PAGE } from '../main/lan/plain-http-page.ts';
import { REPORT_PALETTE_CSS } from '../main/domain/report-palette.ts';
import { chartLevelColor, CHART_BIAS_TEXT, CHART_LIMIT_LINE, SIGMA_CHART_COLORS } from '../renderer/lib/chart-colors.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STYLE_DIR = join(ROOT, 'renderer/styles');
function cssFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? cssFiles(path)
      : entry.name.endsWith('.css') ? [path] : [];
  });
}
const ALL = cssFiles(STYLE_DIR);
const TOKENS_FILE = join(STYLE_DIR, 'tokens.css');
const PAGE_CSS = ALL.filter((f) => f !== TOKENS_FILE);
// Bỏ comment trước khi đếm: phần giải thích được phép nhắc lại một mã hex cũ
// để ghi lý do, đó là tài liệu chứ không phải giá trị đang có hiệu lực.
const pageSrc = PAGE_CSS.map((f) => readFileSync(f, 'utf8')).join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const MANAGE_CSS = join(STYLE_DIR, 'pages', 'manage.css');

function invalidFontSizes(source, file) {
  const invalid = [];
  parseCss(source, { from: file }).walkDecls(/^font-size$/i, (declaration) => {
    const token = /^var\(\s*(--[a-z0-9-]+)\s*\)$/.exec(declaration.value)?.[1];
    // Chỉ ẩn ký tự của nút mở cấu hình nâng cao. Dấu +/− từ ::before dùng token cỡ chữ.
    const hidesAdvancedMarker = declaration.value === '0' && file === MANAGE_CSS
      && declaration.parent.selector === '.assay-advanced summary>span:last-child';
    if (declaration.important || (!FONT_SIZE_TOKENS.has(token) && !hidesAdvancedMarker)) invalid.push(declaration);
  });
  return invalid;
}

/* ───────────────────────── HỢP ĐỒNG ───────────────────────── */

test('bảng màu Clinical Precision giữ đúng các neo nhận diện', () => {
  // Bảng màu là clinical navy + mineral teal + cool neutral. Test chốt các
  // neo nhận diện để một trang không tự kéo app về tông xám/teal khác.
  const ANCHORS = {
    '--teal-500': '#0b7c83',   // màu thương hiệu
    '--teal-600': '#086871',
    '--teal-700': '#07545c',
    '--teal-300': '#97c8c6',
    '--teal-100': '#e2f1f0',
    '--gray-900': '#172b35',   // mực chữ + nền tối chung
    '--navy-950': '#14242e',   // neo navy cơ sở
    '--gray-200': '#dce5e9',   // đường kẻ
    '--canvas': '#f5f7f9',     // nền trang
    '--red-600': '#9f3030',
    '--amber-600': '#7a4508',
    '--blue-600': '#285d82',
  };
  for (const [name, value] of Object.entries(ANCHORS)) {
    assert.equal(TOKEN[name], value, `${name} là neo nhận diện Clinical Precision`);
  }
  // Mỗi họ phải đủ 4 bậc để 4 vai trò trạng thái có chỗ lấy.
  for (const fam of ['teal', 'blue', 'amber', 'red']) {
    for (const step of [100, 300, 500, 600]) {
      assert.ok(TOKEN[`--${fam}-${step}`], `thiếu --${fam}-${step}`);
    }
  }
});

test('viền bề mặt mảnh được tách khỏi đường chia và trạng thái active', () => {
  assert.equal(TOKEN['--surface-border'], 'var(--border)',
    'mọi bề mặt có viền dùng cùng một mức 1px rõ ràng');
  assert.equal(TOKEN['--surface-divider'], 'var(--border-subtle)',
    'đường chia nội bộ nhẹ hơn viền bề mặt');
  assert.doesNotMatch(pageSrc, /--surface-border-soft/,
    'không giữ alias viền trung gian khi đã có --surface-divider');
  assert.doesNotMatch(pageSrc, /border:1px solid var\(--(?:line|line-strong|border-subtle)\)/,
    'viền bề mặt không quay lại các alias/độ nhạt không nhất quán');

  const appCss = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  assert.match(appCss, /\.panel\{[^}]*border:1px solid var\(--surface-divider\)/,
    'panel Clinical Precision dùng viền nhẹ và bóng khuếch tán');
  assert.match(appCss, /table\{border:1px solid var\(--surface-divider\)/,
    'bảng độc lập dùng cùng viền nhẹ với panel');
  assert.match(appCss, /\.modal\{[^}]*border:1px solid var\(--surface-divider\)/,
    'modal dùng cùng viền nhẹ với panel');
  const entryCss = readFileSync(join(STYLE_DIR, 'pages', 'entry.css'), 'utf8');
  assert.doesNotMatch(entryCss, /\.lj-mini\.on\{/,
    'thẻ biểu đồ không giữ trạng thái chọn chỉ để đổi màu mà không đổi dữ liệu');
});

test('các khung xếp dọc dùng khoảng cách 16 px', () => {
  const app = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  assert.equal(flat('--panel-stack-gap'), '16px');
  assert.match(app, /\.panel\{[^}]*margin-bottom:var\(--panel-stack-gap\);/);
});

test('thang chữ, độ đậm, dãn dòng, khoảng cách, bo góc đúng hình dạng', () => {
  assert.deepEqual(
    ['xs', 'sm', 'base', 'md', 'lg', 'xl', '2xl'].map((k) => TOKEN[`--text-${k}`]),
    ['13px', '13.5px', '14px', '16px', '20px', '24px', '30px'],
    'thang chữ đọc 14/13.5/13px',
  );
  assert.deepEqual(
    ['normal', 'medium', 'semibold', 'bold'].map((k) => TOKEN[`--weight-${k}`]),
    ['400', '500', '600', '700'],
  );
  assert.deepEqual(
    ['none', 'display', 'heading', 'snug', 'body'].map((k) => TOKEN[`--leading-${k}`]),
    ['1', '1.15', '1.3', '1.4', '1.55'],
  );
  assert.deepEqual(['display', 'tight', 'heading', 'label'].map(name => TOKEN['--tracking-' + name]),
    ['-.03em', '-.02em', '-.01em', '.01em']);
  assert.equal(TOKEN['--title-overline-tracking'], '.06em');
  assert.equal(TOKEN['--table-head-tracking'], '.02em');
  // Lưới 4px + nửa bậc 2/6/10/14 cho mật độ dày. Không có số lẻ nào.
  const space = Object.entries(TOKEN)
    .filter(([k, v]) => /^--space-[0-9]/.test(k) && /px$/.test(v))
    .map(([, v]) => parseInt(v, 10));
  assert.deepEqual(space, [2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 56, 64]);
  for (const v of space) assert.equal(v % 2, 0, `--space-* = ${v}px là số lẻ, không thuộc lưới`);
  assert.equal(flat('--radius-md'), '8px');
  for (const k of ['xs', 'sm', 'lg']) assert.equal(TOKEN[`--radius-${k}`], 'var(--radius-md)');
});

test('tiêu đề và header bảng đi theo thang, không tự đặt cỡ', () => {
  // Trước khi chuẩn hoá, cùng một cấp cấu trúc lại ra ba cỡ khác nhau tuỳ
  // trang: header khối con trong panel là 16px ở Sigma/So sánh hoá chất, 14px
  // ở Nhập QC/Cấu hình chung, 13px ở Cài đặt. Tiêu đề hộp thoại thì 20/16/16.
  assert.deepEqual(
    ['page', 'hero', 'expanded', 'panel', 'sub', 'card', 'overline'].map((k) => flat(`--title-${k}`)),
    ['24px', '24px', '20px', '16px', '14px', '13.5px', '13px'],
    'thang chữ theo vai trò tiêu đề',
  );
  // Các bảng gọn giữ cùng thang chữ, chiều cao và lề tên cột.
  assert.equal(flat('--table-head-size'), '13.5px');
  assert.equal(flat('--table-head-size-sm'), '13.5px');
  for (const key of ['--table-head-weight', '--title-panel-weight', '--title-sub-weight', '--title-card-weight']) {
    assert.equal(flat(key), '600', key);
  }
  assert.equal(flat('--table-body-size'), '13.5px');
  assert.equal(flat('--text-base'), '14px');
  assert.equal(flat('--text-xs'), '13px');
  assert.equal(flat('--sidebar-group-font-size'), '11px');
  assert.equal(flat('--table-header-h'), '40px');
  assert.equal(flat('--table-cell-px'), '12px');
  assert.equal(flat('--modal-w-assay'), '940px');
  assert.equal(flat('--table-radius'), '8px', 'bảng dữ liệu chỉ bo nhẹ 8px');
  assert.equal(flat('--table-head-tracking-sm'), flat('--table-head-tracking'),
    'bảng gọn không tự đổi typography so với bảng chính');
});

test('hàng dữ liệu phân cấp theo vai trò, không phụ thuộc cách căn lề', () => {
  assert.deepEqual(['--table-body-size', '--table-body-weight', '--table-emphasis-weight',
    '--table-note-size', '--table-note-weight'].map(name => flat(name)), ['13.5px', '400', '700', '13px', '500']);
  // Bắt cả bảng ít mở mà bộ dữ liệu Electron chưa có hàng.
  parseCss(pageSrc).walkRules(rule => {
    for (const selector of rule.selectors) {
      if (!/(?:^|[ >])td(?:\.num)?$/.test(selector)) continue;
      for (const { prop, value } of rule.nodes) {
        if (prop === 'font-size') assert.equal(value, 'var(--table-body-size)', selector);
        if (prop === 'font-weight') assert.equal(value, selector.endsWith('.num')
          ? 'var(--table-emphasis-weight)' : 'var(--table-body-weight)', selector);
      }
    }
  });
});

test('tiêu đề và hàng dữ liệu dùng chung chiều cao và lề theo vai trò', () => {
  for (const [name, px] of Object.entries({
    '--panel-content-gap': 16, '--panel-padding': 20, '--field-label-gap': 6,
    '--panel-header-h': 48, '--subpanel-header-h': 44, '--panel-header-px': 20, '--panel-header-py': 8,
    '--toolbar-gap': 8, '--split-header-px': 12, '--subpanel-header-px': 16,
    '--modal-padding': 20, '--modal-header-py': 16, '--control-h': 36, '--control-h-compact': 32,
  })) assert.equal(flat(name), px + 'px', name);
  assert.equal(TOKEN['--standalone-heading-px'], 'var(--space-0)');
  assert.equal(flat('--standalone-heading-px'), '0');
  assert.equal(TOKEN['--toolbar-h'], 'calc(var(--control-h) + 2 * var(--panel-header-py) + 1px)');
  assert.equal(TOKEN['--modal-header-h'], 'calc(var(--control-h-compact) + 2 * var(--modal-header-py) + 1px)');

  const styles = new Map();
  parseCss(pageSrc).walkRules(rule => {
    for (const selector of rule.selectors) {
      const style = styles.get(selector) ?? {};
      // Kiểm tra cả các quy tắc ghi đè ở trang ít mở. Ô thông báo trống
      // của Westgard không phải một bản ghi. Căn dọc do từng bảng chọn.
      const dataCell = /(?:^|[\s>])(?:td(?=[.:#\[]|$)|:is\(th,td\))[^\s>+~]*$/.test(selector)
        && !selector.includes('::') && selector !== '.wg-table td.wg-table-empty';
      for (const { prop, value } of rule.nodes) {
        if (!prop) continue;
        if (dataCell && prop.startsWith('padding')) {
          const standard = prop === 'padding' ? 'var(--table-cell-py) var(--table-cell-px)'
            : /-(?:inline|left|right)/.test(prop) ? 'var(--table-cell-px)' : 'var(--table-cell-py)';
          assert.equal(value, standard, selector + ' / ' + prop);
        }
        if (prop === 'padding') {
          const [top, right = top, bottom = top, left = right] = value.split(/\s+/);
          Object.assign(style, { 'padding-left': left, 'padding-right': right, 'padding-top': top, 'padding-bottom': bottom });
        } else style[prop] = value;
        if (isColumnHeader(selector) && prop === 'height') assert.equal(value, 'var(--table-header-h)', selector);
      }
      styles.set(selector, style);
    }
  });
  for (const { selectors, tokens } of [...headerMetrics, ...dataMetrics]) {
    for (const selector of selectors) {
      const style = styles.get(selector);
      assert.ok(style, selector);
      for (const [prop, name] of Object.entries(tokens)) {
        // Một số biến thể chỉ thay chiều cao, lề vẫn lấy từ lớp cơ sở.
        const base = {
          '.panel>.panel-head:first-child:has(input,select,button,.btn)': '.panel>.panel-head:first-child',
          '.eqa-schedule-rail>.panel-head:first-child': '.panel>.panel-head:first-child',
          '.range-summary-header:has(.dayseg)': '.entry-secondary-summary',
          '.stock-item-recent .rcfg-toolbar': '.stock-item-detail .rcfg-toolbar',
        }[selector];
        assert.equal(style[prop] ?? styles.get(base)?.[prop], 'var(' + name + ')', selector + ' / ' + prop);
      }
    }
  }
});

test('cỡ chữ trong stylesheet giao diện dùng đúng token đã định', () => {
  const bad = ALL.flatMap((file) => invalidFontSizes(readFileSync(file, 'utf8'), file)
    .map((declaration) => `${relative(ROOT, file)}:${declaration.source.start.line}: ${declaration}`));
  assert.deepEqual(bad, [], 'dùng một bậc của thang, đừng thêm tên cỡ chữ mới');
});

test('bộ kiểm cỡ chữ nhận khai báo CSS lồng, bỏ qua chú thích và bắt giá trị ngoài thang', () => {
  const valid = `
    /* Cỡ chữ trong chú thích: font-size: 9px */
    .label::before { content: 'font-size: 9px'; }
    @media (width < 600px) { .label { FONT-SIZE : var( --text-sm ); } }
  `;
  assert.deepEqual(invalidFontSizes(valid), []);
  const marker = '.assay-advanced summary>span:last-child { font-size: 0 }';
  assert.deepEqual(invalidFontSizes(marker, MANAGE_CSS), []);
  assert.equal(invalidFontSizes(marker, join(STYLE_DIR, 'app.css')).length, 1);

  const invalid = `
    .a { font-size : 15px }
    .b { font-size: clamp(10px, 1vw, 16px); }
    .c { font-size: calc(var(--text-sm) + 1px); }
    .d { font-size: 90%; }
    .e { font-size: var(--text-sm, 12px); }
    .f { font-size: var(--space-2); }
    .g { font-size: var(--text-sm) !important; }
    .h { font-size: inherit; }
    .i { font-size: 0; }
  `;
  assert.deepEqual(invalidFontSizes(invalid, MANAGE_CSS).map((declaration) => declaration.parent.selector),
    ['.a', '.b', '.c', '.d', '.e', '.f', '.g', '.h', '.i']);
});

test('tiêu đề bảng thường và bảng gọn dùng đúng kích thước quy định', () => {
  const source = (name) => readFileSync(join(STYLE_DIR, 'pages', name), 'utf8');
  const manage = source('manage.css');
  const sigma = source('sigma.css');
  const reagent = source('reagent.css');

  // Bảng danh sách Cấu hình, ma trận mục tiêu và OPSpecs là bảng lớn: 13.5px/40px.
  assert.match(manage, /\.rcfg-list>table thead th\{[^}]*font-size:var\(--table-head-size\)/);
  assert.match(manage, /\.config-shell input[^}]*height:var\(--control-h\)[^}]*min-height:var\(--control-h\)/,
    'toàn bộ control trong Cấu hình dùng mật độ 36px, không kéo theo modal');
  assert.match(manage, /\.target-head\{[^}]*font-size:var\(--table-head-size\)[^}]*letter-spacing:var\(--table-head-tracking\)/);
  assert.match(sigma, /\.sg-design-table th\{[^}]*height:var\(--table-header-h\)[^}]*font-size:var\(--table-head-size\)[^}]*letter-spacing:var\(--table-head-tracking\)/);
  assert.match(sigma, /\.sg-design-table td\{[^}]*height:var\(--table-row-h\)/);
  assert.match(readSigmaPageSources(), /<th [^>]*scope="colgroup">(?:\s*<\w+[^>]*>)*Mức \{level\}/,
    'bảng kỳ dùng tiêu đề nhóm cho từng mức QC');
  assert.match(sigma, /\.sg-period-table \.sg-month\{[^}]*position:sticky;left:0/);
  assert.doesNotMatch(readSigmaPageSources(), /className="sg-edit"|SigmaPeriodDrawer/);
  assert.equal(styleOf('.sg-percent-field').height, 'var(--control-h)', 'khung chung của ô số và biểu tượng cao 36px');
  assert.match(sigma, /\.sg-level-input-row input\.sg-number\{[^}]*height:100%;min-height:0;[^}]*font-size:var\(--text-base\)[^}]*font-weight:var\(--weight-normal\)/,
    'ô CV/Bias lấp đầy phần trong khung và giữ cỡ chữ nhập liệu');
  assert.equal(styleOf('.sg-percent-action')['border-left'], '1px solid var(--surface-divider)');
  assert.match(sigma, /\.sg-add-period-picker label\{[^}]*gap:var\(--field-label-gap\)/);
  assert.match(readSigmaPageSources(), /table=\{active \? props : undefined\}/, 'chỉ mở ô nhập ở kỳ đang chọn');
  assert.doesNotMatch(readSigmaPageSources(), /Ngân sách MU/,
    'MU chỉ được đánh giá ở bảng chi tiết bên dưới, không lặp lại trong workspace Sigma');
  // Bảng phụ cũng giữ hàng tên cột cao 40 px.
  for (const selector of ['\\.sg-cohort-table th']) {
    assert.match(sigma, new RegExp(`${selector}\\{[^}]*font-size:var\\(--table-head-size-sm\\)[^}]*letter-spacing:var\\(--table-head-tracking-sm\\)[^}]*height:var\\(--table-header-h\\)`));
  }
  assert.match(sigma, /\.sg-eqa-table th\{[^}]*height:var\(--table-header-h\)[^}]*font-size:var\(--table-head-size\)[^}]*letter-spacing:var\(--table-head-tracking\)/);
  assert.match(sigma, /\.sg-eqa-del\{min-width:0;margin:0 auto;\}/);
  assert.match(sigma, /\.sg-eqa-table td input\[inputmode=decimal\]\{[^}]*width:min\(100%,120px\)[^}]*height:var\(--control-h\)[^}]*margin:0 auto;/);
  assert.match(reagent, /\.rc-pair-head \{[^}]*min-height:\s*var\(--table-header-h\)[^}]*font-size:\s*var\(--table-head-size-sm\)[^}]*letter-spacing:\s*var\(--table-head-tracking-sm\)/);
  const westgard = source('westgard.css');
  assert.match(
    westgard,
    /\.wg-guide th,\.wg-guide td\{[^}]*padding:var\(--table-cell-py\) var\(--table-cell-px\)/,
    'bảng hướng dẫn Westgard dùng đệm chuẩn của bảng',
  );
  assert.match(
    westgard,
    /\.wg-lot-name\.is-current\{color:var\(--text-accent\);\}/,
    'mã lô đang vận hành dùng màu teal ngữ nghĩa của hệ thống',
  );
  assert.match(
    westgard,
    /\.wg-chart-control\{margin:var\(--space-4\) var\(--panel-padding\);\}/,
    'vùng đổi biểu đồ Westgard có khoảng thở section ở trên và dưới, cùng gutter panel',
  );
  assert.match(
    westgard,
    /\.wg-observed-meta\{color:var\(--text-secondary\);font-weight:var\(--weight-semibold\);\}/,
    'thống kê quan sát ở tiêu đề mức là thông tin phụ, không lấn át Mean/SD đích',
  );
});

// Bỏ qua chú thích nổi và dòng chia nhóm trong thân bảng.
function isColumnHeader(selector) {
  return /(?:^|[\s>])th(?=[.:#\[]|$)[^\s>+~]*$/.test(selector)
    && !selector.includes('::');
}

test('giữ màu nền và màu chữ chuẩn của từng loại tiêu đề', () => {
  assert.equal(flat('--surface-page-header'), '#ffffff');
  assert.equal(flat('--surface-section-header'), '#fbfcfd');
  assert.equal(TOKEN['--drawer-header-bg'], 'var(--surface-section-header)');
  assert.equal(flat('--table-title-bg'), flat('--surface-section-header'));
  assert.equal(flat('--table-head-bg'), '#edf2f4');
  assert.equal(TOKEN['--table-head-ink'], 'var(--text-tertiary)');
  assert.equal(flat('--surface'), '#ffffff');
  assert.equal(flat('--title-page-weight'), '700');
  assert.equal(flat('--button-font-weight'), '600');
  assert.equal(flat('--button-font-size'), '14px');
});

test('màu hàng bảng, lưới và danh sách thống nhất theo trạng thái', () => {
  assert.equal(flat('--table-row-bg'), '#ffffff');
  assert.equal(flat('--table-row-hover-bg'), '#eff8f7');
  assert.equal(flat('--table-row-selected-bg'), '#e2f1f0');
  const merged = '.eqa-schedule-list tbody tr';
  const rows = ['tbody tr', '.target-row', '.assay-rule-row', '.rc-pair-row',
    '.tnode', '.mrow', '.refrow', '.eqa-assay-item'];
  const selected = ['tbody tr.is-selected', 'tbody tr[aria-selected="true"]', '.tn-config.on', '.mrow.on',
    '.eqa-assay-item.is-selected',
    '.stock-count-grid tbody tr:has(>td:first-child>input[type=checkbox]:checked)',
    '.stock-control-table tbody tr:has(>td:first-child>input[type=checkbox]:checked)',
    '.stock-table tbody tr.stock-current', '.stock-table tbody tr:has(.stock-inspect[aria-expanded=true])',
    '.config-shell-main .history-table tbody tr:has(.row-action[aria-expanded="true"])'];
  const backgrounds = new Map();
  parseCss(pageSrc).walkDecls(/^background(?:-color)?$/, decl => {
    for (const selector of decl.parent.selectors) {
      backgrounds.set(selector, decl.value);
      // Bảng có ô gộp chỉ tô các ô thuộc riêng dòng đang trỏ.
      if (selector === merged + ':hover') continue;
      const row = rows.find(row => selector.endsWith(row) || selector.endsWith(row + ':hover'));
      if (row) assert.equal(decl.value, selector.endsWith(':hover') ? 'var(--table-row-hover-bg)' : 'var(--table-row-bg)', selector);
    }
  });
  for (const row of rows) {
    assert.equal(backgrounds.get(row), 'var(--table-row-bg)', row);
    assert.equal(backgrounds.get(row + ':hover'), 'var(--table-row-hover-bg)', row);
  }
  for (const row of selected) assert.equal(backgrounds.get(row), 'var(--table-row-selected-bg)', row);
  assert.equal(backgrounds.get(merged + ':hover'), 'var(--table-row-bg)');
  const single = 'td:is(:not([rowspan]),[rowspan="1"])';
  const hover = [...backgrounds.keys()].find(s => s.replace(/\s+>/g, '>') ===
    merged + ':has(>' + single + ':hover)>' + single);
  assert.equal(backgrounds.get(hover), 'var(--table-row-hover-bg)');
});

test('phân tách màu của đường chia, điều khiển, trạng thái và biểu đồ', () => {
  const styles = new Map();
  parseCss(pageSrc).walkDecls(d => {
    if (!d.parent.selectors) return;
    if (d.prop.startsWith('border')) {
      assert.doesNotMatch(d.value, /var\(--(?:border(?:-subtle)?|text-[\w-]+)\)/, d.parent.selector);
    }
    if (d.prop === 'color') assert.doesNotMatch(d.value, /var\(--accent-active\)/, d.parent.selector);
    if (d.value.includes('var(--text-disabled)')) {
      for (const selector of d.parent.selectors) assert.match(selector, /:disabled|aria-disabled|\.is-disabled/, selector);
    }
    if (/\.(?:tag|alert|pill|count)\b/.test(d.parent.selector)) {
      assert.doesNotMatch(d.value, /var\(--chart-/, d.parent.selector);
    }
    for (const selector of d.parent.selectors) styles.set(selector + '/' + d.prop, d.value);
  });
  const expect = (selector, prop, token) => assert.equal(styles.get(selector + '/' + prop), 'var(' + token + ')', selector);
  expect('.confirm-modal-actions', 'background', '--modal-footer-bg');
  expect('.eqa-analysis-layer', 'background', '--surface-interactive-overlay');
  expect('.sg-eqa-summary .sg-eqa-average', 'color', '--accent-text');
  expect('.sg-mu-within', 'color', '--success-text');
  expect('.qc-add-run-btn', 'color', '--accent-text');
  expect('.eqa-cal-day.is-out', 'color', '--text-tertiary');
  expect('.eqa-zcell.is-empty', 'color', '--text-tertiary');
  expect('.eqa-zcell.is-empty .eqa-cell-button:disabled', 'color', '--text-disabled');
  expect('.tag.warn[data-due="soon"]', 'background', '--due-soon-bg');
  expect('.tag.warn[data-due="today"]', 'background', '--due-today-bg');
  for (const name of ['--due-soon-bg', '--due-today-bg']) {
    assert.match(TOKEN[name], /var\(--warning-/);
    assert.doesNotMatch(TOKEN[name], /--chart-/);
  }
});

test('ô chọn, gợi ý và menu thao tác dùng chung màu dropdown theo trạng thái', () => {
  assert.equal(TOKEN['--dropdown-bg'], 'var(--surface)');
  assert.equal(TOKEN['--dropdown-ink'], 'var(--text-primary)');
  assert.equal(TOKEN['--dropdown-hover-bg'], 'var(--surface-subtle)');
  assert.equal(TOKEN['--dropdown-hover-ink'], 'var(--accent)');
  assert.equal(TOKEN['--dropdown-selected-bg'], 'var(--accent)');
  assert.equal(TOKEN['--dropdown-selected-ink'], 'var(--on-accent)');
  assert.equal(TOKEN['--dropdown-disabled-ink'], 'var(--text-disabled)');
  const css = parseCss(readFileSync(join(STYLE_DIR, 'app.css'), 'utf8'));
  const check = (selector, background, ink) => {
    const properties = {};
    css.walkRules(selector, rule => rule.walkDecls(decl => { properties[decl.prop] = decl.value; }));
    if (background) assert.equal(properties.background, 'var(' + background + ')', selector);
    if (ink) assert.equal(properties.color, 'var(' + ink + ')', selector);
    return properties;
  };
  for (const selector of ['select::picker(select)', '.search-select-menu', '.dropdown-actions']) {
    const menu = check(selector, '--dropdown-bg');
    assert.equal(menu.border, '1px solid var(--surface-border)', selector);
    assert.equal(menu['box-shadow'], 'none', selector);
  }
  for (const selector of ['option', '.search-select-option', '.dropdown-actions>button']) {
    check(selector, '--dropdown-bg', '--dropdown-ink');
  }
  for (const selector of ['option:is(:hover,:focus-visible)', '.search-select-option:is(:hover,:focus-visible,.is-active)',
    '.dropdown-actions>button:is(:hover,:focus-visible):enabled']) {
    check(selector, '--dropdown-hover-bg', '--dropdown-hover-ink');
  }
  for (const selector of ['option:checked', '.search-select-option[aria-selected=true]']) {
    check(selector, '--dropdown-selected-bg', '--dropdown-selected-ink');
  }
  check('option:disabled', '--dropdown-bg', '--dropdown-disabled-ink');
  check('.dropdown-actions>button:disabled', null, '--dropdown-disabled-ink');
});

test('CSS trang không đổi màu dropdown hoặc trả danh sách về kiểu của hệ điều hành', () => {
  const selector = /(?:^|[ >,(+~])(?:select|option)\b|\.(?:dropdown-actions|more-actions-list|search-select-(?:option|menu)|assay-machine-select|panel-test-select)\b|\[role=["']?(?:option|listbox)\b/;
  const violations = [];
  for (const file of cssFiles(join(STYLE_DIR, 'pages'))) {
    parseCss(readFileSync(file, 'utf8')).walkDecls(/^(?:background(?:-color)?|color|(?:-webkit-)?appearance)$/, decl => {
      for (const part of decl.parent.selectors) {
        // Không tính màu của khung cha hoặc phần trang trí mũi tên. Vẫn kiểm tra ::picker(select).
        const target = part.replace(/:has\([^)]*\)/g, '');
        if (selector.test(target) && !/::(?:before|after|picker-icon)$/.test(target)) {
          violations.push(relative(STYLE_DIR, file) + ' ' + part + ' ' + decl);
        }
      }
    });
  }
  assert.deepEqual(violations, []);
  const renderer = join(ROOT, 'renderer');
  for (const file of readdirSync(renderer, { recursive:true }).filter(file => file.endsWith('.tsx'))) {
    assert.doesNotMatch(readFileSync(join(renderer, file), 'utf8'), /<datalist\b/i,
      file + ' cần dùng SuggestionField để giữ được màu danh sách gợi ý');
  }
});

test('CSS gắn đúng token chữ và màu theo vai trò, kể cả khi hai token cùng giá trị', () => {
  const styles = new Map();
  const css = parseCss(pageSrc);
  css.walkDecls(/^(?:font-size|font-weight|color|background(?:-color)?)$/i, decl => {
    const prop = decl.prop.toLowerCase() === 'background' ? 'background-color' : decl.prop.toLowerCase();
    const token = /^var\(\s*(--[\w-]+)\s*\)$/.exec(decl.value)?.[1];
    for (const selector of decl.parent.selectors) {
      const style = styles.get(selector) ?? {};
      style[prop] = token;
      styles.set(selector, style);
      if (isColumnHeader(selector) || gridHeaders.includes(selector)) {
        const compact = prop === 'font-size' && token === '--table-head-size-sm';
        const expected = selector === '.sg-period-table th' && prop === 'background-color' ? '--table-title-bg' : column[prop];
        if (!compact) assert.equal(token, expected, `${selector} / ${prop}`);
      }
      if (selector.endsWith('h2.panel-title:first-child') && prop.startsWith('font-')) {
        assert.equal(token, prop === 'font-size' ? '--title-panel' : '--title-panel-weight', selector);
      }
    }
  });
  for (const { selectors, tokens } of roles) {
    for (const selector of selectors) {
      for (const [prop, name] of Object.entries(tokens)) {
        assert.ok(TOKEN[name], name);
        assert.equal(styles.get(selector)?.[prop], name, `${selector} / ${prop}`);
      }
    }
  }
  // Tựa trên bản xem trước biểu mẫu ngoại kiểm giữ kiểu chữ của bản in.
  for (const [selector, style] of styles) {
    const size = style['font-size'];
    if (!size?.startsWith('--title-') || selector === '.eqa-paper .eqa-paper-title') continue;
    const weight = size === '--title-hero' ? '--title-page-weight' : size + '-weight';
    assert.equal(style['font-weight'], weight, selector);
  }
});

test('nhóm nút trên các thanh công cụ dùng khoảng cách theo vai trò', () => {
  for (const selector of ['.wg-export-actions', '.sg-data-head-actions', '.eqa-report-actions', '.report-actions', '.rc-header-actions']) {
    assert.equal(styleOf(selector).gap, 'var(--toolbar-gap)', selector);
  }
  assert.equal(styleOf('.rc-filters').gap, 'var(--toolbar-gap)');
});

test('bộ chọn tháng và nút về hôm nay dùng một khai báo kích thước chung', () => {
  const selectors = ['.qc-month-picker select', '.qc-current-month', '.qc-today-jump'];
  for (const prop of ['height', 'min-height', 'font-size', 'padding']) {
    const rules = new Set();
    colorRules.walkDecls(prop, decl => {
      if (decl.parent.selectors?.some(s => selectors.includes(s))) rules.add(decl.parent);
    });
    assert.equal(rules.size, 1, prop);
    const [rule] = rules;
    assert.ok(selectors.every(s => rule.selectors.includes(s)), prop);
  }
  assert.equal(styleOf('.qc-current-month').height, 'var(--control-h-compact)');
});

test('khung kho xếp dọc và tiêu đề ngoại kiểm dùng đúng token theo bố cục', () => {
  assert.equal(styleOf('.stock-overview').gap, 'var(--panel-stack-gap)');
  assert.equal(flat('--title-expanded-weight'), '700');
  for (const [selector, role] of [['.eqa-analysis-heading h2', 'panel'], ['.eqa-analysis-drawer[data-expanded=true] .eqa-analysis-heading h2', 'expanded']]) {
    const title = styleOf(selector);
    assert.equal(title['font-size'], 'var(--title-' + role + ')');
    assert.equal(title['font-weight'], 'var(--title-' + role + '-weight)');
  }
});

test('nền nút nguy hiểm độc lập với màu chữ ở cả ba trạng thái', () => {
  assert.equal(TOKEN['--button-danger-bg'], 'var(--red-600)');
  for (const state of ['', 'hover', 'active']) {
    const selector = '.btn.danger' + (state ? ':' + state + ':not(:disabled)' : '');
    const token = '--button-danger' + (state ? '-' + state : '') + '-bg';
    assert.equal(styleOf(selector).background, 'var(' + token + ')', selector);
    assert.doesNotMatch(TOKEN[token], /--danger-text/);
  }
});

test('vai trò chỉ có trong luồng nghiệp vụ phải có ca Electron gọi phép đo', () => {
  const dir = join(ROOT, 'e2e');
  const scenarios = readdirSync(dir).filter(file => file.endsWith('.e2e.mjs'))
    .map(file => readFileSync(join(dir, file), 'utf8')).join('\n');
  const measured = new Set([...scenarios.matchAll(/await checkRoles\(page, '([^']+)'\)/g)].map(m => m[1]));
  assert.deepEqual(measured, new Set(Object.keys(states)));
  const selectors = new Set([...roles, ...headerMetrics, ...dataMetrics].flatMap(rule => rule.selectors));
  for (const selector of Object.values(states).flat()) assert.ok(selectors.has(selector), selector);
});

test('trang hướng dẫn Firebase dùng token và stylesheet riêng', () => {
  const guide = readFileSync(join(ROOT, 'renderer/firebase-guide.html'), 'utf8');
  assert.match(guide, /href="\.\/styles\/tokens\.css"/);
  assert.match(guide, /href="\.\/styles\/firebase-guide\.css"/);
  assert.doesNotMatch(guide, /<style\b|\sstyle\s*=/i);
});

test('CSS trang không định nghĩa lại token hệ thống để đổi kiểu cục bộ', () => {
  parseCss(pageSrc).walkDecls(/^--/, decl => {
    if (!Object.hasOwn(TOKEN, decl.prop)) return;
    const selector = decl.parent.selector;
    if (decl.prop === '--focus-ring' && selector.includes('[aria-invalid="true"]') && decl.value === 'var(--danger-accent)') return;
    assert.fail(`${selector} ghi đè ${decl}`);
  });
});

test('bản đồ z dùng đúng chữ tiêu đề cột của bảng hệ thống', () => {
  const eqa = readFileSync(join(STYLE_DIR, 'pages', 'eqa.css'), 'utf8');
  assert.match(
    eqa,
    /\.eqa-zmap thead th\{[^}]*background:var\(--table-head-bg\);[^}]*color:var\(--table-head-ink\);[^}]*font-size:var\(--table-head-size\);[^}]*font-weight:var\(--table-head-weight\);[^}]*letter-spacing:var\(--table-head-tracking\);/,
    'tiêu đề “Xét nghiệm” và các cột đợt phải cùng cỡ, màu, độ đậm và tracking với bảng chuẩn',
  );
  assert.match(
    eqa,
    /\.eqa-zmap thead \.eqa-zmap-test\{[^}]*vertical-align:middle;/,
    'cột “Xét nghiệm” chỉ có một dòng nên phải căn giữa dọc, không đi theo đáy của tiêu đề đợt hai dòng',
  );
});

test('nhóm chuyển chế độ cao bằng ô chọn cùng hàng, bộ lọc phụ dùng cỡ gọn', () => {
  assert.equal(styleOf('.dayseg').height, 'var(--control-h)');
  assert.equal(styleOf('.dayseg.compact').height, 'var(--control-h-compact)');
  const button = styleOf('.dayseg button');
  assert.equal(button['align-self'], 'stretch');
  assert.equal(button.height, 'auto');
  assert.equal(button['min-height'], '0');
  for (const [file, label] of [['EqaSchedule', 'Cách xem lịch'], ['EqaRoundPanel', 'Nội dung danh sách đợt']]) {
    const source = readFileSync(join(ROOT, 'renderer', 'pages', 'eqa', file + '.tsx'), 'utf8');
    const group = source.match(new RegExp('<div className="([^"]+)" role="group" aria-label="' + label + '"'))?.[1];
    assert.ok(group?.split(' ').includes('dayseg'), label);
    assert.ok(!group.split(' ').includes('compact'), label + ' phải cao bằng ô chọn');
  }
});

test('nhãn đứng trên control dùng thang form chung', () => {
  const appCss = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  const reagent = readFileSync(join(STYLE_DIR, 'pages', 'reagent.css'), 'utf8');

  assert.match(appCss, /label\{[^}]*font-size:var\(--text-sm\)[^}]*color:var\(--text-secondary\)[^}]*font-weight:var\(--weight-semibold\);\}/,
    'nhãn field toàn app dùng token 13.5px/600/màu phụ');
  assert.match(reagent, /\.rc-field label\s*\{\s*display:\s*block;\s*margin:\s*0 0 var\(--field-label-gap\);\s*\}/,
    'nhãn field So sánh hoá chất dùng khoảng cách chuẩn');
  assert.doesNotMatch(reagent, /\.rc-field label\{[^}]*font-size/,
    'Reagent dùng cùng thang nhãn control và không tự tăng độ đậm lên 700');
  // `.field>label` đã bỏ margin-top ở mọi nơi. Rule trang chỉ để đặt lại
  // `margin-top:0` cho nhãn là thừa — từng có 9 rule như vậy (Cài đặt, Sigma,
  // Cấu hình, Người dùng, Westgard, Nhật ký).
  const redundant = [];
  for (const file of PAGE_CSS) {
    if (file.endsWith('app.css')) continue;
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      const onlyLabels = m[1].split(',').every((p) => /^label(?:[.:\[]|$)/.test(p.trim().split(/\s*[>+~]\s*|\s+/).pop() || ''));
      if (onlyLabels && /^\s*margin-top\s*:\s*0\s*;?\s*$/.test(m[2])) redundant.push(`${relative(ROOT, file)}: ${m[1].trim()}`);
    }
  }
  assert.deepEqual(redundant, [], 'nhãn trong .field đã có margin-top 0; nhãn ngoài .field (checkbox) đặt margin trên lớp của nó');
  assert.doesNotMatch(appCss, /\.auth-card label\{font-size:var\(--text-base\)/,
    'nhãn đăng nhập không được tự tăng lên bằng cỡ control');
});

test('Six Sigma dùng trực tiếp danh mục QC, không giữ bộ chọn theo dõi riêng', () => {
  const sigmaPage = readSigmaPageSources();
  const sigma = readFileSync(join(STYLE_DIR, 'pages', 'sigma.css'), 'utf8');

  assert.match(sigmaPage, /const sigmaTestOption = [\s\S]*?value: item\.id, label: item\.name,/,
    'ô chọn chỉ hiện tên xét nghiệm và giữ mã riêng cho từng cấu hình');
  assert.doesNotMatch(sigmaPage, /SigmaTrackingModal|trackingPickerOpen|setTracking\(/,
    'không còn luồng thêm hoặc gỡ xét nghiệm riêng trong Six Sigma');
  assert.doesNotMatch(sigma, /\.sg-tracking-/,
    'không giữ CSS chết của hộp chọn theo dõi đã bỏ');
  assert.doesNotMatch(sigmaPage, /<label>Tên xét nghiệm<\/label>/,
    'tên xét nghiệm đã thể hiện ở selector, không lặp lại ở trường chỉ đọc');
  assert.match(sigmaPage, /<MachineFilter id="sgMachineSelect"[\s\S]*?<TestPicker [\s\S]*?className="field sg-unit-field"/,
    'hàng chọn máy, xét nghiệm và đơn vị theo đúng thứ tự thao tác');
  assert.match(sigma, /\.sg-control-row,\.sg-setup-fields\{grid-template-columns:minmax\(158px,\.6fr\) minmax\(0,1\.4fr\) minmax\(140px,\.4fr\);/,
    'hàng xét nghiệm và hàng TEa dùng chung lưới ba cột');
  assert.match(sigma, /\.sg-setup-fields \.sg-tea-source\{grid-column:1 \/ span 2;\}/);
  assert.match(sigma, /\.sg-setup-fields \.sg-tea-input\{grid-column:3;\}/);
  assert.match(sigmaPage, /<div className="field sg-unit-field"><label htmlFor="sg-unit">Đơn vị<\/label>/,
    'đơn vị nằm trong hàng nhận diện xét nghiệm');
  assert.doesNotMatch(sigmaPage, /Tìm nhanh xét nghiệm/, 'không còn ô tìm nhanh riêng');
  assert.doesNotMatch(sigma, /\.sg-setup-search/, 'không còn CSS của ô tìm nhanh');
});

test('xoá kỳ trong menu chỉ dành cho quản trị viên và ghi rõ tháng', () => {
  const sigmaPage = readSigmaPageSources();
  assert.match(sigmaPage, /onRemove=\{canManage \? \(\) => afterEdit\(removePeriodRow\) : undefined\}/);
  assert.match(sigmaPage, /const label = selected && vnPeriod\(selected\.period\)/);
  assert.match(sigmaPage, /onRemove && selected && <MoreActions/);
  assert.match(sigmaPage, /label: `Xoá kỳ \$\{label\}`, icon: <TrashIcon \/>, danger: true, run: onRemove/);
});

test('header sticky chỉ có một đường đáy', () => {
  const entry = readFileSync(join(STYLE_DIR, 'pages', 'entry.css'), 'utf8');
  assert.match(entry, /\.qc-sheet th\{[^}]*box-shadow:none;/,
    'header bảng Nhập QC dùng border-bottom chung, không tự đổ shadow theo từng ô');
  assert.doesNotMatch(entry, /box-shadow:0 1px 0 var\(--table-head-border\)/,
    'không chồng shadow lên border-bottom của header');
});

test('header mức QC có tooltip nhưng không giả làm liên kết', () => {
  const entry = readFileSync(join(STYLE_DIR, 'pages', 'entry.css'), 'utf8');
  assert.match(entry, /\.qc-sheet th\.qc-level-head\{cursor:help;text-decoration:none;/,
    'giữ dấu hiệu trợ giúp, không gạch chân tên Mức/Lô');
});

// U10 (docs/Lịch sử/APP-REVIEW-2026-10-31.md): bố cục cửa sổ nhỏ.
test('bảng Nhập QC: sàn bề rộng không đổi theo cửa sổ, chiều cao bám cửa sổ', () => {
  const entry = readFileSync(join(STYLE_DIR, 'pages', 'entry.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  // Sàn đặt theo từng media query từng làm 1366px cuộn ngang nhiều hơn 1280px.
  const media = [...entry.matchAll(/@media[^{]*\{([^{}]*\{[^{}]*\})*[^{}]*\}/g)].map((m) => m[0]);
  for (const block of media) {
    assert.doesNotMatch(block, /\.qc-sheet\s*\{[^}]*min-width/, `không đổi sàn .qc-sheet theo cửa sổ: ${block}`);
  }
  assert.equal((entry.match(/(^|[}\s])\.qc-sheet\s*\{[^}]*min-width:/g) || []).length, 1, 'chỉ một sàn bề rộng cho .qc-sheet');
  const wrap = entry.match(/\.qc-sheet-wrap\{[^}]*\}/)[0];
  assert.match(wrap, /max-height:[^;]*100vh/, 'vùng cuộn bảng nhập phải bám chiều cao cửa sổ');
  assert.doesNotMatch(wrap, /max-height:\d+px/, 'không cố định chiều cao vùng cuộn bằng px');
});

test('sidebar tự thu gọn ở cửa sổ hẹp: đúng bề rộng và còn tên truy cập', () => {
  const shell = readFileSync(join(ROOT, 'renderer/components/AppShell.tsx'), 'utf8');
  assert.equal(styleOf('.app-shell.nav-collapsed')['grid-template-columns'], 'var(--sidebar-collapsed-width) minmax(0,1fr)');
  assert.equal(styleOf('.nav-collapsed #primary-navigation :is(.nav-group,.nav-label)').display, 'none');
  assert.match(shell, /NAV_ICON_ONLY_QUERY = '\(max-width: 1179px\)'/);
  assert.match(shell, /title=\{iconOnly \? item\.label : undefined\} aria-label=\{iconOnly \? item\.label : undefined\}/,
    'mục điều hướng chỉ còn icon phải có tooltip và tên truy cập');
});

test('Nhập QC không rò kiểu dáng sang Sigma và không giữ dữ liệu ghi chú cũ', () => {
  const entry = readFileSync(join(STYLE_DIR, 'pages', 'entry.css'), 'utf8');
  const page = readEntryPageSources();
  assert.doesNotMatch(entry, /\.sg-chart-box/,
    'CSS Nhập QC không được sở hữu selector của thẻ Sigma');
  assert.doesNotMatch(entry, /\.entrygrid>\.tree/,
    'cây Nhập QC dùng một rule hoàn chỉnh, không để cascade selector riêng đè lại');
  // Chú giải L-J dùng chung (QcChartLegend, U6) nằm ở app.css.
  assert.match(readFileSync(join(STYLE_DIR, 'app.css'), 'utf8'), /\.qc-mark\.ok\{[^}]*background:var\(--success-accent\);\}/,
    'legend trạng thái dùng token thay vì mã màu trong JSX');
  assert.doesNotMatch(page, /style=\{\{\s*background:/,
    'legend Nhập QC không được viết màu trực tiếp trong JSX');
  assert.match(page, /value=\{draft\?\.text \?\? saved\}/, 'khi không có bản nháp phải hiện ghi chú mới nhất');
  assert.match(page, /base: draft\?\.base \?\? saved/, 'lưu mốc đối chiếu từ lần sửa đầu tiên');
  assert.match(page, /onSave\(date, value, draft\.base, draft\.variants\)/, 'gửi cả ghi chú gốc và các bản khác nhau để chặn ghi đè');
});

test('mật độ control dùng token component, không viết lại số chuẩn tại trang', () => {
  // Ba bậc, tên theo cỡ. Bảy tên cũ cùng bằng 36px và hai bậc lẻ 30/34 đã bị
  // gom; không khai lại tên theo nơi dùng.
  const controlTokens = Object.keys(TOKEN).filter((k) => /^--control-h(?:-|$)/.test(k)).sort();
  assert.deepEqual(controlTokens, ['--control-h', '--control-h-compact', '--control-h-sm']);
  assert.deepEqual(
    ['sm', 'compact', ''].map((k) => TOKEN[`--control-h${k ? `-${k}` : ''}`]),
    ['28px', '32px', '36px'],
  );
  const app = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  assert.match(app, /select\{height:var\(--control-h\);min-height:var\(--control-h\);\}/,
    'select chuẩn toàn app dùng token riêng 36px');
  assert.match(app, /input\[type="search"\][^{]*\{height:var\(--control-h\);min-height:var\(--control-h\);\}/,
    'ô tìm nhanh toàn app dùng token riêng 36px');
  assert.match(app, /input\[type="date"\][^{]*\{height:var\(--control-h\);min-height:var\(--control-h\);\}/,
    'ô ngày gốc toàn app dùng 36px');
  // U9: khung `.datebox` kể cả viền cao 36px, ô bên trong lấp đầy khung.
  // Trước đây ô trong cao 36px nên khung thành 38px, lệch các ô nhập cùng hàng.
  assert.match(app, /\.datebox\{[^}]*box-sizing:border-box;height:var\(--control-h\);/,
    'DatePicker dùng chung cao 36px kể cả viền');
  assert.match(app, /\.datebox input\.date-text\{[^}]*height:100%;min-height:0;/, 'ô ngày lấp đầy khung, không cộng thêm viền');
  for (const file of PAGE_CSS.filter((f) => !f.endsWith('app.css'))) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /(?:datebox|date-text)\s*\{[^}]*(?<![-\w])height:var\(--control-h\)/,
      `${relative(STYLE_DIR, file)}: chiều cao ô ngày đặt ở .datebox chung, trang không đặt lại`);
  }
  for (const name of ['audit.css', 'entry.css', 'eqa.css', 'manage.css', 'reagent.css']) {
    const css = readFileSync(join(STYLE_DIR, 'pages', name), 'utf8');
    assert.doesNotMatch(css, /(?:datebox|date-text)[^{]*\{[^}]*height:var\(--control-h-(?:sm|compact)\)/,
      `${name} không được thu DatePicker xuống bậc control nhỏ hơn chuẩn 36px`);
  }
  const common = /(?<![-\w])(?:min-)?height\s*:\s*(?:28|30|32|34|36|40)px/g;
  const raw = PAGE_CSS.flatMap((file) => [...readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .matchAll(common)]
    .map((m) => `${relative(ROOT, file)}: ${m[0]}`));
  assert.deepEqual(raw, [], 'dùng --control-h* cho mật độ control đã chuẩn hoá');
});

test('mọi var() trong CSS đều có định nghĩa và không tham chiếu vòng', () => {
  // Màu Sigma và số cột nhóm lô được đặt trực tiếp từ renderer.
  const RUNTIME = new Set(['--sg-color', '--lot-columns']);
  // Token bản in được khai trong CSS độc lập, không đưa vào cascade giao diện.
  const printTokens = new Set([...(REPORT_TYPOGRAPHY_CSS + REPORT_PALETTE_CSS).matchAll(/(--report-[a-z-]+)\s*:/g)].map((match) => match[1]));
  const missing = new Set();
  // Cả style inline trong TSX: `var(--type-body)` ở Westgard từng trỏ vào
  // token đã xoá mà không test nào thấy, vì luật này chỉ đọc CSS.
  const codeFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? codeFiles(path) : /\.tsx?$/.test(entry.name) ? [path] : [];
  });
  for (const file of [...ALL, join(ROOT, 'license-issuer/styles.css'), ...cssFiles(join(ROOT, 'renderer/print')), ...codeFiles(join(ROOT, 'renderer'))]) {
    for (const name of references(readFileSync(file, 'utf8'))) {
      if (!(name in TOKEN) && !RUNTIME.has(name) && !(!ALL.includes(file) && printTokens.has(name))) missing.add(`${relative(ROOT, file)}: ${name}`);
    }
  }
  assert.deepEqual([...missing], [], 'var() trỏ vào token không tồn tại — trình duyệt bỏ qua cả khai báo');
  for (const name of Object.keys(TOKEN)) {
    assert.ok(flat(name) !== null, `${name} tham chiếu vòng hoặc trỏ vào khoảng không`);
  }
});

// Đối chiếu cả tên token để hai vai trò cùng mã màu không thể thay thế nhau.
const colorRules = parseCss(pageSrc);
function styleOf(selector) {
  const style = {};
  colorRules.walkRules(rule => {
    if (rule.selectors.includes(selector)) rule.walkDecls(d => { style[d.prop] = d.value; });
  });
  return style;
}

test('Nhập QC phân biệt ngày hiện tại, lô song song, điểm bị loại theo lần chạy và ô nhập', () => {
  assert.equal(styleOf('.qc-sheet tbody tr.today').background, 'var(--qc-today-bg)');
  assert.equal(styleOf('.qc-sheet .qc-parallel-cell').background, 'var(--qc-parallel-bg)');
  assert.equal(styleOf('.qc-parallel-label').color, 'var(--qc-parallel-text)');
  for (const selector of ['.qc-table-card.qc-parallel-card', '.lj-mini.lj-mini-parallel']) {
    assert.equal(styleOf(selector)['border-color'], 'var(--qc-parallel-border)');
  }
  assert.equal(styleOf('.qc-value-cell.run-excluded')['border-color'], 'var(--qc-excluded-border)');
  assert.equal(styleOf('.qc-sheet input.qc-inline-input').color, 'var(--text-primary)');
  assert.equal(styleOf('.qc-inline-input:hover:not(:disabled,:focus)')['border-color'], 'var(--control-hover-border)');
  assert.ok(contrastRatio('--qc-parallel-text', '--qc-parallel-bg') >= 4.5);
});

test('Westgard giữ nền trắng cho lô cũ, tách tên lô khỏi màu kết luận', () => {
  assert.equal(styleOf('.panel.wg-prev-lot').background, 'var(--surface)');
  assert.equal(styleOf('.panel.wg-prev-lot .wg-lot-name').color, 'var(--text-archived)');
  assert.equal(styleOf('.wg-lot-name.is-current').color, 'var(--text-accent)');
  assert.equal(styleOf('.wg-level-meta')['flex-wrap'], 'wrap');
  assert.equal(styleOf('.wg-level-meta>span+span')['border-left'], '1px solid var(--surface-divider)');
  assert.ok(contrastRatio('--text-archived', '--surface-section-header') >= 4.5);
});

test('Z theo máy dùng màu mức QC và đường tham chiếu thống nhất', () => {
  for (let level = 1; level <= 6; level++) {
    assert.equal(styleOf('.mz-body [data-level="' + level + '"]').background, 'var(--chart-level-' + level + ')');
  }
  assert.equal(styleOf('.mz-guide')['border-top'], '1px solid var(--chart-zero-line)');
  assert.equal(styleOf('.mz-guide[data-sd="2"]')['border-top'], '1px dashed var(--chart-warning-line)');
  assert.equal(styleOf('.mz-test[data-inspected=true]').background, 'var(--chart-column-hover-bg)');
  for (const token of ['--chart-zero-line', '--chart-warning-line', '--chart-limit-line']) {
    assert.ok(contrastRatio(token, '--chart-column-hover-bg') >= 3, token);
  }
  assert.equal(styleOf('.mz-guide[data-sd="3"]')['border-color'], 'var(--chart-limit-line)');
  assert.equal(styleOf('.mz-body').padding, 'var(--panel-content-gap) var(--panel-padding)');
});

test('Tổng quan dùng đúng vai trò cho thẻ thiết bị, tiến độ, bộ lọc và biểu đồ tỷ lệ đạt', () => {
  const list = styleOf('.dash-devices-grid');
  assert.equal(list.background, 'var(--surface)');
  assert.equal(list.padding, 'var(--space-3)');
  assert.equal(list.gap, 'var(--space-2)');
  const device = styleOf('.dash-device');
  assert.equal(device.background, 'var(--surface)');
  assert.equal(device.border, '1px solid var(--surface-divider)');
  assert.equal(flat('--status-stripe-width'), '3px');
  assert.equal(device['border-left-width'], 'var(--status-stripe-width)');
  assert.equal(styleOf('.stock-summary>button>.stat-card')['border-left'], 'var(--status-stripe-width) solid currentColor');
  for (const [tone, role] of Object.entries({ ok: 'success', warn: 'warning', rej: 'danger', none: 'neutral' })) {
    assert.equal(styleOf(`.dash-device[data-tone="${tone}"]`)['border-left-color'], `var(--${role}-accent)`);
  }
  assert.equal(device['border-radius'], 'var(--radius-md)');
  const search = styleOf('.dash-device-search');
  assert.equal(search.background, 'var(--surface)');
  assert.equal(search.gap, 'var(--toolbar-gap)');
  assert.equal(styleOf('.dash-device-search span').color, 'var(--text-tertiary)');
  const tests = styleOf('.dash-device-tests');
  assert.equal(tests['overflow-y'], 'auto');
  assert.equal(tests.flex, '1');
  assert.equal(styleOf('.dash-device-test')['min-height'], 'var(--list-item-h)');
  assert.equal(styleOf('.dash-device-test')['font-size'], 'var(--text-base)');
  for (const selector of ['.dash-device-button', '.dash-list .shift-item']) {
    assert.equal(styleOf(selector).background, 'var(--table-row-bg)');
  }
  for (const selector of ['.dash-device-button:hover', 'a.dash-device-test:hover']) {
    assert.equal(styleOf(selector).background, 'var(--table-row-hover-bg)');
  }
  assert.equal(styleOf('.dash-device[data-selected=true] .dash-device-button').background, 'var(--table-row-selected-bg)');
  assert.equal(styleOf('.dash-device-filters button.on').background, 'var(--filter-selected-bg)');
  assert.equal(styleOf('.dash-rate strong').color, 'var(--text-primary)');
  assert.equal(styleOf('.dash-progress').background, 'var(--surface-divider)');
  for (const [status, role] of Object.entries({ ok: 'success', warn: 'warning', rej: 'danger', unevaluated: 'neutral' })) {
    assert.equal(styleOf('.dash-progress>[data-status="' + status + '"]').background, 'var(--' + role + '-accent)');
    if (status !== 'unevaluated') assert.equal(styleOf('.dash-counts [data-status="' + status + '"]').color, 'var(--' + role + '-text)');
  }
  assert.equal(styleOf('.dash-device-note[data-tone="rej"]').color, 'var(--danger-text)');
  assert.equal(styleOf('.dash-device-note[data-tone="warn"]').color, 'var(--warning-text)');
  assert.equal(styleOf('.dash-work-counts [data-tone="rej"]').color, 'var(--danger-text)');
  assert.equal(styleOf('.dash-work-counts [data-tone="warn"]').color, 'var(--warning-text)');
  assert.equal(styleOf('.dash-work-counts').color, 'var(--text-tertiary)');
  assert.equal(styleOf('.dash-updated')['font-size'], 'var(--text-xs)');
  assert.equal(styleOf('.dash-device-more').width, 'var(--control-h-sm)');
  assert.equal(styleOf('.dash-device-more').border, '0');
  assert.equal(styleOf('.dash-device-more').background, 'transparent');
  assert.equal(styleOf('.dash-monitor>.mz-panel[data-expanded=true]')['z-index'], 'var(--z-modal)');
  assert.equal(styleOf('.dash-device-test [data-tone="rej"]').color, 'var(--danger-text)');
  assert.equal(styleOf('.dash-device-test [data-tone="warn"]').color, 'var(--warning-text)');
  assert.equal(styleOf('div.dash-device-test').color, 'var(--text-secondary)');
  assert.equal(styleOf('.dash-plot>svg').color, 'var(--chart-pass-rate)');
  assert.equal(styleOf('.dash-trend .dash-trend-body').padding, 'var(--panel-content-gap) var(--panel-padding)');
});

test('ô chọn dài giữ phần chữ và mũi tên trong viền, danh sách cho phép xuống dòng', () => {
  const select = styleOf('select'), icon = styleOf('select::picker-icon');
  const cover = styleOf('select::before'), spacer = styleOf('select::after');
  assert.equal(TOKEN['--select-indicator-space'], 'calc(var(--icon) + var(--space-1-5))');
  assert.equal(select.contain, 'paint');
  assert.equal(select.position, 'relative');
  assert.equal(cover.width, 'var(--select-indicator-space)');
  assert.equal(cover.background, 'inherit');
  assert.equal(spacer.flex, '0 0 var(--select-indicator-space)');
  assert.equal(icon.position, 'absolute');
  assert.equal(icon.width, 'var(--icon)');
  for (const part of [icon, cover]) assert.equal(part['padding-right'], 'inherit');
  assert.equal(styleOf('option')['white-space'], 'normal');
  assert.equal(styleOf('option')['overflow-wrap'], 'anywhere');
});

test('Nhập QC và Westgard dùng lề theo vai trò, chỉ một lớp tạo khoảng cách', () => {
  const pad = 'var(--panel-content-gap) var(--panel-padding)';
  assert.equal(styleOf('.qc-sheet-wrap').margin, pad);
  assert.equal(styleOf('.qc-table-empty').margin, pad);
  const body = styleOf('.entry-secondary-body');
  assert.equal(body.padding, pad);
  assert.equal(body.gap, 'var(--panel-content-gap)');
  assert.equal(styleOf('.qc-table-grid').gap, 'var(--panel-content-gap)');
  assert.equal(styleOf('.range-workflow-actions').gap, 'var(--toolbar-gap)');
  for (const selector of ['.qc-cumulative-note', '.qc-table-grid', '.qc-voided-box', '.range-band-note', '.range-workflow-actions']) {
    for (const [key, value] of Object.entries(styleOf(selector))) {
      if (key.startsWith('margin')) assert.equal(value, '0', selector + ' / ' + key);
    }
  }
  assert.equal(styleOf('.tree-tools').margin.split(' ')[0], 'var(--panel-header-py)');
  assert.equal(styleOf('.wg-table-filter>.dayseg')['margin-inline-start'], 'auto');
  assert.equal(styleOf('.wg-points-title').gap, 'var(--toolbar-gap)');
  assert.equal(styleOf('.wg-table-filter + .chart-scroll').padding, pad);
});

test('tiêu đề đứng riêng không cộng lề dưới trước bảng', () => {
  for (const selector of standaloneTableHeadings) {
    const style = styleOf(selector);
    assert.equal(style.margin, '0', selector);
    for (const prop of ['margin-bottom', 'margin-block', 'margin-block-end']) {
      assert.equal(style[prop] ?? '0', '0', selector + ' / ' + prop);
    }
  }
  assert.equal(styleOf('.eqa-import-block:has(>.eqa-import-heading+.eqa-map-table-wrap)')['row-gap'], '0');
  assert.equal(styleOf('.eqa-import-block').gap, 'var(--space-3)', 'giữ khoảng cách khi có cảnh báo xen giữa');
});

test('tiêu đề khung không cộng lề vào khoảng cách của nội dung', () => {
  for (const selector of ['.panel>.panel-head:first-child', '.panel>h2.panel-title:first-child']) {
    assert.equal(styleOf(selector).margin, '0', selector);
  }
  // Bắt cả trường hợp hai token đang có cùng số px nhưng khác vai trò.
  const top = (style, prop) => style[prop + '-top'] ?? style[prop]?.split(/\s+/)[0] ?? '0';
  for (const [selector, token, child] of panelSpacing) {
    const style = styleOf(selector);
    const margin = top(style, 'margin'), padding = top(style, 'padding');
    assert.equal(child ? padding : margin, 'var(' + token + ')', selector);
    assert.equal(child ? margin : padding, '0', selector + ' chỉ lấy khoảng cách từ một nguồn');
  }
  assert.equal(styleOf('.rc-info-grid').padding.split(/\s+/)[1], 'var(--panel-padding)');
  assert.equal(styleOf('.rc-info-grid').gap, 'var(--field-gap)');
  const issuer = readFileSync(join(ROOT, 'license-issuer', 'styles.css'), 'utf8');
  assert.match(issuer, /\.issuer-fields\{[^}]*padding:var\(--panel-content-gap\) var\(--panel-header-px\)/);
});

test('dải QC: thanh tóm tắt trung tính, giữ màu cảnh báo khi chưa đủ dữ liệu', () => {
  for (const selector of ['.range-checks', '.range-checks p']) {
    assert.equal(styleOf(selector).background, 'var(--surface)', selector);
  }
  assert.equal(styleOf('.range-toggle').border, '1px solid var(--surface-divider)');
  assert.equal(styleOf('.range-toggle').background, 'var(--surface-section-header)');
  assert.equal(styleOf('.range-toggle').color, 'var(--text-primary)');
  assert.equal(styleOf('.range-toggle strong svg').color, 'var(--warning-text)');
  assert.equal(styleOf('.range-criteria .range-criteria-head').background, 'var(--table-head-bg)');
  assert.equal(styleOf('.range-scale').height, 'var(--space-1-5)');
});

test('vòng lấy nét trên nút thu gọn theo nền thực của nút', () => {
  assert.equal(styleOf('.app-shell>aside :focus-visible')['outline-color'], 'var(--focus-ring-on-dark)');
  assert.equal(styleOf('.app-shell.nav-collapsed .nav-toggle:focus-visible')['outline-color'], 'var(--focus-ring)');
  for (const bg of ['--surface', '--accent-surface']) assert.ok(contrastRatio('--focus-ring', bg) >= 3);
});

test('ô ngày bị khoá dùng màu vô hiệu hoá cho cả khung và nút lịch', () => {
  const box = '.datebox:has(>input.date-text:disabled)';
  assert.equal(styleOf(box)['border-color'], 'var(--control-disabled-border)');
  assert.equal(styleOf(box).background, 'var(--surface-page)');
  const icon = styleOf(box + '>.datepick');
  assert.equal(icon.color, 'var(--text-disabled)');
  assert.equal(icon.background, 'var(--surface-page)');
  assert.equal(icon['border-left-color'], 'var(--control-disabled-border)');
  assert.equal(icon.cursor, 'not-allowed');
  assert.equal(styleOf('.datebox:has(>input.date-text:enabled)>.datepick:hover').color, 'var(--accent)');
  assert.equal(styleOf('.datepick:hover').color, undefined);
});

test('ngày đang chọn trên lịch ngoại kiểm tách vòng lấy nét khỏi viền chọn', () => {
  assert.equal(styleOf('.eqa-cal-day.is-selected:focus-visible')['outline-offset'], 'var(--focus-ring-offset-selected)');
});

test('Bias đạt được nhấn bằng màu chữ, Bias vượt giới hạn giữ màu nguy cơ', () => {
  const results = readFileSync(join(ROOT, 'renderer/components/ReagentResults.tsx'), 'utf8');
  assert.match(results, /tone=\{result\.passBias \? 'emphasis' : 'danger'\}/);
  assert.equal(styleOf('.stat-value.emphasis').color, 'var(--accent-text)');
  assert.equal(styleOf('.stat-value.danger').color, 'var(--danger-text)');
  const print = readFileSync(join(ROOT, 'renderer/print/reagent.css'), 'utf8');
  assert.match(print, /\.stat-value\.emphasis\{color:var\(--report-emphasis-text\)\}/);
});

test('hiệu số lô cũ trừ lô mới không gắn cảnh báo theo dấu, ô trống dùng chữ phụ', () => {
  assert.equal(styleOf('.rc-pair-panel .rc-calc.dif').color, 'var(--accent-text)');
  assert.equal(styleOf('.rc-pair-panel .rc-calc.is-empty').color, 'var(--text-tertiary)');
  assert.doesNotMatch(pageSrc, /\.rc-calc\.neg\b/);
  for (const bg of ['--table-row-bg', '--table-row-hover-bg']) {
    for (const ink of ['--accent-text', '--text-tertiary']) assert.ok(contrastRatio(ink, bg) >= 4.5);
  }
});

test('Mean/SD và Westgard nhấn tên lô hiện hành bằng cùng token chữ', () => {
  for (const name of ['.target-level-toolbar .target-level-lot', '.wg-lot-name.is-current']) {
    assert.equal(styleOf(name).color, 'var(--text-accent)');
  }
});

test('thẻ lô đã hết chỉ đổi màu chữ khi ô chọn bị khoá', () => {
  assert.equal(styleOf('.lot-opt-depleted').opacity, undefined);
  assert.equal(styleOf('.lot-opt-depleted:has(input:disabled) :is(b,small)').color, 'var(--text-disabled)');
});

test('nút gán và huỷ gán máy dùng màu chữ nhấn cả khi rê chuột', () => {
  const normal = styleOf('.assay-add-machine');
  const hover = { ...normal, ...styleOf('.assay-add-machine:hover') };
  assert.equal(normal.color, 'var(--accent-text)');
  assert.equal(hover.color, normal.color);
  assert.equal(hover.background, 'var(--accent-surface)');
});

test('nhóm lô xếp một cột, mỗi nhóm có viền riêng và khoảng cách theo thang chung', () => {
  const list = styleOf('.lot-group-list');
  const card = styleOf('.lot-group-card');
  assert.equal(list.display, 'grid');
  assert.equal(list['grid-template-columns'], 'minmax(0,1fr)');
  assert.equal(list.gap, 'var(--space-2)');
  assert.equal(card.border, '1px solid var(--surface-border)');
  assert.equal(card['border-radius'], 'var(--radius-md)');
  assert.equal(card.background, 'var(--surface)');
  assert.equal(styleOf('.lot-group-card>.tag')['justify-self'], 'end', 'Các nhãn trạng thái nhóm lô thẳng mép phải');
});

test('số lô trong nhóm dùng chữ phụ, thao tác xoá trong menu dùng màu nguy hiểm', () => {
  const codes = styleOf('.lot-group-lots');
  assert.equal(codes.color, 'var(--text-secondary)');
  assert.equal(codes['font-size'], 'var(--text-xs)');
  assert.equal(codes['flex-wrap'], 'wrap');
  assert.equal(styleOf('.dropdown-actions>button.is-danger:enabled').color, 'var(--danger-text)');
  assert.equal(styleOf('.dropdown-actions>button.is-danger:is(:hover,:focus-visible):enabled').background, 'var(--danger-surface)');
});

test('hộp thông báo có tiêu đề và kích thước riêng, giữ nguyên màu theo trạng thái', () => {
  assert.equal(flat('--dialog-width'), '466px');
  assert.equal(flat('--dialog-symbol'), '44px');
  assert.equal(flat('--radius-dialog'), '15px');
  assert.equal(flat('--title-dialog'), '18px');
  assert.equal(flat('--title-dialog-weight'), '700');
  assert.equal(styleOf('.confirm-modal-title')['font-size'], 'var(--title-dialog)');
  assert.equal(styleOf('.confirm-modal-text')['font-weight'], 'var(--weight-medium)');
  assert.equal(styleOf('.confirm-modal-actions')['flex-wrap'], 'wrap');
  assert.equal(styleOf('.confirm-modal-icon').color, 'var(--info-text)');
  assert.equal(styleOf('.dialog-qc>div:last-child dd').color, 'var(--warning-text)');
});

test('nút đóng hộp thoại xác nhận không ghi đè màu rê chuột dùng chung', () => {
  const hover = styleOf('.modal-close:hover');
  const confirm = styleOf('.confirm-modal-h .modal-close');
  for (const [prop, role] of [['background', 'surface'], ['border-color', 'border'], ['color', 'text']]) {
    assert.equal(hover[prop], `var(--danger-${role})`);
    assert.equal(confirm[prop], undefined, prop);
  }
});

test('ô z đã chọn dành khoảng trống riêng cho vòng lấy nét bàn phím', () => {
  const offset = styleOf('.eqa-cell-button[aria-pressed=true]:focus-visible')['outline-offset'];
  assert.equal(offset, 'var(--focus-ring-offset-selected)');
  assert.equal(offset, styleOf('.eqa-round .eqa-overview-summary button[aria-pressed=true]:focus-visible')['outline-offset']);
  assert.equal(styleOf('.eqa-overview-summary button:focus-visible')['outline-offset'], 'var(--focus-ring-offset-inset)');
});

test('điểm loại bỏ trên biểu đồ nhỏ ngoại kiểm dùng màu điểm của biểu đồ chi tiết', () => {
  const fill = styleOf('.eqa-spark-point.is-rej').fill;
  assert.equal(fill, 'var(--chart-point-reject)');
  assert.equal(fill, styleOf('.qc-mark.rej').background);
});

test('Khắc phục sự cố dùng màu theo vai trò cho tác vụ, số việc cần chú ý và bảng', () => {
  assert.equal(styleOf('.nce-tabs button').background, 'var(--surface)');
  assert.equal(styleOf('.nce-tabs button:enabled:hover').color, 'var(--text-accent)');
  assert.equal(styleOf('.nce-tabs button.on').color, 'var(--text-accent)');
  const urgent = styleOf('.nce-overview button:not(.on)>.nce-urgent');
  assert.equal(urgent.color, 'var(--danger-text)');
  assert.equal(urgent.background, 'var(--danger-surface)');
  assert.equal(styleOf('.nce-tabs svg').width, 'var(--icon)');
});

test('Hai danh sách NCE dùng chung chiều cao, lề và đường phân cách của thanh công cụ', () => {
  const bar = styleOf('.nce-workbar');
  assert.equal(bar['min-height'], 'var(--toolbar-h)');
  assert.equal(bar.padding, '0 var(--panel-header-px)');
  assert.equal(bar.gap, 'var(--toolbar-gap)');
  assert.equal(bar['border-bottom'], '1px solid var(--surface-divider)');
  assert.equal(styleOf('.nce-record-table>.nce-table').border, '0');
});

test('Bảy bước NCE dùng token điều hướng, biểu mẫu dài và bảng hành động', () => {
  assert.equal(styleOf('.nce-step.is-done .step-number').background, 'var(--success-accent)');
  assert.equal(styleOf('.nce-stage-link.on').background, 'var(--accent-surface)');
  assert.equal(styleOf('.nce-gate-label')['font-size'], 'var(--text-base)');
  assert.equal(styleOf('.nce-gate-label small').color, 'var(--text-secondary)');
  assert.equal(styleOf('.nce-identity-status').gap, 'var(--field-gap)');
  assert.equal(styleOf('.nce-detected-value').gap, 'var(--toolbar-gap)');
  assert.equal(styleOf('.nce-editor-actions').background, 'var(--surface)');
  assert.equal(styleOf('.nce-editor-actions')['border-top'], '1px solid var(--surface-divider)');
  assert.equal(styleOf('.nce-editor-actions')['padding-top'], 'var(--space-3)');
  assert.equal(styleOf('.nce-capa-actions-table thead th').background, 'var(--table-head-bg)');
});

test('Lập hồ sơ NCE dùng token trường, nền tóm tắt trung tính và cảnh báo theo vai trò', () => {
  assert.equal(styleOf('.nce-create').gap, 'var(--field-gap)');
  assert.equal(styleOf('.nce-create-columns').gap, 'var(--field-gap)');
  assert.equal(styleOf('.nce-create-origin').background, 'var(--surface-subtle)');
  assert.equal(styleOf('.nce-create-origin').border, '1px solid var(--surface-divider)');
  assert.equal(styleOf('.nce-create-management')['border-top'], '1px solid var(--surface-divider)');
  assert.equal(styleOf('.nce-create-line strong')['font-size'], 'var(--text-base)');
  assert.equal(styleOf('.nce-create-warning').color, 'var(--warning-text)');
});

test('Khoảng cách nhóm thao tác và nội dung từng bước NCE dùng token theo vai trò', () => {
  for (const selector of ['.nce-section-actions', '.nce-row-actions', '.nce-form-actions', '.nce-create-line', '.nce-risk-heading']) {
    assert.equal(styleOf(selector).gap, 'var(--toolbar-gap)', selector);
  }
  assert.equal(styleOf('.nce-section-body').gap, 'var(--panel-content-gap)');
});

test('Tìm kiếm và bộ lọc hồ sơ NCE dùng khoảng cách thanh công cụ', () => {
  const bar = styleOf('.nce-list-tools');
  assert.equal(bar['padding-block'], 'var(--panel-header-py)');
  assert.equal(bar.gap, 'var(--toolbar-gap)');
  assert.equal(bar['justify-content'], 'flex-end');
  assert.equal(styleOf('.nce-list-tools input[type="search"]')['max-width'], 'var(--nce-search-max)');
});

test('Hồ sơ NCE: tiêu đề gọn, phân biệt lời nhắc và trạng thái đã xác nhận bằng token theo vai trò', () => {
  assert.equal(styleOf('.nce-dossier-details').padding, 'var(--panel-content-gap) var(--panel-padding)');
  assert.equal(styleOf('.nce-dossier-meta').gap, 'var(--field-gap)');
  assert.equal(styleOf('.nce-stage-footer').gap, 'var(--toolbar-gap)');
  assert.equal(styleOf('.nce-stage-status.is-info').color, 'var(--info-text)');
  assert.equal(styleOf('.nce-jump-target').outline, 'var(--focus-ring-width) solid var(--warning-accent)');
  assert.equal(styleOf('.nce-stage-status.is-warning').color, 'var(--warning-text)');
  assert.equal(styleOf('.nce-stage-status.is-confirmed').color, 'var(--success-text)');
  assert.equal(styleOf('.nce-identity-heading').background, 'var(--warning-surface)');
  assert.equal(styleOf('.nce-release-permission')['font-size'], 'var(--text-base)');
});

test('Westgard và số liệu điền sẵn dùng kiểu hướng dẫn thu gọn của Sigma, không có khung trạng thái', () => {
  const guide = styleOf(':is(.sg-tea-guide,.nce-technical-prefill)>summary');
  assert.equal(styleOf('.wg-guide-trigger').color, guide.color);
  assert.equal(guide.color, 'var(--text-accent)');
  assert.equal(guide['font-size'], 'var(--text-sm)');
  assert.equal(guide['min-height'], 'var(--control-h-sm)');
  const prefill = styleOf('.nce-technical-prefill');
  for (const prop of ['border', 'border-left', 'background']) assert.equal(prefill[prop], undefined);
  assert.equal(styleOf('.nce-prefill-count').color, 'var(--warning-text)');
});

test('Ảnh hưởng bệnh nhân dùng hướng dẫn không khung và các thẻ kết luận chọn trực tiếp', () => {
  for (const selector of ['.nce-impact-window', '.nce-impact-caution']) {
    const style = styleOf(selector);
    assert.equal(style.display, 'flex');
    for (const prop of ['border', 'border-left', 'background']) assert.equal(style[prop], undefined);
  }
  assert.equal(styleOf('.nce-impact-choices')['grid-template-columns'], 'repeat(3,minmax(0,1fr))');
  assert.equal(styleOf('.nce-impact-choices input')['accent-color'], 'var(--accent)');
});

test('Viền trạng thái của từng bước hồ sơ dùng chung độ rộng, kể cả khi chưa chọn trạng thái', () => {
  for (const name of ['identity-heading', 'checklist-row', 'technical-record-head',
    'release-intro', 'release-record-main', 'capa-guidance',
    'effectiveness-item']) {
    const color = name === 'checklist-row' ? 'transparent' : name === 'identity-heading' ? 'var(--warning-accent)' : 'var(--info-accent)';
    assert.equal(styleOf('.nce-' + name)['border-left'], 'var(--status-stripe-width) solid ' + color, name);
  }
});

test('tóm tắt phân tầng dùng cùng cột và đường ngăn với phần căn cứ', () => {
  assert.equal(styleOf('.nce-capa-overview')['grid-template-columns'], styleOf('.nce-tier-notes')['grid-template-columns']);
  assert.equal(styleOf('.nce-tier-notes')['border-top'], '1px solid var(--surface-divider)');
  assert.equal(styleOf('.nce-capa-overview strong').color, 'var(--text-accent)');
});

test('lịch sử hồ sơ phân nhóm ngày bằng đường kẻ mảnh, không tô nền tiêu đề', () => {
  const day = styleOf('.nce-event-day h4');
  assert.equal(day.background, undefined);
  assert.equal(day['background-color'], undefined);
  assert.equal(day.color, 'var(--text-secondary)');
  assert.equal(styleOf('.nce-event-day h4::after')['border-top'], '1px solid var(--surface-divider)');
  assert.equal(styleOf('.nce-event-day:first-child li:first-child::after').background, 'var(--accent)');
});

test('khắc phục ngoại kiểm dùng viền của khung và căn chân phân trang theo tiêu đề', () => {
  const scroll = styleOf('.eqa-corrective-list>.eqa-results-scroll');
  assert.equal(scroll.border, '0');
  assert.equal(scroll['border-radius'], '0');
  assert.equal(styleOf('.eqa-corrective-list>.table-pagination.is-footer')['padding-inline-start'], 'var(--panel-header-px)');
  assert.equal(styleOf('.nce-summary-card:hover').background, 'var(--filter-hover-bg)');
});

test('sáu mức QC có sáu màu riêng khớp với token theo số mức', () => {
  const levels = [1, 2, 3, 4, 5, 6];
  assert.equal(new Set(levels.map(chartLevelColor)).size, levels.length);
  for (const level of levels) assert.equal(chartLevelColor(level), flat('--chart-level-' + level));
});

test('mọi cặp màu chữ/nền đạt WCAG AA', () => {
  const fails = [];
  const need = (fg, bg, min) => {
    const v = contrastRatio(fg, bg);
    assert.ok(Number.isFinite(v), 'Không đọc được cặp màu ' + fg + ' trên ' + bg);
    if (v < min) fails.push(`${fg} trên ${bg} = ${v.toFixed(2)} (cần ${min})`);
  };
  // Chữ trên mọi bề mặt sáng mà nó thực sự nằm lên.
  const lightSurfaces = ['--surface', '--surface-page', '--surface-page-header', '--surface-subtle', '--surface-section-header', '--surface-sunken'];
  for (const bg of lightSurfaces) {
    for (const fg of ['--text-primary', '--text-secondary', '--text-tertiary', '--text-placeholder', '--accent-text']) need(fg, bg, 4.5);
    need('--text-disabled', bg, 3);
  }
  for (const bg of ['--table-row-bg', '--table-row-hover-bg', '--table-row-selected-bg', '--row-action-hover-bg',
    '--filter-hover-bg', '--filter-selected-bg']) {
    for (const fg of ['--text-tertiary', '--accent-text', '--success-text']) need(fg, bg, 4.5);
    need('--focus-ring', bg, 3);
  }
  need('--warning-text', '--due-soon-bg', 4.5);
  need('--accent-text', '--accent-surface', 4.5);
  need('--text-primary', '--accent-surface-tint', 4.5);
  need('--text-tertiary', '--accent-surface-tint', 4.5);
  need('--filter-text', '--filter-hover-bg', 4.5);
  need('--filter-active-text', '--filter-selected-bg', 4.5);

  // Trang LAN độc lập không nạp CSS của renderer. Đo cả hai chế độ từ HTML thực.
  const lan = parseCss(PLAIN_HTTP_PAGE.match(/<style>([^]*?)<\/style>/)[1]);
  const palettes = [];
  lan.walkRules(':root', rule => {
    palettes.push(Object.fromEntries(rule.nodes.filter(d => d.prop?.startsWith('--')).map(d => [d.prop, d.value])));
  });
  assert.equal(palettes.length, 2);
  assert.equal(palettes[0]['--accent'], flat('--accent'));
  assert.equal(palettes[1]['--accent'], flat('--teal-300'));
  for (const palette of palettes) {
    for (const key of ['--on-accent', '--accent', '--card']) assert.match(palette[key], /^#[0-9a-f]{6}$/i);
    need(palette['--on-accent'], palette['--accent'], 4.5);
    need(palette['--accent'], palette['--card'], 4.5);
  }
  assert.match(PLAIN_HTTP_PAGE, /a\.button\s*\{[^}]*background: var\(--accent\); color: var\(--on-accent\)/);

  // Chữ trắng phải đủ tương phản trên từng nền nút hành động.
  for (const bg of ['--accent', '--accent-hover', '--button-danger-bg', '--button-danger-hover-bg', '--button-danger-active-bg']) {
    need('--on-accent', bg, 4.5);
  }
  // Chip trạng thái: chữ trên nền chip VÀ trên panel trắng (chip có thể không nền).
  for (const k of ['success', 'info', 'warning', 'danger', 'neutral']) {
    need(`--${k}-text`, `--${k}-surface`, 4.5);
    need(`--${k}-text`, '--surface', 4.5);
    need(`--${k}-accent`, '--surface', 3); // thanh accent là thông tin phi văn bản
  }
  // Dấu hiệu lấy nét và báo lỗi phải rõ cả trên nền có màu trạng thái.
  for (const bg of [...lightSurfaces, '--accent-surface', '--warning-surface', '--danger-surface']) {
    need('--input-border', bg, 3);
    need('--input-border-contrast', bg, 3);
    need('--control-hover-border', bg, 3);
    need('--border-strong', bg, 3);
    need('--focus-ring', bg, 3);
    need('--danger-accent', bg, 3);
  }
  // Sidebar là bề mặt tối, hệ màu riêng.
  for (const fg of ['--sidebar-text', '--sidebar-text-muted', '--sidebar-icon']) need(fg, '--sidebar-bg', 4.5);
  need('--sidebar-active-accent', '--sidebar-bg', 3);
  // Đo trên màu sau khi phủ trắng lên nền dự phòng và vùng sáng của ảnh Naviva.
  for (const [state, percent] of [['hover', 6], ['active', 12]]) {
    const token = `--sidebar-${state}-bg`;
    const selector = state === 'active' ? 'a.active' : 'a:not(.active):hover';
    assert.equal(styleOf('#primary-navigation ' + selector).background, `var(${token})`);
    assert.equal(flat(token), `color-mix(in srgb,var(--white) ${percent}%,transparent)`);
    for (const base of [flat('--sidebar-bg'), '#1d3760']) {
      const bg = base.replace(/[0-9a-f]{2}/gi, hex => {
        const channel = parseInt(hex, 16);
        return Math.round(channel + (255 - channel) * percent / 100).toString(16).padStart(2, '0');
      });
      need('--sidebar-active-ink', bg, 4.5);
      need(state === 'active' ? '--sidebar-active-accent' : '--sidebar-icon', bg, 3);
      need('--focus-ring-on-dark', bg, 3);
    }
  }
  for (const bg of ['--sidebar-bg', '--surface-inverse-soft']) need('--focus-ring-on-dark', bg, 3);

  const sigmaSource = readFileSync(join(ROOT, 'renderer/lib/sigma-scale.ts'), 'utf8');
  const sigmaColors = [...sigmaSource.matchAll(/\bcolor: '(#[0-9a-f]{6})'/g)].map((m) => m[1]);
  assert.ok(sigmaColors.length > 0, 'đọc được bảng màu các thẻ Sigma');
  for (const color of sigmaColors) need('--on-accent', color, 4.5);

  const chartColors = readFileSync(join(ROOT, 'renderer/lib/chart-colors.ts'), 'utf8');
  const warningPoint = /CHART_WARNING = '(#[0-9a-f]{6})'/.exec(chartColors)?.[1];
  const chartText = /CHART_MUTED_TEXT = '(#[0-9a-f]{6})'/.exec(chartColors)?.[1];
  assert.equal(warningPoint, flat('--warning-accent'), 'điểm cảnh báo cùng màu với chú giải');
  assert.equal(chartText, flat('--text-tertiary'), 'thông báo trong biểu đồ dùng màu chữ phụ chung');
  // Dải nền Levey–Jennings: ±1SD trắng, ±2SD, 2–3SD, ngoài 3SD.
  const bands = ['CHART_SURFACE', 'CHART_OK_BAND', 'CHART_WARN_BAND', 'CHART_REJECT_BAND']
    .map((name) => new RegExp(`${name} = '(#[0-9a-f]{6})'`).exec(chartColors)?.[1]).filter(Boolean);
  assert.equal(bands.length, 4, 'đo tương phản trên mọi nền của biểu đồ Levey–Jennings');
  const pointColors = ['CHART_TEAL', 'CHART_DANGER'].map((name) => new RegExp(`${name} = '(#[0-9a-f]{6})'`).exec(chartColors)?.[1]);
  for (const bg of bands) for (const point of [warningPoint, ...pointColors]) need(point, bg, 3);
  for (const bg of [...bands, ...Object.values(SIGMA_CHART_COLORS.bands)]) {
    for (const level of [1, 2, 3, 4, 5, 6]) need(chartLevelColor(level), bg, 3);
  }
  need(CHART_BIAS_TEXT, '--surface', 4.5);
  need(CHART_LIMIT_LINE, '--surface', 3);
  need(chartText, '--surface', 4.5);
  need(chartText, bands[0], 4.5);

  assert.deepEqual(fails, [],
    'các cặp màu chức năng phải đạt ngưỡng tương phản tương ứng');
});

test('ô nhập dùng viền xám xanh 1px và có màu riêng khi tăng tương phản', () => {
  const appCss = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  assert.equal(TOKEN['--input-border'], 'var(--gray-400)');
  assert.match(tokensSrc, /@media\s*\(prefers-contrast:\s*more\)\s*\{\s*:root\s*\{[^}]*--input-border:\s*var\(--input-border-contrast\);/);
  assert.equal(TOKEN['--control-border'], 'var(--surface-border)', 'viền nút giữ màu viền khung');
  for (const selector of [/\),select/, /textarea/, /\.datebox/]) {
    assert.match(appCss, new RegExp(selector.source + '\\{[^}]*border:1px solid var\\(--input-border\\);'));
  }
});

test('chữ gợi ý và nhãn Sigma giữ màu đủ đậm khi hiển thị', () => {
  const appCss = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  assert.match(appCss, /input::placeholder,textarea::placeholder\{color:var\(--text-placeholder\);opacity:1;\}/);
  const sigmaCss = readFileSync(join(STYLE_DIR, 'pages/sigma.css'), 'utf8');
  assert.match(sigmaCss, /\.sgbig\{color:var\(--on-accent\);/);
  assert.doesNotMatch(sigmaCss, /\.sgbig(?: \.(?:lab|sub))?\{[^}]*opacity\s*:/);
});

function invalidFontWeights(source, file) {
  const invalid = [];
  parseCss(source, { from: file }).walkDecls(/^font(?:-weight)?$/i, decl => {
    if (file === TOKENS_FILE && decl.parent.name === 'font-face' && decl.prop === 'font-weight') return;
    if (decl.important || !validWeight(decl.prop.toLowerCase(), decl.value)) invalid.push(decl);
  });
  return invalid;
}

test('độ đậm chỉ dùng token có file font thật, kể cả khai báo lồng và viết tắt', () => {
  const faces = new Set([...tokensSrc.matchAll(/@font-face\{[^}]*font-weight:(\d+)/g)].map((m) => m[1]));
  assert.deepEqual([...faces].sort(), ['400', '500', '600', '700'],
    'danh sách @font-face đã đổi — cập nhật kỳ vọng của test này');
  for (const name of weights) {
    if (!name.startsWith('--weight-')) {
      const scale = {
        '--title-page-weight': '--weight-bold',
        '--title-expanded-weight': '--weight-bold',
        '--title-dialog-weight': '--weight-bold',
        '--table-body-weight': '--weight-normal',
        '--table-emphasis-weight': '--weight-bold',
        '--table-note-weight': '--weight-medium',
      }[name] ?? '--weight-semibold';
      assert.equal(TOKEN[name], `var(${scale})`, name);
    }
    assert.ok(faces.has(flat(name)), name);
  }
  const bad = ALL.flatMap(file => invalidFontWeights(readFileSync(file, 'utf8'), file)
    .map(decl => `${relative(ROOT, file)}:${decl.source.start.line}: ${decl}`));
  assert.deepEqual(bad, []);
  const chart = readFileSync(join(ROOT, 'renderer/components/QcChart.tsx'), 'utf8');
  assert.doesNotMatch(chart, /ctx\.font\s*=\s*(?!\s*fonts\.(?:title|label|message);)/, 'canvas dùng chartFonts()');
});

test('không lách thang độ đậm qua từ khoá, font viết tắt, token khác vai trò hoặc fallback', () => {
  const invalid = invalidFontWeights(`
    .a { font: inherit; font-weight: var( --weight-normal ); }
    @media (width < 800px) { .b { FONT-WEIGHT: 600; font-weight: bold;
      font: 400 var(--text-base) var(--font-sans); font-weight: var(--weight-bold, 700);
      font-weight: var(--text-sm); font-weight: var(--weight-normal) !important; } }
  `);
  assert.deepEqual(invalid.map(decl => decl.value), ['600', 'bold', '400 var(--text-base) var(--font-sans)',
    'var(--weight-bold, 700)', 'var(--text-sm)', 'var(--weight-normal)']);
});

test('CSS trang không được đụng thẳng vào lớp primitive', () => {
  // Primitive là nguyên liệu của tokens.css. Trang dùng chúng nghĩa là đang
  // tự quyết "màu gì" thay vì "dùng để làm gì" — đúng thứ làm UI trôi.
  // Primitive xác định theo VỊ TRÍ (mọi token khai trong Lớp 1), không theo
  // tên: trước 04/12/2026 luật chỉ bắt `gray|teal|…-<số>` nên `--ink-*`,
  // `--dark-*`, `--canvas`, `--auth-overlay-*` lọt qua. Các thang chữ/khoảng
  // cách/bo góc nằm ở Lớp 1 nhưng được phép dùng trực tiếp.
  assert.ok(primitiveColors.has('--teal-500') && primitiveColors.has('--ink-body'));
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.deepEqual(references(source).filter(name => primitiveColors.has(name)), [], relative(ROOT, file));
  }
});

// Lớp 2/3 là vai trò: màu có độ đục viết bằng color-mix() trên primitive, không
// tự viết hex/rgba(). Trước 04/12/2026 có 18 token như vậy, trong đó
// `--accent-control-*` dùng mã teal cũ và bóng đổ dùng 5 sắc mực khác nhau.
test('lớp vai trò và component không viết màu thô', () => {
  const start = tokensSrc.indexOf('LỚP 2');
  assert.ok(start > 0);
  const raw = [];
  parseCss(tokensSrc).walkDecls(/^--/, decl => {
    if (decl.source.start.offset > start && hasRawColor(decl.value)) raw.push(decl.prop);
  });
  assert.deepEqual(raw, [], 'thêm màu mới vào Lớp 1 rồi trỏ tới bằng var()/color-mix()');
});

// Token không ai dùng là nơi các tên đồng nghĩa và mã màu lẻ tích tụ lại.
// Đọc cả CSS, TS/TSX của renderer lẫn main (style inline, chuỗi tên token).
test('mọi token đều có chỗ dùng', () => {
  // Bậc thang thuộc hợp đồng của hệ thống (test cỡ icon khoá đủ năm bậc).
  const CONTRACT = new Set(['--icon-lg']);
  const files = (dir, re) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path, re) : re.test(entry.name) ? [path] : [];
  });
  const sources = [...files(join(ROOT, 'renderer'), /\.(?:css|tsx?)$/), ...files(join(ROOT, 'main'), /\.tsx?$/)]
    .map((file) => {
      const src = readFileSync(file, 'utf8');
      // Trong tokens.css chỉ tính chỗ dùng, không tính dòng khai báo.
      return file === TOKENS_FILE ? src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[a-z0-9-]+\s*:/g, '') : src;
    }).join('\n');
  // Màu biểu đồ canvas dùng token qua giá trị chép trong `lib/chart-colors.ts`
  // (ghi "Trùng `--token`" và có test đối chiếu), không qua var().
  const chartColors = readFileSync(join(ROOT, 'renderer', 'lib', 'chart-colors.ts'), 'utf8');
  const viaChart = new Set([...chartColors.matchAll(/Trùng `(--[a-z0-9-]+)`/g)].map((m) => m[1]));
  const unused = Object.keys(TOKEN).filter((name) => !CONTRACT.has(name) && !viaChart.has(name)
    && !sources.includes(`var(${name})`) && !sources.includes(`var(${name},`));
  assert.deepEqual(unused, [], 'xoá token không còn ai dùng thay vì để lại');
});

test('khoảng cách và giãn chữ chỉ dùng token, kể cả giá trị dự phòng và thuộc tính logic', () => {
  function violations(source) {
    const bad = [];
    parseCss(source).walkDecls(decl => {
      const prop = decl.prop.toLowerCase();
      const value = decl.value;
      if (/^(?:(?:scroll-)?(?:padding|margin)(?:-|$)|(?:row-|column-)?gap$)/.test(prop)) {
        // Số không, auto và hệ số trong calc không tạo độ dài riêng.
        if (/(?:^|[^\w-])-?(?:\d*\.)?\d+(?:e[+-]?\d+)?(?:[a-z]+|%)/i.test(value)) bad.push(decl.toString());
      }
      if (prop === 'letter-spacing' && !validTracking(value)) bad.push(decl.toString());
    });
    return bad;
  }
  assert.equal(violations('.a{margin-inline:-2px;gap:.5rem;padding:calc(var(--space-2) + 1%);letter-spacing:.04em;row-gap:var(--space-2, 8px)}').length, 5);
  for (const file of [...PAGE_CSS, join(ROOT, 'license-issuer/styles.css')]) {
    assert.deepEqual(violations(readFileSync(file, 'utf8')), [], relative(ROOT, file));
  }
});

test('chỉ có một vòng focus dùng chung', () => {
  const appCss = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  // U4 (đánh giá 2026-10-31): vòng 1px đè lên nút teal đặc thì không thấy. Vòng
  // 2px nằm ngoài control; ô nhập liệu vẽ vào trong, đè lên viền.
  assert.equal(TOKEN['--focus-ring-width'], '2px');
  assert.equal(TOKEN['--focus-ring-offset'], '2px', 'vòng nằm ngoài, trên nền trang');
  assert.equal(TOKEN['--focus-ring-offset-inset'], '-2px',
    'vòng của ô nhập liệu nằm trọn trong ô, không bao thêm viền thứ hai');
  assert.match(appCss, /input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\):focus-visible,select:focus-visible,textarea:focus-visible,[^{]*\{outline-offset:var\(--focus-ring-offset-inset\);\}/);
  assert.match(
    appCss,
    /:focus-visible\{outline:var\(--focus-ring-width\) solid var\(--focus-ring\);outline-offset:var\(--focus-ring-offset\);\}/,
    'app.css phải có đúng một rule :focus-visible toàn cục',
  );
  const offenders = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}]*:focus[a-z-]*[^{}]*)\{([^}]*)\}/g)) {
      const sel = m[1].trim();
      const body = m[2];
      // Ô ngày và ô phần trăm Sigma chuyển vòng lấy nét sang khung chứa nút.
      if (sel === '.datebox input.date-text:focus-visible,.sg-percent-field input.sg-number:focus-visible') {
        for (const frame of ['.datebox:has(input.date-text:focus-visible)', '.sg-percent-field:has(input.sg-number:focus-visible)']) {
          assert.equal(styleOf(frame).outline, 'var(--focus-ring-width) solid var(--focus-ring)');
          assert.equal(styleOf(frame)['outline-offset'], 'var(--focus-ring-offset-inset)');
        }
        continue;
      }
      // Chuột mở select có thể khiến Chromium tự gán :focus-visible cho
      // option. Chỉ ngoại lệ đúng phạm vi chuột này; bàn phím giữ vòng chung
      // và được kiểm tra qua thao tác thật trong select-focus.e2e.mjs.
      if (sel === ':root[data-select-focus="pointer"] :is(select,option):focus-visible') continue;
      if (/outline\s*:\s*(?:none|0)\b/.test(body)) offenders.push(`${relative(ROOT, file)}: ${sel} tắt outline`);
      if (/outline\s*:\s*\d/.test(body)) offenders.push(`${relative(ROOT, file)}: ${sel} tự đặt độ dày/màu vòng`);
      if (/box-shadow\s*:\s*0 0 0/.test(body)) offenders.push(`${relative(ROOT, file)}: ${sel} tự vẽ vòng bằng box-shadow`);
    }
  }
  assert.deepEqual(offenders, [],
    'chỉ được ghi đè outline-offset; màu và độ dày lấy từ --focus-ring-*');
});

test('focus chuột và bàn phím không tạo hai viền accent', () => {
  const cssFiles = [join(STYLE_DIR, 'app.css'), ...PAGE_CSS];
  const offenders = [];
  for (const file of cssFiles) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}]*:focus(?!-visible|-within)[^{}]*)\{([^}]*)\}/g)) {
      const sel = m[1].trim();
      const body = m[2];
      if (/border(?:-color)?\s*:[^;}]*var\(--accent-border/.test(body)
          && !sel.includes(':not(:focus-visible)')) {
        offenders.push(`${relative(ROOT, file)}: ${sel}`);
      }
    }
  }
  assert.deepEqual(offenders, [],
    'viền accent chỉ dành cho click chuột; focus bàn phím chỉ dùng một vòng --focus-ring');
});

test('nút nguy hiểm giữ ngữ nghĩa danger khi tương tác', () => {
  const appCss = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  assert.match(
    appCss,
    /\.btn\.teal:hover:not\(:disabled\),\.btn:not\(\.danger\):not\(\.ghost\):hover:not\(:disabled\)\{background:var\(--accent-hover\)/,
    'hover teal chỉ dành cho nút chính, không được bắt cả nút danger',
  );
  assert.match(
    appCss,
    /\.btn\.danger:hover:not\(:disabled\)\{background:var\(--button-danger-hover-bg\);box-shadow:var\(--shadow-button-hover-danger\)/,
    'nút danger phải giữ nền và bóng danger khi hover',
  );
  assert.match(TOKEN['--shadow-button-hover-danger'], /var\(--danger-accent\)/,
    'bóng hover của nút danger lấy màu danger, không lấy teal');
});

test('thanh thông báo info dùng trạng thái xanh dương chung', () => {
  const appCss = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  assert.match(
    appCss,
    /\.alert\{[^}]*border-left:3px solid transparent[^}]*font-size:var\(--text-sm\)[^}]*line-height:var\(--leading-body\);\}/,
    'mọi thanh thông báo dùng dải nhấn 3px và chữ 13.5px',
  );
  assert.match(
    appCss,
    /\.alert\.info\{background:var\(--info-surface\);color:var\(--info-text\);border-left-color:var\(--info-accent\);\}/,
    'mọi alert info phải dùng cùng nền, chữ và thanh nhấn xanh dương',
  );
});

test('ghi chú OPSpecs chảy như một đoạn văn, không tách text node thành cột', () => {
  const sigma = readFileSync(join(STYLE_DIR, 'pages', 'sigma.css'), 'utf8');
  assert.match(
    sigma,
    /\.sg-design-note\{display:block;width:100%;margin:var\(--space-3\) 0 0;\}/,
    'ghi chú Sigma có chữ đậm xen giữa phải bỏ flex của alert',
  );
});

test('Khoảng cách, màu, bo góc và dãn dòng không mượn token khác vai trò', () => {
  const bad = cssViolations(`.a {
    padding:var(--text-sm); gap:calc(var(--toolbar-gap) + var(--weight-bold));
    margin-inline-start:var(--radius-xs); color:var(--space-2);
    border-radius:var(--space-0-5); line-height:var(--control-h-sm);
    background:var( --teal-500 );
  }`);
  assert.deepEqual(bad.map(d => d.property), ['padding', 'gap', 'margin-inline-start', 'color', 'border-radius', 'line-height', 'background']);
  assert.deepEqual(cssViolations(`.a { gap:var(--toolbar-gap); padding:0 var(--space-2);
    border-radius:var(--radius-md) var(--radius-md) 0 0; line-height:var(--leading-body);
    background:var(--surface); color:var(--text-primary); }`), []);
});

test('Màu tên, hàm màu hiện đại và màu dự phòng bị chặn cả trong nền, viền và bóng', () => {
  for (const value of ['RED', 'rebeccapurple', 'oklch(70% .14 60)', 'lab(52% 30 10)', 'color(display-p3 1 0 0)',
    'linear-gradient(var(--surface), blue)', 'var(--accent, hwb(10 0% 0%))', 'color-mix(in srgb, red, transparent)']) {
    assert.equal(cssViolations('.a{background:' + value + '}').length, 1, value);
  }
  assert.equal(cssViolations('.a{border:1px solid red; box-shadow:0 0 0 1px oklab(60% 0 0)}').length, 2);
  assert.deepEqual(cssViolations('.a{fill:url(#abc);color:currentColor;background:color-mix(in srgb,var(--accent),transparent)}'), []);
});

test('Đọc cả biến viết cách, biến sau chú thích và biến dự phòng lồng nhau', () => {
  const names = references('var( --surface , var( /* lý do */ --missing-token )) var(\n --text-primary )');
  assert.deepEqual(names, ['--surface', '--missing-token', '--text-primary']);
  assert.deepEqual(names.filter(name => !(name in TOKEN)), ['--missing-token']);
});

test('PostCSS bắt bo góc, giãn dòng và độ ưu tiên với nhiều cách viết', () => {
  const source = `@media (width > 900px) { .a { border-radius : .75rem; border-start-start-radius:20%;
    border-bottom-left-radius:var(--radius-md, 3px); LINE-HEIGHT : 1.37;
    line-height:calc(100% + 2px); display:block ! IMPORTANT; position:relative !important; } }`;
  assert.equal(cssViolations(source).length, 7);
  assert.deepEqual(cssViolations('/* color:red !important */ .a{border-radius:0;line-height:inherit}'), []);
});

test('CSS giao diện dùng token đúng vai trò và không tăng độ ưu tiên', () => {
  for (const file of [...PAGE_CSS, join(ROOT, 'license-issuer/styles.css')]) {
    assert.deepEqual(cssViolations(readFileSync(file, 'utf8'), file), [], relative(ROOT, file));
  }
  assert.equal(styleOf('.mz-key i')['border-radius'], 'var(--radius-marker)');
  assert.equal(flat('--radius-marker'), '2px');
  assert.equal(styleOf('.qc-sheet input.qc-inline-input')['line-height'], 'var(--leading-qc-input)');
  assert.equal(flat('--leading-qc-input'), '28px');
});

// U11: biểu đồ vẽ canvas/SVG không đọc được biến CSS, nên màu teal của chúng
// lấy từ `lib/chart-colors.ts` và phải trùng `--teal-500`. Trước đây L-J,
// CUSUM và So sánh hoá chất dùng ba mã teal khác nhau.
test('biểu đồ dùng chung một màu teal, trùng --teal-500', () => {
  const chartColors = readFileSync(join(ROOT, 'renderer', 'lib', 'chart-colors.ts'), 'utf8');
  const teal = /CHART_TEAL = '(#[0-9a-f]{6})'/.exec(chartColors)?.[1];
  assert.equal(teal, /--teal-500:(#[0-9a-f]{6});/.exec(tokensSrc)?.[1]);
  for (const name of ['QcChart.tsx', 'ReagentChart.tsx', 'SigmaCharts.tsx']) {
    const source = readFileSync(join(ROOT, 'renderer', 'components', name), 'utf8');
    assert.doesNotMatch(source, /#0e8f8f|#0b747d|#0c6f78/i, `${name} còn mã teal riêng`);
  }
});

// Bản in giữ diện mạo riêng (màu thương hiệu, khung, chữ), nhưng màu trạng
// thái Đạt/Cảnh báo/Loại bỏ và chú giải nét biểu đồ phải trùng màn hình.
// Trước 04/12/2026 bản in So sánh hoá chất tô "Đạt" xanh lá, đỏ #a43a33 và ô
// chú giải đường hồi quy khác màu nét vẽ.
test('bản in dùng đúng màu trạng thái của màn hình', () => {
  const palette = readFileSync(join(ROOT, 'main', 'domain', 'report-palette.ts'), 'utf8');
  const pairs = [...palette.matchAll(/'([a-z-]+)': '(#[0-9a-f]{6})', \/\/ (--[a-z0-9-]+)/g)];
  assert.ok(pairs.length >= 10, 'đọc được bảng màu trạng thái bản in kèm token');
  for (const [, role, value, token] of pairs) assert.equal(value, flat(token), `--report-${role} phải trùng ${token}`);
  const reagent = readFileSync(join(ROOT, 'renderer', 'print', 'reagent.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const rule of ['.rc-crit-status.ok', '.rc-crit-status.warn', '.rc-crit-status.rej', '.stat-value.danger', '.reg', '.ideal', '.bias', '.limit']) {
    const body = new RegExp(`${rule.replace(/\./g, '\\.')}\\{([^}]*)\\}`).exec(reagent)?.[1];
    assert.ok(body, `không tìm thấy rule ${rule} trong print/reagent.css`);
    assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}\b/, `${rule} dùng biến --report-* thay vì mã màu`);
  }
});

// Mỗi màu biểu đồ ghi token nó trùng ngay trên dòng khai báo; giá trị phải
// đúng bằng token, kể cả màu nền và viền trắng của các điểm.
test('màu biểu đồ trùng token, biểu đồ không tự viết mã màu', () => {
  const chartColors = readFileSync(join(ROOT, 'renderer', 'lib', 'chart-colors.ts'), 'utf8');
  const pairs = [...chartColors.matchAll(/\/\*\*\s*Trùng `(--[a-z0-9-]+)`[^*]*\*\/\s*export const (CHART_[A-Z_]+) = '(#[0-9a-f]{6})'/g)];
  assert.ok(pairs.length >= 15, 'đọc được bảng màu biểu đồ kèm token');
  for (const [, token, name, value] of pairs) assert.equal(value, flat(token), `${name} phải trùng ${token}`);
  const constants = [...chartColors.matchAll(/export const (CHART_[A-Z_]+) = '#/g)].map((m) => m[1]);
  assert.deepEqual(constants.filter((name) => !pairs.some(([, , n]) => n === name)), [], 'mỗi màu biểu đồ phải ghi token nó trùng');
  for (const name of ['QcChart.tsx', 'ReagentChart.tsx', 'SigmaCharts.tsx']) {
    const source = readFileSync(join(ROOT, 'renderer', 'components', name), 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
    const raw = [...source.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]);
    assert.deepEqual(raw, [], `${name} lấy màu từ lib/chart-colors.ts`);
  }
});

// Thang bậc Sigma (ngưỡng, nhãn, màu) chỉ khai ở `lib/sigma-scale.ts`. Trước
// 04/12/2026 thẻ, biểu đồ và file xuất mỗi nơi tự khai một bộ: mức "Tốt" là
// xanh lá trên thẻ nhưng vàng trên biểu đồ, đường 6σ dùng mã teal cũ.
test('thang màu Sigma chỉ có một nguồn, thẻ/biểu đồ/file xuất dùng chung', () => {
  const scale = readFileSync(join(ROOT, 'renderer', 'lib', 'sigma-scale.ts'), 'utf8');
  const gradeColors = [...scale.matchAll(/color: '(#[0-9a-f]{6})'/gi)].map((m) => m[1].toLowerCase());
  // Chỉ xét màu nền của năm bậc: màu chữ và nền "chưa đủ dữ liệu" (trắng,
  // xám nhạt, xanh đậm) còn dùng hợp lệ ở chỗ khác của bảng Excel.
  const gradeArgb = [...scale.matchAll(/min: [^,]+, label: '[^']+', color: '#[0-9a-f]{6}', fill: '(FF[0-9A-F]{6})'/g)].map((m) => m[1]);
  assert.equal(gradeArgb.length, 5, 'đọc được nền của năm bậc Sigma');
  assert.equal(new Set(gradeColors).size, gradeColors.length, 'mỗi bậc Sigma một màu riêng');
  // Mã cũ từng làm lệch thang: vàng 4σ, teal 6σ, hai cặp màu đường ngưỡng 3σ/6σ.
  const legacy = ['#b59a00', '#0e8f8f', '#cf5a52', '#2f7d5b', '#b83b33', '#216b4a', '#bb4c42', '#1f5c3a'];
  for (const path of [['components', 'SigmaCharts.tsx'], ['pages', 'sigma', 'shared.ts'], ['lib', 'sigma-summary-export.ts']]) {
    const source = readFileSync(join(ROOT, 'renderer', ...path), 'utf8').toLowerCase();
    const file = path.join('/');
    assert.match(source, /from '[^']*sigma-scale'/, `${file} phải đọc thang từ sigma-scale.ts`);
    for (const hex of [...gradeColors, ...legacy]) assert.ok(!source.includes(hex), `${file} còn viết thẳng màu bậc Sigma ${hex}`);
    for (const argb of gradeArgb) assert.ok(!source.includes(`'${argb.toLowerCase()}'`), `${file} còn viết thẳng màu ARGB ${argb}`);
  }
});

// U9: phân trang và thẻ số liệu chỉ dựng qua component chung; dải tiêu đề
// panel dùng chung một lề ngang. Trước đây có 3 kiểu phân trang, 2 kiểu thẻ số
// liệu tự dựng và tiêu đề panel lẫn 14/16/20px.
test('phân trang, thẻ số liệu và lề tiêu đề panel dùng chung', () => {
  const RENDERER = join(ROOT, 'renderer');
  const tsxFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? tsxFiles(path) : entry.name.endsWith('.tsx') ? [path] : [];
  });
  const OWNERS = { 'table-pagination': 'Pagination.tsx', 'stat-card': 'StatCard.tsx' };
  const RETIRED = ['dash-kpi', 'rc-stat-card', 'lot-list-pagination', 'lot-page-button'];
  const bad = [];
  for (const file of tsxFiles(RENDERER)) {
    const source = readFileSync(file, 'utf8');
    for (const m of source.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g)) {
      for (const name of (m[1] ?? m[2] ?? m[3]).split(/\s+/)) {
        if (OWNERS[name] && !file.endsWith(OWNERS[name])) bad.push(`${relative(ROOT, file)}: ${name} (dùng ${OWNERS[name]})`);
        if (RETIRED.includes(name)) bad.push(`${relative(ROOT, file)}: ${name} đã bỏ`);
      }
    }
  }
  assert.deepEqual(bad, []);
  assert.match(tokensSrc, /--panel-header-px:var\(--panel-padding\);/);
});

// Thông báo trống từng có ít nhất bốn kiểu tự dựng (`.empty` có viền + nền
// xám, `.analysis-empty-state`, `.wg-empty-message`, `.action-*-empty`), và gần
// như trang nào cũng phải viết thêm CSS để gỡ viền/nền của `.empty`. Mỗi kiểu
// đều dùng token hợp lệ nên các luật token ở trên không bắt được; trang Báo
// cáo vì thế lọt ra một hộp xám lồng trong panel trắng. Luật này khoá ở mức
// component: chỉ `EmptyState` được dựng thông báo trống.
test('thông báo trống chỉ dựng qua EmptyState, CSS trang không đè viền/nền', () => {
  const RENDERER = join(ROOT, 'renderer');
  const COMPONENT = join(RENDERER, 'components', 'EmptyState.tsx');
  const tsxFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? tsxFiles(path) : entry.name.endsWith('.tsx') ? [path] : [];
  });
  // `empty-state` từng vừa là dòng "Chưa có." giữa nội dung vừa là thông báo
  // trống của cả panel (17 chỗ). Nay khối trống dùng EmptyState, còn chữ
  // "chưa có giá trị" nằm giữa nội dung dùng `.hint-inline`. Placeholder có
  // icon trong vòng tròn của Sigma/So sánh hoá chất cũng về kiểu chung.
  const RETIRED = new Set(['empty', 'empty-title', 'empty-actions', 'empty-state', 'analysis-empty-state', 'wg-empty-message',
    'sg-chart-empty', 'sg-chart-empty-icon', 'sg-chart-empty-steps', 'rc-pending-evaluation', 'rc-pending-icon', 'rc-empty-panel-state', 'rc-chart-empty-state', 'rc-stats-empty']);
  const markup = [];
  for (const file of tsxFiles(RENDERER)) {
    if (file === COMPONENT) continue;
    const source = readFileSync(file, 'utf8');
    for (const m of source.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g)) {
      for (const name of (m[1] ?? m[2] ?? m[3]).split(/\s+/)) {
        if (RETIRED.has(name) || name.startsWith('empty-notice')) markup.push(`${relative(ROOT, file)}: className "${name}"`);
      }
    }
  }
  assert.deepEqual(markup, [], 'dùng <EmptyState> (components/EmptyState.tsx), không tự dựng khối thông báo trống');

  const styles = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = m[1].trim();
      if ([...RETIRED].some((name) => new RegExp(`\\.${name}(?![\\w-])`).test(selector))) {
        styles.push(`${relative(ROOT, file)}: ${selector} (lớp đã bỏ)`);
      }
      // Chỉ app.css định nghĩa kiểu dáng; trang khác chỉ được chỉnh bố cục.
      if (file.endsWith('app.css') || !/empty-notice/.test(selector)) continue;
      const visual = m[2].match(/(?:^|;)\s*(border[\w-]*|background[\w-]*|color|font[\w-]*|box-shadow)\s*:/g);
      if (visual) styles.push(`${relative(ROOT, file)}: ${selector} đè ${visual.map((v) => v.replace(/[;:\s]/g, '')).join(', ')}`);
    }
  }
  assert.deepEqual(styles, [], 'CSS trang không được dựng lại hay đè viền/nền/chữ của thông báo trống');

  const component = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const base = component.match(/\.empty-notice\{([^}]*)\}/)?.[1] || '';
  assert.doesNotMatch(base, /(?:^|;)\s*(?:border|background)[\w-]*\s*:/, 'thông báo trống nằm thẳng trên bề mặt khối chứa, không có viền hay nền riêng');
  // Một hình thức duy nhất: tiêu đề + lời giải thích + hành động, không icon.
  const emptyStateSrc = readFileSync(COMPONENT, 'utf8');
  assert.doesNotMatch(emptyStateSrc, /\bicon\?:|\bkicker\?:|\btone\?:/, 'EmptyState không có biến thể icon/kicker/tone');
});

// Chiều cao control và hàng bảng có thang riêng. Trước 2026-09-24
// không luật nào kiểm `height`, nên CSS trang tự đặt 22/26/38/46/48/50/52/54px
// cho nút, hàng và đầu thẻ, và `tbody tr{min-height}` toàn cục không có tác
// dụng (trình duyệt bỏ qua min-height trên <tr>) mà không ai biết.
test('chiều cao control và hàng bảng nằm trên thang, không tự đặt số', () => {
  assert.equal(flat('--table-row-h'), '58px');
  assert.equal(flat('--table-cell-py'), '8px');
  assert.deepEqual(Object.keys(TOKEN).filter((key) => /^--table-row-h(?:eight)?(?:-|$)/.test(key)), ['--table-row-h'],
    'mọi bảng dùng cùng một chiều cao tối thiểu cho hàng dữ liệu');

  const app = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(app, /(?:^|\})\s*tbody>tr\{height:var\(--table-row-h\);/,
    'hàng chuẩn đặt bằng `height` (tối thiểu với <tr>), không phải `min-height`');

  const rules = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) rules.push({ file, selector: m[1].trim().replace(/\s+/g, ' '), body: m[2] });
  }

  // Bảng HTML lấy chiều cao từ tbody tr. Các lưới dùng div phải đặt
  // min-height để nội dung dài có thể làm hàng cao lên.
  const gridRows = new Set(['.target-row', '.assay-rule-row', '.rc-pair-row']);
  for (const { selector, body } of rules) {
    if (gridRows.has(selector) && /min-height:\s*var\(--table-row-h\)/.test(body)) gridRows.delete(selector);
    if (!/(?:^|[\s>,])tr(?:[.:#\[][^\s,]*)?(?:,|$)/.test(selector)) continue;
    for (const [, value] of body.matchAll(/(?:^|;)\s*height\s*:\s*([^;]+)/g)) {
      assert.equal(value.trim(), 'var(--table-row-h)', selector);
    }
  }
  assert.deepEqual([...gridRows], [], 'lưới dữ liệu phải dùng min-height theo token hàng bảng');

  // Kiểm cả bậc 58px của hàng bảng ngoài khoảng 20–56px của control.
  // Các ngoại lệ phải ghi lý do tại đây.
  const EXEMPT = {
    '.confirm-modal-icon': 'icon cảnh báo của hộp xác nhận',
    '.auth-head .brand-mark': 'logo đơn vị ở màn đăng nhập',
  };
  const raw = [];
  for (const { file, selector, body } of rules) {
    if (EXEMPT[selector]) continue;
    for (const d of body.matchAll(/(?:^|;)\s*((?:min-|max-)?height)\s*:\s*(\d+)px/g)) {
      const px = Number(d[2]);
      const isTableRow = /\b(?:tr|td)\b/.test(selector);
      if (px >= 20 && px <= (isTableRow ? 58 : 56)) raw.push(`${relative(ROOT, file)}: ${selector} ${d[1]}:${px}px`);
    }
  }
  assert.deepEqual(raw, [], 'dùng token --control-h, --table-row-h hoặc --panel-header-h theo vai trò');
});

// Khoảng cách nhãn → ô nhập từng đến từ ba nguồn cộng dồn tuỳ trang: margin
// đáy của nhãn (4px), `gap` của khối bao (6px ở Cài đặt, 6 + 4 = 10px ở bộ
// chọn So sánh hoá chất) và `gap` của lưới cha khi nhãn đứng thẳng trong lưới
// (16 + 4 = 20px ở cấu hình Firebase). Luật: một nguồn duy nhất.
test('nhãn → ô nhập: một khoảng cách, một nguồn, trong khối .field', () => {
  assert.equal(flat('--field-label-gap'), '6px');
  const app = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(app, /(?:^|\})\s*label\{[^}]*margin:[^;]*\s0\svar\(--field-label-gap\);/, 'nhãn chuẩn mang khoảng cách qua margin đáy');
  assert.match(app, /label\.field>span:first-child\{[^}]*margin-bottom:var\(--field-label-gap\)/, 'kiểu nhãn bọc control dùng cùng khoảng cách');

  // 1) Mọi nhãn đứng ngay trước control phải nằm trong khối có class `field`.
  const RENDERER = join(ROOT, 'renderer');
  const tsxFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? tsxFiles(path) : entry.name.endsWith('.tsx') ? [path] : [];
  });
  const CONTROL = /^<(input|select|textarea|DateField)\b/;
  const outside = [];
  const wrapperClasses = new Set(['field']);
  for (const file of tsxFiles(RENDERER)) {
    const src = readFileSync(file, 'utf8');
    const stack = [];
    let label = null;
    const tagRe = /<\/?([A-Za-z][\w.]*)((?:[^>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})*?)(\/?)>/g;
    for (let m; (m = tagRe.exec(src));) {
      const [whole, name, attrs, selfClose] = m;
      if (whole.startsWith('</')) {
        const i = stack.map((s) => s.name).lastIndexOf(name);
        if (i >= 0) stack.length = i;
        if (name === 'label' && label && !label.wraps && CONTROL.test(src.slice(tagRe.lastIndex).trimStart())) {
          const parent = stack[stack.length - 1];
          const classes = (parent?.cls || '').split(/\s+/).filter(Boolean);
          if (classes.includes('field')) classes.forEach((c) => wrapperClasses.add(c));
          else outside.push(`${relative(ROOT, file)}:${src.slice(0, m.index).split('\n').length} <${parent?.name || '?'} class="${parent?.cls || ''}">`);
        }
        continue;
      }
      const cls = (attrs.match(/className="([^"]*)"/) || attrs.match(/className=\{`([^`]*)`\}/) || [])[1] || '';
      if (name === 'label') {
        const end = src.indexOf('</label>', tagRe.lastIndex);
        label = { wraps: /<(input|select|textarea)\b/.test(end >= 0 ? src.slice(tagRe.lastIndex, end) : '') };
      }
      if (!selfClose && !['input', 'img', 'br', 'hr'].includes(name)) stack.push({ name, cls });
    }
  }
  assert.deepEqual(outside, [], 'bọc nhãn + control trong <div className="field"> (thêm lớp riêng bên cạnh nếu cần)');

  // 2) CSS trang không đổi margin đáy của nhãn trong khối field, và khối field
  //    không dùng gap chen giữa nhãn và control.
  const hasWrapper = (compound) => [...wrapperClasses].some((c) => new RegExp(`\\.${c}(?![\\w-])`).test(compound));
  const bad = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      const body = m[2];
      for (const part of m[1].split(',').map((p) => p.trim()).filter(Boolean)) {
        const compounds = part.split(/\s*[>+~]\s*|\s+/).filter(Boolean);
        const last = compounds.at(-1) || '';
        if (/^label(?:[.:\[]|$)/.test(last) && compounds.slice(0, -1).some(hasWrapper)) {
          const longhand = body.match(/(?:^|;)\s*margin-(?:bottom|block-end)\s*:\s*([^;]+)/);
          const shorthand = body.match(/(?:^|;)\s*margin\s*:\s*([^;]+)/);
          const values = shorthand ? shorthand[1].trim().split(/\s+/) : null;
          const bottom = longhand ? longhand[1].trim() : values ? (values[2] ?? values[0]) : null;
          if (bottom !== null && bottom !== 'var(--field-label-gap)') bad.push(`${relative(ROOT, file)}: ${part} đặt margin đáy nhãn = ${bottom}`);
        }
        if (hasWrapper(last) && !/label/.test(last)) {
          const gap = body.match(/(?:^|;)\s*(?:gap|row-gap)\s*:\s*([^;]+)/);
          if (gap && gap[1].trim() !== '0') bad.push(`${relative(ROOT, file)}: ${part} dùng gap ${gap[1].trim()} giữa nhãn và control`);
        }
      }
    }
  }
  assert.deepEqual(bad, [], 'khoảng nhãn → ô nhập chỉ đến từ margin đáy chuẩn của nhãn');
});

// Một comment mất dấu đóng sẽ nuốt mọi rule phía sau cho đến `*/` kế tiếp —
// trình duyệt bỏ qua im lặng, và mọi test ở trên cũng bỏ qua vì chúng bỏ
// comment trước khi đọc CSS. Đã xảy ra hai lần: quy tắc `label{}` gốc cùng
// kiểu readonly/disabled của ô nhập (app.css), và toàn bộ CSS thẻ nguồn TEa
// (manage.css). Dấu hiệu: bên trong comment có một dòng là rule CSS hoàn chỉnh.
test('không comment nào nuốt mất rule CSS', () => {
  const swallowed = [];
  for (const file of ALL) {
    const source = readFileSync(file, 'utf8');
    for (const m of source.matchAll(/\/\*[\s\S]*?\*\//g)) {
      const rule = m[0].slice(2, -2).split('\n').find((line) => /^\s*[.#:a-z*[][^{}]*\{[^{}]*:[^{}]*;[^{}]*\}\s*$/i.test(line) && !/`/.test(line));
      if (rule) swallowed.push(`${relative(ROOT, file)}:${source.slice(0, m.index).split('\n').length}: ${rule.trim().slice(0, 80)}`);
    }
  }
  assert.deepEqual(swallowed, [], 'đóng comment bằng */ trước rule tiếp theo');
});

// Khoảng cách GIỮA các field từng lẫn 8/10/12/14/16/20px tuỳ trang (cùng một
// thẻ Cài đặt: cột trái 16px, cột phải 12px), cộng thêm margin-top 8px của
// nhãn ở mọi nơi ngoài <form>. Luật: khối cha tạo khoảng cách bằng
// `gap:var(--field-gap)`; nhãn trong `.field` không mang margin-top.
test('khoảng cách giữa các field: một token, do khối cha tạo', () => {
  assert.equal(flat('--field-gap'), '16px');
  const app = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(app, /(?:^|\})\s*\.field>label\{margin:0 0 var\(--field-label-gap\);\}/, 'nhãn trong .field không có margin-top ở bất kỳ đâu');

  // Khối cha = thẻ HTML chứa trực tiếp từ hai `.field` trở lên.
  const RENDERER = join(ROOT, 'renderer');
  const tsxFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? tsxFiles(path) : entry.name.endsWith('.tsx') ? [path] : [];
  });
  const counts = new Map();
  for (const file of tsxFiles(RENDERER)) {
    const src = readFileSync(file, 'utf8');
    const stack = [];
    const tagRe = /<\/?([A-Za-z][\w.]*)((?:[^>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*?)(\/?)>/g;
    for (let m; (m = tagRe.exec(src));) {
      const [whole, name, attrs, selfClose] = m;
      if (whole.startsWith('</')) {
        const i = stack.map((s) => s.name).lastIndexOf(name);
        if (i >= 0) stack.length = i;
        continue;
      }
      const cls = (attrs.match(/className="([^"]*)"/) || [])[1] || '';
      const parent = stack[stack.length - 1];
      if (/(^|\s)field(\s|$)/.test(cls) && parent && /^[a-z]/.test(parent.name)) {
        for (const c of parent.cls.split(/\s+/).filter(Boolean)) counts.set(c, (counts.get(c) || 0) + 1);
      }
      if (!selfClose && !['input', 'img', 'br', 'hr'].includes(name)) stack.push({ name, cls });
    }
  }
  const containers = [...counts].filter(([, n]) => n >= 2).map(([c]) => c);
  assert.ok(containers.length >= 15, 'không nhận ra khối chứa field nào — bộ đọc TSX hỏng?');

  const bad = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      for (const part of m[1].split(',').map((p) => p.trim()).filter(Boolean)) {
        const compounds = part.split(/\s*[>+~]\s*|\s+/).filter(Boolean);
        const last = compounds.at(-1) || '';
        if (containers.some((c) => new RegExp(`\.${c}(?![\w-])`).test(last))) {
          for (const d of m[2].matchAll(/(?:^|;)\s*((?:row-|column-)?gap)\s*:\s*([^;]+)/g)) {
            const toolbar = ['.target-selector', '.eqa-scope-controls'].includes(part);
            const gap = toolbar ? 'var(--toolbar-gap)' : 'var(--field-gap)';
            if (d[2].trim() !== gap) bad.push(`${relative(ROOT, file)}: ${part} ${d[1]}:${d[2].trim()}`);
          }
        }
        // Nhãn của field không được tự thêm margin-top để giãn nhịp.
        if (/^label(?:[.:\[]|$)/.test(last) && compounds.slice(0, -1).some((c) => /\.field(?![\w-])/.test(c))) {
          const top = m[2].match(/(?:^|;)\s*margin-top\s*:\s*([^;]+)/);
          const short = m[2].match(/(?:^|;)\s*margin\s*:\s*([^;]+)/);
          const value = top ? top[1].trim() : short ? short[1].trim().split(/\s+/)[0] : null;
          if (value !== null && value !== '0') bad.push(`${relative(ROOT, file)}: ${part} margin-top:${value}`);
        }
      }
    }
  }
  assert.deepEqual(bad, [], 'thanh lọc dùng --toolbar-gap, biểu mẫu dùng --field-gap và nhãn không có margin-top');
});

// Badge từng có 7 bản tự dựng (`.badge`, `.action-chip`, `.rc-crit-badge`,
// `.dash-level-pill`, `.qc-staff`…) với chiều cao 20/22/25/26px, và `.tag`
// gốc ăn theo dãn dòng của phần tử cha. `.action-chip` còn dùng lớp `bad`
// không có trong CSS, nên chip "trả lại/không hiệu quả" hiện không màu.
test('badge: hai kiểu .tag/.pill, một chiều cao, trang không đổi hình dạng', () => {
  assert.equal(flat('--badge-h'), '24px');
  const app = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(app, /\.tag,\.pill\{[^}]*display:inline-flex;[^}]*min-height:var\(--badge-h\)/);
  for (const tone of ['ok', 'warn', 'rej', 'none']) assert.match(app, new RegExp(`\.tag\.${tone}\{`), `thiếu tông .tag.${tone}`);

  const RENDERER = join(ROOT, 'renderer');
  const tsxFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? tsxFiles(path) : entry.name.endsWith('.tsx') ? [path] : [];
  });
  const TONES = ['ok', 'warn', 'rej', 'none'];
  const markup = [];
  for (const file of tsxFiles(RENDERER)) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
      const raw = m[1] ?? m[2];
      const names = raw.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/).filter(Boolean);
      for (const name of names) {
        if (name === 'badge' || /-(?:chip|pill|badge)$/.test(name)) markup.push(`${relative(ROOT, file)}: lớp "${name}"`);
      }
      if (!names.includes('tag')) continue;
      // Tông của `.tag` phải là một trong bốn lớp có CSS — `bad` từng lọt qua.
      if (m[1] !== undefined && !names.some((n) => TONES.includes(n))) markup.push(`${relative(ROOT, file)}: "tag" thiếu tông ok|warn|rej|none`);
      if (m[2] !== undefined) {
        // Chỉ đọc giá trị trả về của phép chọn (`? 'x'` / `: 'y'`), không đọc
        // chuỗi đem so sánh (`=== 'approved'`).
        for (const q of raw.matchAll(/[?:]\s*'([a-z-]+)'/g)) if (!TONES.includes(q[1])) markup.push(`${relative(ROOT, file)}: tông lạ '${q[1]}' cho .tag`);
      }
    }
  }
  assert.deepEqual(markup, [], 'dùng .tag + ok|warn|rej|none cho trạng thái, .pill cho nhãn thông tin');

  const SHAPE = /^(?:height|min-height|max-height|padding(?:-[a-z]+)?|font(?:-[a-z]+)?|line-height|letter-spacing|border(?:-[a-z]+)?|background(?:-[a-z]+)?|color|box-shadow)$/;
  const bad = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      const parts = m[1].split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.some((p) => /\.badge(?![\w-])|\.[\w-]+-(?:chip|pill|badge)(?![\w-])/.test(p))) bad.push(`${relative(ROOT, file)}: ${m[1].trim()} dựng badge riêng`);
      if (file.endsWith('app.css')) continue;
      const targetsBadge = parts.some((p) => /\.(?:tag|pill)(?![\w-])/.test(p.split(/\s*[>+~]\s*|\s+/).pop() || ''));
      if (!targetsBadge) continue;
      for (const d of m[2].matchAll(/(?:^|;)\s*([a-z-]+)\s*:\s*([^;]+)/g)) {
        if (SHAPE.test(d[1])) bad.push(`${relative(ROOT, file)}: ${m[1].trim()} đổi ${d[1]}`);
        if (d[1] === 'display' && !['flex', 'inline-flex', 'none'].includes(d[2].trim())) bad.push(`${relative(ROOT, file)}: ${m[1].trim()} display:${d[2].trim()}`);
      }
    }
  }
  assert.deepEqual(bad, [], 'CSS trang chỉ chỉnh bố cục quanh badge, không đổi kích thước, chữ hay màu');
});

// Modal từng có 16 độ rộng khác nhau (400–1160px): mỗi trang tự đặt `width`
// cho lớp modal của mình, và `<Modal width={…}>` nhận số tuỳ ý. Luật: bốn cỡ
// sm/md/lg/xl chọn qua prop `size`; chỉ app.css đặt độ rộng.
test('modal: bốn cỡ qua prop size, trang không tự đặt độ rộng', () => {
  assert.deepEqual(['sm', 'md', 'lg', 'xl'].map((k) => flat(`--modal-w-${k}`)), ['440px', '600px', '800px', '1120px']);
  const modalSrc = readFileSync(join(ROOT, 'renderer', 'components', 'Modal.tsx'), 'utf8');
  assert.match(modalSrc, /size = 'md'/, 'cỡ mặc định là md');
  assert.doesNotMatch(modalSrc, /width\?:|style=\{width/, 'Modal không nhận độ rộng tự do');

  const RENDERER = join(ROOT, 'renderer');
  const tsxFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? tsxFiles(path) : entry.name.endsWith('.tsx') ? [path] : [];
  });
  const markup = [];
  for (const file of tsxFiles(RENDERER)) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/<Modal\b((?:[^>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*)>/g)) {
      if (/\bwidth=|\bstyle=/.test(m[1])) markup.push(`${relative(ROOT, file)}: <Modal> tự đặt độ rộng`);
      const size = m[1].match(/\bsize="([a-z]+)"/);
      if (size && !['sm', 'md', 'lg', 'xl'].includes(size[1])) markup.push(`${relative(ROOT, file)}: size="${size[1]}"`);
    }
  }
  assert.deepEqual(markup, [], 'chọn cỡ bằng size="sm|md|lg|xl"');

  const bad = [];
  for (const file of PAGE_CSS) {
    if (file.endsWith('app.css')) continue;
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      const targetsModal = m[1].split(',').some((p) => /\.(?:modal|[\w-]+-modal)(?![\w-])/.test(p.trim().split(/\s*[>+~]\s*|\s+/).pop() || ''));
      if (targetsModal && /(?:^|;)\s*(?:min-|max-)?width\s*:/.test(m[2])) bad.push(`${relative(ROOT, file)}: ${m[1].trim()}`);
    }
  }
  assert.deepEqual(bad, [], 'độ rộng modal chỉ đặt ở app.css theo 4 cỡ');
});

// Thứ tự lớp từng có 17 số (1, 2, 3, 4, 5, 8, 12, 20, 21, 24, 40, 41, 90, 900,
// 1100, 1200, 1400) chọn tuỳ chỗ, nên không ai biết một lớp mới phải đặt bao
// nhiêu. Luật: đặt theo vai trò bằng `--z-*`; `1` chỉ để nâng trong cùng khối.
test('z-index: thang theo vai trò, không số thô', () => {
  const ORDER = ['--z-sticky', '--z-sticky-head', '--z-float', '--z-page-head', '--z-sidebar',
    '--z-modal', '--z-dialog', '--z-tooltip', '--z-picker'];
  const values = ORDER.map((k) => Number(flat(k)));
  for (let i = 0; i < ORDER.length; i += 1) {
    assert.ok(Number.isInteger(values[i]) && values[i] > (i ? values[i - 1] : 1),
      `${ORDER[i]} phải là số nguyên lớn hơn lớp đứng trước (thang: ${ORDER.join(' < ')})`);
  }
  const zTokens = Object.keys(TOKEN).filter((k) => k.startsWith('--z-')).sort();
  assert.deepEqual(zTokens, [...ORDER].sort(), 'thêm vai trò mới vào ORDER cùng lý do trong tokens.css');

  const bad = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/z-index\s*:\s*([^;}]+)/g)) {
      const value = m[1].trim();
      if (!/^(?:0|1|auto|var\(--z-[a-z-]+\))$/.test(value)) bad.push(`${relative(ROOT, file)}: z-index:${value}`);
    }
  }
  assert.deepEqual(bad, [], 'dùng var(--z-*) theo vai trò; chỉ 0, 1, auto được viết thô');
});

// Icon SVG từng có 8 cỡ (10/14/15/16/17/21/23/27px): nút xoá hàng Nhập QC
// 15px nằm cạnh nút sửa/xoá dùng chung 14px, sidebar 17px, icon minh hoạ
// 23 và 27px. Luật: width/height của SVG đặt bằng var(--icon*); biểu đồ SVG
// co theo khung nên được dùng %/auto.
test('cỡ icon: sáu bậc theo khung chứa, không số thô', () => {
  assert.deepEqual(['xs', 'sm', '', 'sidebar', 'md', 'lg'].map((k) => flat(`--icon${k ? `-${k}` : ''}`)),
    ['10px', '14px', '16px', '18px', '20px', '24px']);
  for (const selector of ['#primary-navigation .ic', '#primary-navigation .ic svg', '.nav-toggle svg', '.sidebar-runtime-icon svg', '.sidebar-license-compact svg']) {
    const icon = styleOf(selector);
    assert.equal(icon.width, 'var(--icon-sidebar)', selector);
    assert.equal(icon.height, 'var(--icon-sidebar)', selector);
    if (selector.endsWith(' svg')) assert.equal(icon['stroke-width'], '1.8', selector);
  }

  // Lớp CSS gắn thẳng lên thẻ <svg> trong TSX (ví dụ `btn-ico`) cũng là icon.
  const RENDERER = join(ROOT, 'renderer');
  const tsxFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? tsxFiles(path) : entry.name.endsWith('.tsx') ? [path] : [];
  });
  const svgClasses = new Set();
  for (const file of tsxFiles(RENDERER)) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/<svg\b[^>]*className="([^"]+)"/g)) m[1].split(/\s+/).forEach((c) => svgClasses.add(c));
    for (const m of src.matchAll(/className:\s*'([^']+)'/g)) m[1].split(/\s+/).forEach((c) => svgClasses.add(c));
  }
  assert.ok(svgClasses.has('btn-ico'), 'không đọc được lớp của icon nút — bộ đọc TSX hỏng?');

  const bad = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      const targetsSvg = m[1].split(',').some((p) => {
        const last = p.trim().split(/\s*[>+~]\s*|\s+/).pop() || '';
        return /^svg(?![\w-])/.test(last) || [...svgClasses].some((c) => new RegExp(`\.${c}(?![\w-])`).test(last));
      });
      if (!targetsSvg) continue;
      for (const d of m[2].matchAll(/(?:^|;)\s*(width|height)\s*:\s*([^;]+)/g)) {
        const value = d[2].trim();
        if (!/^var\(--icon(?:-[a-z]+)?\)$/.test(value) && !/%|^auto$/.test(value)) bad.push(`${relative(ROOT, file)}: ${m[1].trim()} ${d[1]}:${value}`);
      }
    }
  }
  assert.deepEqual(bad, [], 'đặt cỡ icon bằng var(--icon-xs|sm|sidebar|md|lg) hoặc var(--icon)');
});

// Bóng đổ từng viết tay ở 10 chỗ (sidebar, logo, header trang, nút…) và
// thời lượng chuyển động có sáu số .12/.14/.15/.16/.18/.2s cho cùng việc đổi
// màu khi rê chuột. Luật: box-shadow là token hoặc `inset` (vạch chỉ báo vẽ
// bằng bóng trong); thời lượng là --motion-fast/--motion/--motion-loading.
test('bóng đổ và chuyển động chỉ dùng token', () => {
  assert.equal(flat('--motion-fast'), '150ms');
  assert.equal(flat('--motion'), '200ms');
  assert.match(tokensSrc, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*:root\s*\{[^}]*--motion-fast:\s*0ms;[^}]*--motion:\s*0ms;/,
    'giảm chuyển động hạ cả hai bậc về 0');

  const bad = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/(?<![-\w])box-shadow\s*:\s*([^;}]+)/g)) {
      const layers = m[1].trim().split(/,(?![^(]*\))/).map((l) => l.trim());
      for (const layer of layers) {
        if (!/^(?:none|var\(--[a-z0-9-]+\)|inset\s.+)$/.test(layer)) bad.push(`${relative(ROOT, file)}: box-shadow:${layer}`);
      }
    }
    for (const m of source.matchAll(/(?<![-\w])(transition|animation)(?:-duration|-delay)?\s*:\s*([^;}]+)/g)) {
      for (const t of m[2].matchAll(/(?:^|[\s,])(\d*\.?\d+m?s)(?=[\s,]|$)/g)) bad.push(`${relative(ROOT, file)}: ${m[1]} ${t[1]}`);
    }
  }
  assert.deepEqual(bad, [], 'thêm bóng/thời lượng vào tokens.css theo vai trò, đừng viết tay tại trang');
});

// Bộ đếm trong tab và số thứ tự bước không phải badge trạng thái nên từng tự
// dựng ở mỗi trang: bộ đếm Tổng quan 20px/12px, Cấu hình tự co theo chữ
// 11px, và tab đang chọn đổi màu bộ đếm theo hai cách. Luật: `.count` và
// `.step-number` dựng ở app.css; trang chỉ được đổi màu nền số thứ tự bước.
test('bộ đếm và số thứ tự bước: hai kiểu dùng chung, một kích thước', () => {
  assert.equal(flat('--count-h'), '20px');
  assert.equal(flat('--step-number-size'), '28px');
  const app = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(app, /(?:^|\})\s*\.count\{[^}]*min-width:var\(--count-h\);height:var\(--count-h\)/);
  assert.match(app, /(?:^|\})\s*\.step-number\{[^}]*width:var\(--step-number-size\);height:var\(--step-number-size\)/);

  const SHAPE = /^(?:(?:min-|max-)?(?:width|height)|padding(?:-[a-z]+)?|font(?:-[a-z]+)?|line-height|border-radius|display)$/;
  const bad = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      const lasts = m[1].split(',').map((p) => p.trim().split(/\s*[>+~]\s*|\s+/).pop() || '');
      if (file.endsWith('app.css') && lasts.every((l) => /^\.(?:count|step-number)$/.test(l))) continue;
      const hit = lasts.find((l) => /\.(?:count|step-number)(?![\w-])/.test(l));
      if (hit) {
        for (const d of m[2].matchAll(/(?:^|;)\s*([a-z-]+)\s*:/g)) {
          if (SHAPE.test(d[1]) || (/count/.test(hit) && /^(?:background|color)$/.test(d[1]))) bad.push(`${relative(ROOT, file)}: ${m[1].trim()} đổi ${d[1]}`);
        }
      }
      // Số thứ tự bước hoặc bộ đếm tự dựng lại: khối tròn cố định cỡ 20/28px.
      if (/-(?:number|count)(?![\w-])/.test(m[1]) && !/\.(?:count|step-number)(?![\w-])/.test(m[1]) && /border-radius:var\(--radius-(?:full|pill)\)/.test(m[2])) {
        bad.push(`${relative(ROOT, file)}: ${m[1].trim()} tự dựng bộ đếm/số thứ tự`);
      }
    }
  }
  assert.deepEqual(bad, [], 'dùng .count / .step-number; trang chỉ đổi màu nền của .step-number');
});

// Lớp 4 "bí danh tạm" của tokens.css từng có 91 tên đồng nghĩa với 820 chỗ
// dùng, nên cùng một màu có ba bốn cách gọi: --panel là --surface, --muted là
// --text-tertiary, --teal là --accent, --space-md là --space-2-5. Lớp này đã
// xoá; 16 tên thực chất là vai trò riêng được chuyển lên lớp 2/3.
test('không còn lớp bí danh: tên đồng nghĩa cũ không được định nghĩa lại', () => {
  const RETIRED = `bg panel panel2 ink muted line line2 line-strong teal teal-deep tealink amber red
    section-head-bg section-head-border section-head-ink section-heading-weight card-head-border card-head-ink
    card-head-active panel-header-min-height subpanel-header-min-height panel-inline-padding modal-inline-padding
    surface-shadow surface-card-soft surface-soft surface-neutral table-head-letter-spacing table-header-height
    table-cell-block-padding table-cell-inline-padding text-body text-input text-subtle text-button-muted text-pill
    text-success text-info text-warning text-danger neutral-ink neutral-bg success-ink success-bg info-ink info-bg
    warning-ink warning-bg danger-ink danger-bg sidebar-active-icon sidebar-cloud-text button-height
    button-inline-padding sans mono gap-control gap-content gap-panel gap-group space-2xs space-xs space-sm space-md
    space-lg space-section space-panel space-xl space-modal radius-pill line-display line-heading line-compact line-body text-2xs`
    .split(/\s+/).filter(Boolean).map((n) => `--${n}`);
  assert.deepEqual(RETIRED.filter((n) => n in TOKEN), [], 'dùng token vai trò đã có thay vì khai lại tên đồng nghĩa');
  assert.doesNotMatch(tokensSrc, /LỚP 4/, 'không dựng lại lớp bí danh');
});

test('kho · bốn thẻ lọc tách trạng thái chọn, rê chuột và lấy nét', () => {
  const base = '.stock-summary>button';
  assert.equal(styleOf(base + ':hover .stat-card').background, 'var(--filter-hover-bg)');
  const selected = styleOf(base + '[aria-pressed=true] .stat-card');
  assert.equal(selected.background, 'var(--filter-selected-bg)');
  assert.equal(selected['box-shadow'], undefined, 'thẻ đã chọn giữ bóng mặc định của thẻ thống kê');
  assert.equal(styleOf(base + '[aria-pressed=true]:focus-visible')['outline-offset'], 'var(--focus-ring-offset-selected)');
  assert.notEqual(flat('--filter-hover-bg'), flat('--filter-selected-bg'));
});

test('quyền theo thẻ và quyền nghiệp vụ dùng ô chọn chuẩn, không có khung bao quanh', () => {
  const label = styleOf('.user-check');
  assert.equal(label.color, 'var(--text-primary)');
  assert.equal(label.border, undefined);
  assert.equal(label.background, undefined);
  assert.ok(contrastRatio(flat('--text-primary'), flat('--surface')) >= 4.5);
  const checkbox = styleOf('.user-check input');
  assert.equal(checkbox.width, 'var(--choice-control-size)');
  assert.equal(checkbox.height, 'var(--choice-control-size)');
  assert.equal(checkbox['accent-color'], 'var(--accent)');
});

test('vòng lấy nét trong bảng QC và cảnh báo lỗi theo đúng token kích thước', () => {
  for (const sel of ['.tree .tnode', '.qc-sheet th.qc-level-head']) {
    assert.equal(styleOf(sel + ':focus-visible')['outline-offset'], 'var(--focus-ring-offset-inset)');
  }
  for (const sel of [':is(input[type="checkbox"],input[type="radio"])[aria-invalid="true"]:not(:disabled)',
    ':is([role="group"],[role="radiogroup"])[aria-invalid="true"]']) {
    assert.equal(styleOf(sel).outline, 'var(--invalid-ring-width) solid var(--danger-accent)');
    assert.equal(styleOf(sel)['outline-offset'], 'var(--invalid-ring-offset)');
  }
  assert.equal(TOKEN['--invalid-ring-width'], 'var(--focus-ring-width)');
  assert.equal(TOKEN['--invalid-ring-offset'], 'var(--focus-ring-offset)');
});

test('Nạp lô CV IQC, Bias và ngân sách MU dùng cùng khung trượt bên phải, chỉ cuộn phần thân', () => {
  for (const file of ['CohortModal.tsx', 'BiasModal.tsx', 'MuModal.tsx']) {
    const modal = readFileSync(join(ROOT, 'renderer/pages/sigma', file), 'utf8');
    assert.match(modal, /<Modal\b[^>]*size="lg"[^>]*placement="right"[^>]*className="sg-data-drawer"/, file);
  }
  assert.equal(styleOf('.sg-data-drawer>.modal-b').flex, '1');
  assert.equal(styleOf('.sg-data-drawer>.modal-f').flex, 'none');
});

test('Bias từng vòng dùng chữ trung tính, cảnh báo nghiệp vụ vẫn có vùng riêng', () => {
  const modal = readFileSync(join(ROOT, 'renderer/pages/sigma/BiasModal.tsx'), 'utf8');
  assert.equal(styleOf('.sg-eqa-bias').color, 'var(--text-primary)');
  assert.doesNotMatch(modal, /Math\.abs\(bias\)\s*>\s*10/);
  assert.match(modal, /eqa\.mixedSigns/);
  assert.match(modal, /reviewSamples\.length/);
});

test('EQA tách nền chọn khỏi di chuột và dùng viền theo vai trò cho ô Z, ngày và bộ lọc', () => {
  const button = '.eqa-overview-summary button:enabled';
  assert.equal(styleOf(button + ':hover').background, 'var(--filter-hover-bg)');
  assert.equal(styleOf(button + '[aria-pressed=true]').background, 'var(--filter-selected-bg)');
  assert.equal(styleOf(button + '[aria-pressed=true]')['box-shadow'], undefined);
  assert.equal(styleOf('.eqa-overview-head button.eqa-accept-summary:enabled').background, 'var(--surface)');
  for (const [selector, token] of [
    ['.eqa-round .eqa-overview-summary button[aria-pressed=true]', '--filter-selected-mark'],
    ['.eqa-cal-day.is-selected', '--calendar-selected-mark'],
    ['.eqa-cell-button:enabled:hover', '--cell-hover-mark'],
    ['.eqa-cell-button:enabled[aria-pressed=true]', '--cell-selected-mark'],
  ]) assert.equal(styleOf(selector)['box-shadow'], 'var(' + token + ')');
});

test('Chú giải y=x và giới hạn Bland–Altman cùng nét đứt 5/4 trên màn hình và bản in', () => {
  const print = readFileSync(join(ROOT, 'renderer/print/reagent.css'), 'utf8');
  const chart = readFileSync(join(ROOT, 'renderer/components/ReagentChart.tsx'), 'utf8');
  assert.match(chart, /strokeDasharray="5 4"/);
  assert.match(chart, /value === result.md \? undefined : '5 4'/);
  const dash = 'repeating-linear-gradient(to right,currentColor 0 5px,transparent 5px 9px)';
  assert.equal(styleOf('.rc-chart-legend :is(.ideal,.limit)').background, dash);
  assert.ok(print.includes('.rc-chart-legend :is(.ideal,.limit){width:23px;background:' + dash));
  for (const [kind, token] of [['ideal', '--text-tertiary'], ['limit', '--chart-point-reject']]) {
    assert.equal(styleOf('.rc-chart-legend .' + kind).color, 'var(' + token + ')');
    assert.ok(print.includes('.' + kind + '{color:var(--report-chart-' + kind + ')}'));
  }
  for (const kind of ['reg', 'bias']) assert.doesNotMatch(styleOf('.rc-chart-legend .' + kind).background, /gradient/);
});

test('MU chưa đủ thành phần chỉ cảnh báo, vượt ngưỡng mới dùng màu lỗi', () => {
  assert.equal(styleOf('.sg-mu-incomplete').color, 'var(--warning-text)');
  assert.equal(styleOf('.sg-mu-within').color, 'var(--success-text)');
  assert.equal(styleOf('.sg-mu-over').color, 'var(--danger-text)');
});

test('Viền di chuột ô z có tương phản tối thiểu 3 trên cả nền cảnh báo và loại', () => {
  assert.equal(flat('--cell-hover-mark'), 'inset 0 0 0 1px var(--accent)');
  for (const bg of ['--warning-surface', '--danger-surface', '--table-row-hover-bg', '--table-row-selected-bg']) {
    assert.ok(contrastRatio('--accent', bg) >= 3);
  }
});

test('Ghi chú và chú thích hình trong PDF Westgard, nội kiểm và Sigma lấy màu chữ phụ của bảng màu in', () => {
  const page = readFileSync(join(ROOT, 'renderer/pages/WestgardPage.tsx'), 'utf8');
  const iqc = readFileSync(join(ROOT, 'renderer/lib/iqc-report.ts'), 'utf8');
  const chart = readFileSync(join(ROOT, 'renderer/print/qc-chart.css'), 'utf8');
  const sigma = readFileSync(join(ROOT, 'renderer/lib/sigma-print-report.ts'), 'utf8');
  for (const source of [page, iqc]) {
    assert.match(source, /import QC_CHART_CSS from '\.\.\/print\/qc-chart\.css\?raw'/);
    assert.match(source, /<style>[^<]*\$\{QC_CHART_CSS\}/);
  }
  assert.match(chart, /p\.note\{[^}]*color:var\(--report-muted-text\)/);
  assert.match(chart, /\.lj figcaption\{[^}]*color:var\(--report-muted-text\)/);
  assert.match(sigma, /\.note\{[^}]*color:var\(--report-muted-text\)/);
});

test('NCE dùng cùng tín hiệu cho điều kiện còn thiếu ở hai nơi, cả khi rê chuột và lấy nét', () => {
  for (const block of ['.nce-review-missing', '.nce-workflow-missing-list']) {
    const button = block + ' button';
    assert.equal(styleOf(button).color, 'var(--warning-text)');
    assert.equal(styleOf(button).background, 'var(--warning-surface)');
    assert.equal(styleOf(button + ':is(:hover,:focus-visible)').background, 'var(--warning-surface-hover)');
    assert.equal(styleOf(button + ':hover').filter, undefined);
  }
});

test('kho dùng cùng vai trò cho nhóm hạn và từng lô, tách thiếu hạn và hết tồn', async () => {
  const { expiryBands, lotExpiry } = await import('../renderer/pages/inventory/lot-expiry.ts');
  for (const [days, tag, role] of [[-1,'rej','danger'], [0,'warn','warning'], [30,'warn','warning'],
    [31,'info','info'], [90,'info','info'], [91,'ok','success']]) {
    const status = lotExpiry(1, true, days);
    assert.equal(status.tone, tag);
    if (status.key) assert.equal(expiryBands[status.key - 1].tone, role);
    const style = styleOf('.tag.' + tag);
    assert.equal(style.color, 'var(--' + role + '-text)');
    assert.equal(style.background, 'var(--' + role + '-surface)');
    assert.ok(contrastRatio('--' + role + '-text', '--' + role + '-surface') >= 4.5);
  }
  for (const tracked of [true, false]) assert.equal(lotExpiry(1, tracked, null).tone, 'none');
  assert.equal(lotExpiry(0, true, 31).tone, 'none');
});

test('mẫu PDF chỉ dùng màu từ bảng màu in, tiêu đề và chữ phụ đạt tương phản', async () => {
  const { REPORT_LAYOUT_COLOR: layout, REPORT_MUTED_TEXT: muted } = await import('../main/domain/report-palette.ts');
  for (const file of ['lib/print-document.ts', 'lib/iqc-report.ts', 'lib/monthly-review-print.ts', 'lib/sigma-print-report.ts',
    'pages/inventory/print.ts', 'print/reagent.css', 'print/eqa.css', 'print/qc-chart.css']) {
    const source = readFileSync(join(ROOT, 'renderer', file), 'utf8');
    assert.doesNotMatch(source, /(?:background|color|solid)[: ]+#[0-9a-f]{3,8}\b/i, file);
    for (const [, variable] of source.matchAll(/var\((--report-[\w-]+)\)/g)) {
      assert.ok((REPORT_PALETTE_CSS + REPORT_TYPOGRAPHY_CSS).includes(variable + ':'), file + ' thiếu ' + variable);
    }
    if (file === 'lib/monthly-review-print.ts') assert.match(source, /p\.meta\{color:var\(--report-muted-text\)/);
  }
  for (const text of [layout['body-text'], layout['heading-text'], muted]) {
    for (const bg of ['paper','table-head','table-group','table-stripe','table-key']) {
      assert.ok(contrastRatio(text, layout[bg]) >= 4.5, text + ' / ' + bg);
    }
  }
  assert.equal(layout['eqa-section'], flat('--surface-section-header'));
  assert.equal(layout['eqa-text'], flat('--text-primary'));
});

test('Cấu hình chung: giữ chỗ số đếm chưa nạp xong và ngày trong hồ sơ chuyển lô theo dd/mm/yyyy', () => {
  const page = readFileSync(join(ROOT, 'renderer/pages/ManagePage.tsx'), 'utf8');
  assert.match(page, /counts\[t\.id\] === undefined \? <small className="count is-pending" aria-hidden="true">/);
  assert.match(readFileSync(join(STYLE_DIR, 'pages/manage.css'), 'utf8'), /\.count\.is-pending\s*\{\s*visibility:\s*hidden/);
  const transitions = readFileSync(join(ROOT, 'renderer/pages/manage/TransitionsTab.tsx'), 'utf8');
  assert.match(transitions, /toLocaleTimeString\('vi-VN'.*vnDate\(isoLocalDate\(date\)\)/);
  assert.doesNotMatch(transitions, /toLocaleDateString/);
});
