// Gate của hệ thiết kế app (dựng lại 2026-09-18, xem docs/DESIGN-SYSTEM.md).
//
// Chia làm hai loại kiểm, đừng lẫn:
//   · HỢP ĐỒNG — hình dạng của hệ thống và tương phản màu. Đây là luật cứng,
//     sai là sai, không có baseline nào để nới.
//   · RATCHET  — số chỗ CSS trang còn viết giá trị thô thay vì token. Việc
//     chuyển 14 file làm theo từng đợt, nên ở đây chỉ chặn TĂNG. Sau mỗi đợt
//     dọn thì hạ baseline xuống, không bao giờ nâng lên.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
import { parse as parseCss } from 'postcss';
import { readEntryPageSources, readSigmaPageSources } from './helpers/page-source.mjs';
import { REPORT_TYPOGRAPHY_CSS } from '../main/domain/report-typography.ts';
import { REPORT_PALETTE_CSS } from '../main/domain/report-palette.ts';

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
const tokensSrc = readFileSync(TOKENS_FILE, 'utf8');
// Bỏ comment trước khi đếm: phần giải thích được phép nhắc lại một mã hex cũ
// để ghi lý do, đó là tài liệu chứ không phải giá trị đang có hiệu lực.
const pageSrc = PAGE_CSS.map((f) => readFileSync(f, 'utf8')).join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

// Bảng token = mọi khai báo trong khối :root (nhiều token nằm chung một dòng,
// nên không neo theo đầu dòng được).
const rootBlock = tokensSrc.slice(tokensSrc.indexOf(':root{'), tokensSrc.indexOf('*,*::before'));
const TOKEN = {};
for (const m of rootBlock.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) TOKEN[m[1]] = m[2].trim();
// Tên token khai trong Lớp 1 (primitive), tức trước dấu mốc "LỚP 2".
const LAYER1 = new Set([...rootBlock.slice(0, rootBlock.indexOf('LỚP 2')).replace(/\/\*[\s\S]*?\*\//g, '')
  .matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));

function flat(name, depth = 0) {
  if (depth > 8) return null;
  const v = TOKEN[name];
  if (v === undefined) return null;
  const m = v.match(/^var\((--[a-z0-9-]+)\)$/);
  return m ? flat(m[1], depth + 1) : v;
}

const FONT_SIZE_TOKENS = new Set([
  '--text-xs', '--text-sm', '--text-base', '--text-md',
  '--text-lg', '--text-xl', '--text-2xl',
  '--title-page', '--title-hero', '--title-panel', '--title-sub',
  '--title-card', '--title-overline',
  '--table-head-size', '--table-head-size-sm', '--table-body-size',
  '--button-font-size', '--sidebar-group-font-size',
]);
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
  // Lưới 4px + nửa bậc 2/6/10/14 cho mật độ dày. Không có số lẻ nào.
  const space = Object.entries(TOKEN)
    .filter(([k, v]) => /^--space-[0-9]/.test(k) && /px$/.test(v))
    .map(([, v]) => parseInt(v, 10));
  assert.ok(space.length >= 11, 'thiếu bậc trong thang khoảng cách');
  for (const v of space) assert.equal(v % 2, 0, `--space-* = ${v}px là số lẻ, không thuộc lưới`);
  assert.deepEqual(
    ['xs', 'sm', 'md', 'lg'].map((k) => TOKEN[`--radius-${k}`]),
    ['8px', '8px', '8px', '8px'],
  );
});

test('tiêu đề và header bảng đi theo thang, không tự đặt cỡ', () => {
  // Trước khi chuẩn hoá, cùng một cấp cấu trúc lại ra ba cỡ khác nhau tuỳ
  // trang: header khối con trong panel là 16px ở Sigma/So sánh hoá chất, 14px
  // ở Nhập QC/Cấu hình chung, 13px ở Cài đặt. Tiêu đề hộp thoại thì 20/16/16.
  assert.deepEqual(
    ['page', 'hero', 'panel', 'sub', 'card', 'overline'].map((k) => flat(`--title-${k}`)),
    ['24px', '24px', '16px', '14px', '13.5px', '13px'],
    'thang tiêu đề 6 cấp',
  );
  // Một hệ typography bảng; bảng gọn trong panel chỉ thu nhịp cao/đệm.
  assert.equal(flat('--table-head-size'), '13.5px');
  assert.equal(flat('--table-head-size-sm'), '13.5px');
  assert.equal(flat('--table-body-size'), '13.5px');
  assert.equal(flat('--text-base'), '14px');
  assert.equal(flat('--text-xs'), '13px');
  assert.equal(flat('--sidebar-group-font-size'), '11px');
  assert.equal(flat('--table-header-h'), '40px');
  assert.equal(flat('--table-header-h-sm'), '30px');
  assert.equal(flat('--table-radius'), '8px', 'bảng dữ liệu chỉ bo nhẹ 8px');
  assert.equal(flat('--table-head-tracking-sm'), flat('--table-head-tracking'),
    'bảng gọn không tự đổi typography so với bảng chính');
});

test('cỡ chữ trong stylesheet giao diện dùng đúng token đã định', () => {
  const bad = PAGE_CSS.flatMap((file) => invalidFontSizes(readFileSync(file, 'utf8'), file)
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

test('hai mật độ bảng không bị rule trang ghi đè ngược', () => {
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
  assert.match(sigma, /\.sg-design-table td\{[^}]*height:var\(--table-row-h\)[^}]*vertical-align:middle/);
  assert.match(sigma, /\.sg-level-matrix-head\{[^}]*min-height:var\(--table-header-h\)[^}]*font-size:var\(--table-head-size\)[^}]*letter-spacing:var\(--table-head-tracking\)/,
    'workspace kỳ dùng header dữ liệu chuẩn 40px/13.5px');
  assert.match(sigma, /\.sg-period-history-item\.is-selected\{[^}]*border-color:var\(--accent-border\)[^}]*border-left:3px solid var\(--accent\)[^}]*background:var\(--accent-surface\)[^}]*color:var\(--text-accent\);\}/,
    'kỳ đang chọn dùng vạch active teal 3px cùng viền và nền accent chung');
  assert.match(sigma, /\.sg-level-input-row input\.sg-number\{[^}]*height:var\(--control-h\)[^}]*font-size:var\(--text-base\)[^}]*font-weight:var\(--weight-normal\)/,
    'CV/Bias trong hàng dữ liệu Sigma dùng control 36px, cân với bảng đọc');
  assert.match(sigma, /\.sg-level-input-row \.btn\{height:var\(--control-h\);min-height:var\(--control-h\);\}/,
    'nút cạnh ô CV/Bias cùng dùng token hàng dữ liệu 36px');
  assert.match(sigma, /\.sg-period-history-list\{[^}]*grid-auto-rows:58px[^}]*max-height:244px[^}]*overflow-y:auto/,
    'lịch sử kỳ hiển thị tối đa bốn mục rồi cuộn nội bộ, không kéo dài panel');
  assert.doesNotMatch(readSigmaPageSources(), /Ngân sách MU/,
    'MU chỉ được đánh giá ở bảng chi tiết bên dưới, không lặp lại trong workspace Sigma');
  assert.doesNotMatch(readSigmaPageSources(), /<aside className="sg-period-history"/,
    'lịch sử kỳ không dùng thẻ aside vì selector sidebar toàn cục sẽ biến nó thành nền tối cao toàn viewport');
  // Cohort và cặp mẫu là bảng phụ: cùng chữ 13.5px/.02em, chỉ header 30px.
  for (const selector of ['\\.sg-cohort-table th']) {
    assert.match(sigma, new RegExp(`${selector}\\{[^}]*font-size:var\\(--table-head-size-sm\\)[^}]*letter-spacing:var\\(--table-head-tracking-sm\\)[^}]*height:var\\(--table-header-h-sm\\)`));
  }
  assert.match(sigma, /\.sg-eqa-table th\{[^}]*height:var\(--table-header-h\)[^}]*font-size:var\(--table-head-size\)[^}]*letter-spacing:var\(--table-head-tracking\)/);
  assert.match(sigma, /\.sg-eqa-del\{min-width:0;margin:0 auto;\}/);
  assert.match(sigma, /\.sg-eqa-table td input\[type=number\]\{[^}]*width:min\(100%,120px\)[^}]*height:var\(--control-h\)[^}]*margin:0 auto;/);
  assert.match(reagent, /\.rc-pair-head \{[^}]*min-height:\s*var\(--table-header-h-sm\)[^}]*font-size:\s*var\(--table-head-size-sm\)[^}]*letter-spacing:\s*var\(--table-head-tracking-sm\)/);
  const westgard = source('westgard.css');
  assert.match(
    westgard,
    /\.wg-guide th,\.wg-guide td\{[^}]*padding:var\(--table-cell-py\) var\(--table-cell-px-compact\)[^}]*font-size:var\(--table-body-size\)/,
    'bảng hướng dẫn Westgard dùng chiều cao hàng chuẩn: padding dọc 10px, ngang gọn 8px',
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

test('bộ chuyển cách xem lịch cao bằng select cùng hàng', () => {
  const eqa = readFileSync(join(STYLE_DIR, 'pages', 'eqa.css'), 'utf8');
  const schedule = readFileSync(join(ROOT, 'renderer', 'pages', 'eqa', 'EqaSchedule.tsx'), 'utf8');
  assert.match(schedule, /className="dayseg eqa-schedule-view"/);
  assert.match(eqa, /\.eqa-schedule-view\{height:var\(--control-h\);\}/,
    'bộ chuyển Lịch tháng/Danh sách phải cao 36px như các ô chọn dữ liệu');
  assert.match(eqa, /\.eqa-schedule-view button\{[^}]*align-self:stretch;[^}]*height:auto;[^}]*min-height:0;/,
    'hai nút phải lấp đầy khung 36px mà không cộng thêm chiều cao riêng');
});

test('nhãn đứng trên control dùng thang form chung', () => {
  const appCss = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  const reagent = readFileSync(join(STYLE_DIR, 'pages', 'reagent.css'), 'utf8');

  assert.match(appCss, /label\{[^}]*font-size:var\(--text-sm\)[^}]*color:var\(--text-secondary\)[^}]*font-weight:var\(--weight-semibold\);\}/,
    'nhãn field toàn app dùng token 13.5px/600/màu phụ');
  assert.match(reagent, /\.rc-field label\s*\{\s*display:\s*block;\s*margin:\s*0 0 var\(--field-label-gap\);\s*\}/,
    'nhãn field So sánh hoá chất dùng khoảng cách chuẩn');
  assert.doesNotMatch(reagent, /\.rc-field label,.rc-toolbar-selcol label\{[^}]*font-size/,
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

  assert.match(sigmaPage, /const testOptions = useMemo\(\(\) => tests\.map\(/,
    'tất cả xét nghiệm từ Cấu hình chung đều hiện trong Six Sigma');
  assert.doesNotMatch(sigmaPage, /SigmaTrackingModal|trackingPickerOpen|setTracking\(/,
    'không còn luồng thêm hoặc gỡ xét nghiệm riêng trong Six Sigma');
  assert.doesNotMatch(sigma, /\.sg-tracking-/,
    'không giữ CSS chết của hộp chọn theo dõi đã bỏ');
  assert.doesNotMatch(sigmaPage, /<label>Tên xét nghiệm<\/label>/,
    'tên xét nghiệm đã thể hiện ở selector, không lặp lại ở trường chỉ đọc');
  assert.match(sigma, /\.sg-setup-heading \+ \.sg-control-row,\.sg-setup-fields\{display:grid;grid-template-columns:minmax\(0,1\.4fr\) minmax\(0,\.4fr\) minmax\(0,\.6fr\);/,
    'hai hàng thiết lập Sigma dùng chung lưới, ô đơn vị nhỏ hơn ô thiết bị');
  assert.match(sigma, /\.sg-setup-fields \.sg-tea-source\{grid-column:1;\}/);
  assert.match(sigma, /\.sg-setup-fields \.sg-tea-input\{grid-column:2 \/ span 2;\}/);
  assert.match(sigmaPage, /<div className="field sg-unit-field"><label htmlFor="sg-unit">Đơn vị<\/label>/,
    'đơn vị nằm trong hàng nhận diện xét nghiệm');
  assert.match(sigmaPage, /const sigmaTestLabel = \(item: typeof tests\[number\]\) => \{[\s\S]*?item\.instrument_id[\s\S]*?`\$\{item\.name\} — \$\{machine\}`/,
    'lựa chọn Sigma nêu cả máy khi một xét nghiệm có nhiều cấu hình máy');
  // 2026-11-06: bỏ ô tìm nhanh ở header; chọn xét nghiệm bằng `select` của hệ thống như Westgard.
  assert.doesNotMatch(sigmaPage, /Tìm nhanh xét nghiệm/, 'không còn ô tìm nhanh riêng');
  assert.doesNotMatch(sigma, /\.sg-setup-search/, 'không còn CSS của ô tìm nhanh');
});

test('thao tác xoá kỳ dùng RowActionButton chung', () => {
  const sigmaPage = readSigmaPageSources();
  assert.match(
    sigmaPage,
    /<RowActionButton kind="delete" label=\{`Xoá kỳ \$\{vnPeriod\(displayPeriod\.period\)\}`\} onClick=\{\(\) => removePeriodRow\(displayPeriod\)\} \/>/,
    'Xoá kỳ là thao tác của workspace, không dùng nút danger có chữ riêng',
  );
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
  const app = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const shell = readFileSync(join(ROOT, 'renderer/components/AppShell.tsx'), 'utf8');
  // Rule thu gọn phải đủ độ đặc hiệu để thắng `.app-shell:not(.nav-collapsed)` của ngưỡng 1280px.
  assert.match(app, /@media\(max-width:1050px\)\{\.app-shell:not\(\.nav-collapsed\)\{grid-template-columns:var\(--sidebar-collapsed-width\)/,
    'ngưỡng 1050px phải thật sự thu cột sidebar về bề rộng thu gọn');
  assert.match(app, /@media\(max-width:1050px\)\{[^@]*\.nav-label[^{]*\{display:none;/, 'ngưỡng 1050px ẩn nhãn điều hướng');
  assert.match(shell, /NAV_ICON_ONLY_QUERY = '\(max-width: 1050px\)'/, 'AppShell theo dõi đúng ngưỡng CSS ẩn nhãn');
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
  assert.match(page, /key=\{`note:\$\{testId\}:\$\{date\}:\$\{dayNote\}`\}/,
    'textarea ghi chú phải remount khi dữ liệu nguồn đổi, tránh ghi đè ghi chú mới');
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
  // Màu Sigma và độ rộng người dùng kéo được đặt inline từ renderer.
  const RUNTIME = new Set(['--sg-color', '--eqa-evidence-width']);
  // Token bản in được khai trong CSS độc lập, không đưa vào cascade giao diện.
  const printTokens = new Set([...(REPORT_TYPOGRAPHY_CSS + REPORT_PALETTE_CSS).matchAll(/(--report-[a-z-]+)\s*:/g)].map((match) => match[1]));
  const missing = new Set();
  // Cả style inline trong TSX: `var(--type-body)` ở Westgard từng trỏ vào
  // token đã xoá mà không test nào thấy, vì luật này chỉ đọc CSS.
  const codeFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? codeFiles(path) : /\.tsx?$/.test(entry.name) ? [path] : [];
  });
  for (const file of [...ALL, ...cssFiles(join(ROOT, 'renderer/print')), ...codeFiles(join(ROOT, 'renderer'))]) {
    for (const m of readFileSync(file, 'utf8').matchAll(/var\((--[a-z0-9-]+)/g)) {
      if (!(m[1] in TOKEN) && !RUNTIME.has(m[1]) && !(!ALL.includes(file) && printTokens.has(m[1]))) missing.add(`${relative(ROOT, file)}: ${m[1]}`);
    }
  }
  assert.deepEqual([...missing], [], 'var() trỏ vào token không tồn tại — trình duyệt bỏ qua cả khai báo');
  for (const name of Object.keys(TOKEN)) {
    assert.ok(flat(name) !== null, `${name} tham chiếu vòng hoặc trỏ vào khoảng không`);
  }
});

test('mọi cặp màu chữ/nền đạt WCAG AA', () => {
  const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => {
    const x = lum(flat(a) ?? a); const y = lum(flat(b) ?? b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const fails = [];
  const need = (fg, bg, min) => {
    const v = ratio(fg, bg);
    if (v < min) fails.push(`${fg} trên ${bg} = ${v.toFixed(2)} (cần ${min})`);
  };
  // Chữ trên mọi bề mặt sáng mà nó thực sự nằm lên.
  const lightSurfaces = ['--surface', '--surface-page', '--surface-subtle', '--surface-section-header', '--surface-sunken'];
  for (const bg of lightSurfaces) {
    for (const fg of ['--text-primary', '--text-secondary', '--text-tertiary', '--text-placeholder', '--accent-text']) need(fg, bg, 4.5);
    need('--text-disabled', bg, 3);
  }
  // Chữ trắng trên nền hành động. Nút huỷ tô bằng --danger-text (xem
  // app.css `.btn.danger`), KHÔNG phải --danger-accent — accent chỉ là thanh
  // màu và biểu tượng, thuộc nhóm phi văn bản ngưỡng 3:1 ở dưới.
  for (const bg of ['--accent', '--accent-hover', '--danger-text']) need('--on-accent', bg, 4.5);
  // Chip trạng thái: chữ trên nền chip VÀ trên panel trắng (chip có thể không nền).
  for (const k of ['success', 'info', 'warning', 'danger', 'neutral']) {
    need(`--${k}-text`, `--${k}-surface`, 4.5);
    need(`--${k}-text`, '--surface', 4.5);
    need(`--${k}-accent`, '--surface', 3); // thanh accent là thông tin phi văn bản
  }
  // Dấu hiệu lấy nét và báo lỗi phải rõ cả trên nền có màu trạng thái.
  for (const bg of [...lightSurfaces, '--accent-surface', '--warning-surface', '--danger-surface']) {
    need('--border-strong', bg, 3);
    need('--focus-ring', bg, 3);
    need('--danger-accent', bg, 3);
  }
  // Sidebar là bề mặt tối, hệ màu riêng.
  for (const fg of ['--sidebar-text', '--sidebar-text-muted', '--sidebar-icon']) need(fg, '--sidebar-bg', 4.5);
  need('--sidebar-active-accent', '--sidebar-bg', 3);
  need('--sidebar-active-ink', '--sidebar-active-bg', 4.5);
  // Vòng focus trên nền tối: sidebar và nút phân đoạn đang chọn.
  for (const bg of ['--sidebar-bg', '--sidebar-active-bg', '--surface-inverse-soft']) need('--focus-ring-on-dark', bg, 3);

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
  need(chartText, '--surface', 4.5);
  need(chartText, bands[0], 4.5);

  assert.deepEqual(fails, [],
    'các cặp màu chức năng phải đạt ngưỡng tương phản tương ứng');
});

test('chữ gợi ý và nhãn Sigma giữ màu đủ đậm khi hiển thị', () => {
  const appCss = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  assert.match(appCss, /input::placeholder,textarea::placeholder\{color:var\(--text-placeholder\);opacity:1;\}/);
  assert.equal(TOKEN['--control-border'], 'var(--surface-border)', 'viền ô nhập trong biểu mẫu và bảng cùng màu với viền khung');
  for (const selector of [/\),select/, /textarea/, /\.datebox/]) {
    assert.match(appCss, new RegExp(selector.source + '\\{[^}]*border:1px solid var\\(--control-border\\);'));
  }
  const sigmaCss = readFileSync(join(STYLE_DIR, 'pages/sigma.css'), 'utf8');
  assert.match(sigmaCss, /\.sgbig\{color:var\(--on-accent\);/);
  assert.doesNotMatch(sigmaCss, /\.sgbig(?: \.(?:lab|sub))?\{[^}]*opacity\s*:/);
});

test('chỉ dùng độ đậm có file font thật', () => {
  const faces = new Set([...tokensSrc.matchAll(/@font-face\{[^}]*font-weight:(\d+)/g)].map((m) => m[1]));
  assert.deepEqual([...faces].sort(), ['400', '500', '600', '700'],
    'danh sách @font-face đã đổi — cập nhật kỳ vọng của test này');
  const offenders = [];
  for (const file of ALL) {
    const source = readFileSync(file, 'utf8').replace(/@font-face\{[^}]*\}/g, '');
    for (const m of source.matchAll(/font-weight:\s*(\d+)/g)) {
      if (!faces.has(m[1])) offenders.push(`${relative(ROOT, file)}: font-weight:${m[1]}`);
    }
  }
  for (const m of readFileSync(join(ROOT, 'renderer/components/SigmaCharts.tsx'), 'utf8').matchAll(/fontWeight="(\d+)"/g)) {
    if (!faces.has(m[1])) offenders.push(`SigmaCharts.tsx: fontWeight="${m[1]}"`);
  }
  assert.deepEqual(offenders, [], 'độ đậm không có file font — trình duyệt làm tròn về face gần nhất');
});

test('CSS trang không được đụng thẳng vào lớp primitive', () => {
  // Primitive là nguyên liệu của tokens.css. Trang dùng chúng nghĩa là đang
  // tự quyết "màu gì" thay vì "dùng để làm gì" — đúng thứ làm UI trôi.
  // Primitive xác định theo VỊ TRÍ (mọi token khai trong Lớp 1), không theo
  // tên: trước 04/12/2026 luật chỉ bắt `gray|teal|…-<số>` nên `--ink-*`,
  // `--dark-*`, `--canvas`, `--auth-overlay-*` lọt qua. Các thang chữ/khoảng
  // cách/bo góc nằm ở Lớp 1 nhưng được phép dùng trực tiếp.
  const SCALE = /^--(?:text|weight|leading|space|radius|font)-/;
  const primitives = Object.keys(TOKEN).filter((name) => LAYER1.has(name) && !SCALE.test(name));
  assert.ok(primitives.includes('--teal-500') && primitives.includes('--ink-body'), 'đọc được danh sách primitive màu');
  const hits = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/var\((--[a-z0-9-]+)[),]/g)) {
      if (primitives.includes(m[1])) hits.push(`${relative(ROOT, file)}: ${m[1]}`);
    }
  }
  assert.deepEqual(hits, [], 'dùng token vai trò ở Lớp 2 thay vì bậc màu thô');
});

// Lớp 2/3 là vai trò: màu có độ đục viết bằng color-mix() trên primitive, không
// tự viết hex/rgba(). Trước 04/12/2026 có 18 token như vậy, trong đó
// `--accent-control-*` dùng mã teal cũ và bóng đổ dùng 5 sắc mực khác nhau.
test('lớp vai trò và component không viết màu thô', () => {
  const roleBlock = rootBlock.slice(rootBlock.indexOf('LỚP 2')).replace(/\/\*[\s\S]*?\*\//g, '');
  const raw = [...roleBlock.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)]
    .filter(([, , value]) => /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/.test(value)).map(([, name]) => name);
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

test('mọi padding/margin/gap đều nằm trên thang khoảng cách', () => {
  // Thang: 0/2/4/6/8/10/12/14 rồi mọi bội số của 4 — đúng thang Tailwind
  // (bội số 4 cộng nửa bậc ở đầu nhỏ). Định vị (top/left/right/bottom/inset)
  // KHÔNG thuộc luật này: phần lớn là bù quang học 1px quanh đường viền.
  const allowed = new Set([0, 2, 4, 6, 8, 10, 12, 14]);
  for (let n = 16; n <= 400; n += 4) allowed.add(n);
  const prop = /(?<![-\w])((?:padding|margin|gap|row-gap|column-gap)(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?)\s*:\s*([^;}]+)/g;
  const bad = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(prop)) {
      for (const v of m[2].matchAll(/\b(\d+)px\b/g)) {
        if (!allowed.has(Number(v[1]))) bad.push(`${relative(ROOT, file)}: ${m[1]}: ${v[1]}px`);
      }
    }
  }
  assert.deepEqual(bad, [], 'làm tròn về bậc gần nhất của thang, đừng thêm giá trị mới');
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
      // Ô nhập bên trong .datebox cố ý không vẽ vòng, vì
      // chính khung .datebox nhận vòng focus — nếu không sẽ có hai vòng lồng.
      if (sel.includes('.datebox input.date-text')) continue;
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
    /\.btn\.danger:hover:not\(:disabled\)\{background:var\(--danger-text\);box-shadow:var\(--shadow-button-hover-danger\)/,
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

/* ─────────────────── KHÔNG CÒN RATCHET NÀO ───────────────────
   Các giá trị thô dưới đây đã được dọn hết. Cỡ chữ có phép kiểm riêng đọc
   đầy đủ giá trị khai báo, kể cả hàm CSS. */
test('CSS trang không còn giá trị thô nào', () => {
  const found = {
    'màu hex': [...pageSrc.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]),
    'màu hàm': [...pageSrc.matchAll(/\b(?:rgba?|hsla?)\(/g)].map((m) => m[0]),
    '`!important`': [...pageSrc.matchAll(/!important\b/g)].map((m) => m[0]),
    // Dãn dòng tính bằng px được phép: đó là thủ thuật căn giữa theo chiều dọc
    // trong control cao cố định, không phải nhịp chữ.
    'dãn dòng': [...pageSrc.matchAll(/line-height:\s*[0-9.]+\s*[;}]/g)].map((m) => m[0]),
    'bo góc': [...pageSrc.matchAll(/border-radius:\s*[0-9]+px/g)].map((m) => m[0]),
  };
  const bad = Object.entries(found).filter(([, v]) => v.length)
    .map(([k, v]) => `${k}: ${v.length} chỗ — ${[...new Set(v)].slice(0, 6).join(', ')}`);
  assert.deepEqual(bad, [], 'dùng token trong tokens.css, đừng viết thẳng giá trị');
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
// đúng bằng token. L-J/CUSUM và So sánh hoá chất không tự viết mã màu nào
// ngoài màu trắng — trước 04/12/2026 màu đỏ "loại bỏ" có ba mã khác nhau.
test('màu biểu đồ trùng token, biểu đồ không tự viết mã màu', () => {
  const chartColors = readFileSync(join(ROOT, 'renderer', 'lib', 'chart-colors.ts'), 'utf8');
  const pairs = [...chartColors.matchAll(/\/\*\*\s*Trùng `(--[a-z0-9-]+)`[^*]*\*\/\s*export const (CHART_[A-Z_]+) = '(#[0-9a-f]{6})'/g)];
  assert.ok(pairs.length >= 15, 'đọc được bảng màu biểu đồ kèm token');
  for (const [, token, name, value] of pairs) assert.equal(value, flat(token), `${name} phải trùng ${token}`);
  const constants = [...chartColors.matchAll(/export const (CHART_[A-Z_]+) = '#/g)].map((m) => m[1]);
  assert.deepEqual(constants.filter((name) => !pairs.some(([, , n]) => n === name)), [], 'mỗi màu biểu đồ phải ghi token nó trùng');
  for (const name of ['QcChart.tsx', 'ReagentChart.tsx']) {
    const source = readFileSync(join(ROOT, 'renderer', 'components', name), 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
    const raw = [...source.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]).filter((hex) => !/^#f{3}(?:f{3})?$/i.test(hex));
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
  const HEADERS = {
    'app.css': ['.panel>.panel-head:first-child'], 'pages/dashboard.css': ['.dash-test-toolbar'],
    'pages/entry.css': ['.qc-sheet-heading', '.lj-toolbar', '.entry-secondary-summary'],
    'pages/sigma.css': ['.sg-setup-heading', '.sg-data-head', '.sg-collapse-summary'],
  };
  for (const [file, selectors] of Object.entries(HEADERS)) {
    const css = readFileSync(join(STYLE_DIR, file), 'utf8');
    for (const selector of selectors) {
      // Lấy khối khai báo của rule mở đầu dòng bằng selector đó.
      const at = css.search(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&')}[,{]`));
      assert.ok(at >= 0, `${file} có ${selector}`);
      const block = css.slice(at, css.indexOf('}', at));
      assert.match(block, /padding:var\(--space-[0-9-]+\) var\(--panel-header-px\);/, `${file} ${selector}`);
    }
  }
});

// U11: padding/margin/gap có giá trị đúng một bậc của thang `--space-*` phải
// dùng token (trước đây ~530 chỗ viết thẳng px). Giá trị lẻ ngoài thang (1px,
// 3px, 5px…) chưa ép: đó là căn chỉnh quang học, không phải nhịp khoảng cách.
test('khoảng cách trùng thang --space-* viết bằng token', () => {
  const SCALE = new Set([2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32]);
  const PROP = /(?:^|[{;\s])((?:padding|margin|gap|row-gap|column-gap)(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?)\s*:\s*([^;{}]+)/g;
  const found = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(PROP)) {
      for (const px of m[2].matchAll(/(?:^|[\s(,])(\d+)px(?![\w-])/g)) {
        if (SCALE.has(Number(px[1]))) found.push(`${relative(STYLE_DIR, file)}: ${m[1]}:${m[2].trim()}`);
      }
    }
  }
  assert.deepEqual(found, [], 'dùng var(--space-*) thay cho px');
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

// Chiều cao control và hàng bảng đi theo hai thang ba bậc. Trước 2026-09-24
// không luật nào kiểm `height`, nên CSS trang tự đặt 22/26/38/46/48/50/52/54px
// cho nút, hàng và đầu thẻ, và `tbody tr{min-height}` toàn cục không có tác
// dụng (trình duyệt bỏ qua min-height trên <tr>) mà không ai biết.
test('chiều cao control và hàng bảng nằm trên thang, không tự đặt số', () => {
  assert.equal(flat('--table-row-h-compact'), '36px');
  assert.equal(flat('--table-row-h'), '44px');
  assert.equal(TOKEN['--table-row-h-input'], 'calc(var(--control-h) + var(--space-4))',
    'hàng có ô nhập = control chuẩn + 8px đệm mỗi bên');

  const app = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(app, /(?:^|\})\s*tbody tr\{height:var\(--table-row-h\);/,
    'hàng chuẩn đặt bằng `height` (tối thiểu với <tr>), không phải `min-height`');

  const rules = [];
  for (const file of PAGE_CSS) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) rules.push({ file, selector: m[1].trim().replace(/\s+/g, ' '), body: m[2] });
  }

  // Header gọn phải đi với hàng gọn, không ghép header 30px với hàng 44px.
  const unpaired = [];
  for (const { selector, body } of rules) {
    if (!/height:var\(--table-header-h-sm\)/.test(body)) continue;
    const table = selector.match(/^(.+?) th$/)?.[1];
    if (table && !rules.some((r) => r.selector === `${table} tbody tr` && /height:var\(--table-row-h-compact\)/.test(r.body))) unpaired.push(table);
  }
  assert.deepEqual(unpaired, [], 'bảng dùng header gọn phải khai `tbody tr{height:var(--table-row-h-compact)}`');

  // Khoảng 20–56px là cỡ của control, hàng và đầu thẻ: phải dùng token. Ngoại
  // lệ chỉ dành cho thứ không phải control — icon, logo, badge/pill — và phải
  // ghi lý do tại đây.
  const EXEMPT = {
    '.confirm-modal-icon': 'icon cảnh báo của hộp xác nhận',
    '.auth-head .brand-mark': 'logo đơn vị ở màn đăng nhập',
  };
  const raw = [];
  for (const { file, selector, body } of rules) {
    if (EXEMPT[selector]) continue;
    for (const d of body.matchAll(/(?:^|;)\s*((?:min-|max-)?height)\s*:\s*(\d+)px/g)) {
      const px = Number(d[2]);
      if (px >= 20 && px <= 56) raw.push(`${relative(ROOT, file)}: ${selector} ${d[1]}:${px}px`);
    }
  }
  assert.deepEqual(raw, [], 'dùng --control-h-sm/-compact/--control-h, --table-row-h-compact/--table-row-h/-input hoặc --panel-header-h');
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
            if (d[2].trim() !== 'var(--field-gap)') bad.push(`${relative(ROOT, file)}: ${part} ${d[1]}:${d[2].trim()}`);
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
  assert.deepEqual(bad, [], 'khối chứa field dùng gap:var(--field-gap); nhãn field không có margin-top');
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
test('cỡ icon: năm bậc theo khung chứa, không số thô', () => {
  assert.deepEqual(['xs', 'sm', '', 'md', 'lg'].map((k) => flat(`--icon${k ? `-${k}` : ''}`)),
    ['10px', '14px', '16px', '20px', '24px']);
  const appCss = readFileSync(join(STYLE_DIR, 'app.css'), 'utf8');
  assert.match(appCss, /nav \.ic svg\{width:var\(--icon\);height:var\(--icon\);\}/,
    'biểu tượng thanh điều hướng dùng cỡ chung 16 px');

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
  assert.deepEqual(bad, [], 'đặt cỡ icon bằng var(--icon-xs|sm|md|lg) hoặc var(--icon)');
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
