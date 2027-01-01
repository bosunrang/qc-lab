// CSS nguồn phải tham chiếu đúng tên token. Electron đối chiếu giá trị đã tính
// trên cùng nhóm phần tử, có tách các biến thể và trạng thái tương tác.
function role(selectors, tokens, rendered = selectors.join(', ')) {
  return { selectors, tokens, rendered };
}
const type = (size, weight) => ({ 'font-size': size, 'font-weight': weight });
const colors = (color, background) => ({ color, 'background-color': background });
const panel = type('--title-panel', '--title-panel-weight');
const sub = type('--title-sub', '--title-sub-weight');
const card = type('--title-card', '--title-card-weight');
const caption = { ...type('--text-xs', '--weight-medium'), color: '--text-tertiary' };
const field = colors('--text-primary', '--surface');
const badge = type('--text-xs', '--weight-bold');
const cell = type('--table-body-size', '--table-body-weight');
const emphasis = type('--table-body-size', '--table-emphasis-weight');
const note = type('--table-note-size', '--table-note-weight');
const primary = colors('--on-accent', '--accent');
export const gridHeaders = ['.target-head', '.assay-rule-head', '.rc-pair-head', '.eqa-cal-head'];
export const column = { ...type('--table-head-size', '--table-head-weight'), ...colors('--table-head-ink', '--table-head-bg') };

// Thanh có khung riêng, tách khỏi bảng hoặc khung dữ liệu bên dưới.
export const standaloneToolbars = ['.users-toolbar', '.eqa-scope-controls', '.config-shell-tabs'];

// Bộ lọc và thao tác nằm dưới tiêu đề dùng nền nội dung, kể cả khi có cùng chiều cao với thanh tiêu đề.
export const panelContentSurfaces = {
  'Tổng quan': ['.dash-device'],
  'Nhập QC & Biểu đồ': ['.tree-tools'],
  'So sánh hoá chất': ['.rc-info-grid', '.rc-pair-wrap'],
  'Khắc phục sự cố': ['.nce-list-tools'],
  'Báo cáo & Biểu mẫu': ['.report-export-bar', '.monthly-review-controls', '.report-lock-controls'],
};

// Mốc đo từ mép dưới tiêu đề đến khối đầu tiên. Với phần đệm trong,
// đo tới nhãn hoặc phần tử con để bắt cả khoảng hở do lớp bọc tạo ra.
export const panelSpacing = [
  ['.rc-info-grid', '--panel-content-gap', '.rc-name-line'],
  ['.rc-pair-panel>.rc-pair-wrap', '--space-0'],
  ['.rc-stats-panel>.rc-stats-content', '--panel-content-gap', '.rc-stat-kpis'],
  ['.rc-crit-panel>.rc-criteria-content', '--panel-content-gap'],
  ['.report-panel-body', '--panel-padding', ':scope > :first-child'],
  ['.dash-list', '--panel-content-gap'],
  ['.settings-admin-panel > .alert', '--panel-content-gap'],
  ['.wg-test-picker', '--panel-content-gap'],
  ['.wg-table-filter + .chart-scroll', '--panel-content-gap', '.wg-point-grid'],
  ['.sg-chart-grid', '--panel-content-gap'],
  ['.settings-unit-fields', '--panel-content-gap'],
  ['.settings-profile-grid > .panel > .grid2', '--panel-content-gap'],
  ['.firebase-body', '--panel-content-gap'],
  ['.lis-gateway-body', '--panel-content-gap'],
  ['.admin-tools', '--panel-content-gap'],
  ['.settings-nce-note', '--panel-content-gap'],
  ['.nce-section-body', '--panel-content-gap', ':scope > :first-child'],
  ['.eqa-report-editor-body', '--panel-padding', ':scope > :first-child'],
  ['.eqa-assay-search', '--panel-header-py', ':scope > input[type="search"]'],
  ['.eqa-detail .panel-head+.eqa-note', '--panel-content-gap'],
  ['.panel-head+.eqa-section-body', '--panel-content-gap', ':scope > :first-child'],
];

// Tiêu đề nằm ngoài khung viền, thẳng mép với bảng hoặc khối tóm tắt.
export const standaloneTableHeadings = [
  '.qc-voided-box h4', '.range-comparison-head', '.eqa-import-block h3',
  '.modal-b>h4:has(+ table,+ .empty-notice)',
];

// Bảng đặt đệm ở từng ô. Các lưới đặt đệm ở hàng bao ngoài.
// Cách căn dọc phụ thuộc nội dung từng cột và không thuộc quy tắc kích thước.
const cellPadding = {
  'padding-left': '--table-cell-px', 'padding-right': '--table-cell-px',
  'padding-top': '--table-cell-py', 'padding-bottom': '--table-cell-py',
};
export const dataMetrics = [
  role(['td'], cellPadding, 'tbody > tr > :is(td, th):not(.wg-table-empty)'),
  role(['.target-row', '.rc-pair-row', '.assay-rule-row'], cellPadding),
  role(['.qc-sheet input.qc-inline-input'], { height: '--control-h' }),
  role(['.btn.sm'], { height: '--control-h-compact' }, 'tbody .btn.sm'),
  role(['.row-action'], { width: '--control-h-compact', height: '--control-h-compact' },
    'tbody .row-action, .row-action.is-danger'),
];

// Dùng chung khi kiểm tra khai báo CSS và khi đo trên Electron. Chỉ so sánh
// chiều cao tối thiểu vì nhãn dài và bộ lọc có thể chiếm nhiều dòng.
function header(selectors, height, inset, rendered, py = '--panel-header-py') {
  return role(selectors, {
    'min-height': height, 'padding-left': inset, 'padding-right': inset,
    'padding-top': py, 'padding-bottom': py,
  }, rendered);
}

export const headerMetrics = [
  header(['.panel>h2.panel-title:first-child', '.panel>h3:has(.wg-level-title)',
    '.sg-setup-heading', '.sg-collapse-summary', '.report-template-summary'],
    '--panel-header-h', '--panel-header-px'),
  header(['.entry-secondary-summary'], '--panel-header-h', '--panel-header-px', '.entry-secondary-summary:not(:has(.dayseg))'),
  header(['.range-summary-header:has(.dayseg)'], '--toolbar-h', '--panel-header-px'),
  header(['.entry-tree-head'], '--subpanel-header-h', '--subpanel-header-px', undefined, '--space-1-5'),
  header(['.panel>.panel-head:first-child'], '--panel-header-h', '--panel-header-px',
    '.panel>.panel-head:first-child:not(:has(input,select,button,.btn),.nce-capa-workflow *,.eqa-schedule-rail *)'),
  header(['.eqa-schedule-rail>.panel-head:first-child'], '--toolbar-h', '--panel-header-px'),
  header(['.panel>.panel-head:first-child:has(input,select,button,.btn)'], '--toolbar-h', '--panel-header-px',
    '.panel>.panel-head:first-child:has(input,select,button,.btn):not(.nce-capa-workflow *)'),
  header(['.nce-capa-workflow .panel>.panel-head:first-child'], '--subpanel-header-h', '--subpanel-header-px'),
  role(['.nce-workbar'], { 'min-height': '--toolbar-h', 'padding-left': '--panel-header-px', 'padding-right': '--panel-header-px' }),
  header(['.rcfg-toolbar'], '--toolbar-h', '--panel-header-px', '.rcfg-toolbar:not(.stock-item-detail *)'),
  header(['.lj-toolbar', '.wg-lj-heading', '.wg-cusum-heading', '.sg-data-head', '.audit-log-head',
    '.users-toolbar', '.target-selector', '.target-level-toolbar'],
    '--toolbar-h', '--panel-header-px'),
  role(['.eqa-scope-controls'], {
    'min-height': '--toolbar-h', 'padding-left': '--panel-header-px', 'padding-right': '--panel-header-px',
    'padding-top': '--panel-header-py', 'padding-bottom': '--panel-content-gap',
  }),
  header(['.qc-sheet-heading'], '--toolbar-h', '--panel-header-px', '.qc-sheet-heading:not(.tree-collapsed *)'),
  header(['.lot-panel-head'], '--toolbar-h', '--split-header-px'),
  header(['.history-detail-heading', '.qc-table-card h4', '.lj-mini-h', '.sg-chart-box>h3', '.rc-stat-section h4',
    '.assay-card-head', '.assay-advanced summary'],
    '--subpanel-header-h', '--subpanel-header-px'),
  header(standaloneTableHeadings, '--subpanel-header-h', '--standalone-heading-px'),
  header(['.stock-item-detail .rcfg-toolbar'], '--subpanel-header-h', '--subpanel-header-px',
    '.stock-item-detail .rcfg-toolbar:not(.stock-item-recent *)'),
  header(['.history-points-toolbar', '.stock-item-recent .rcfg-toolbar'],
    '--toolbar-h', '--subpanel-header-px'),
  header(['.modal-h'], '--modal-header-h', '--modal-padding', undefined, '--modal-header-py'),
  role(['.panel-head', '.rcfg-toolbar', '.lot-panel-head', '.target-selector', '.lj-toolbar', '.lj-filter',
    '.wg-lj-heading', '.wg-date-filter', '.audit-log-head', '.sg-data-head', '.eqa-scope-controls',
    '.users-toolbar', '.history-points-toolbar', '.target-level-toolbar', '.rc-header-actions'],
    { gap: '--toolbar-gap' }, ':is(.panel-head:not(.rc-assessment .panel-head), .rcfg-toolbar, .lot-panel-head, .target-selector, .lj-toolbar, .lj-filter, .wg-lj-heading, .wg-date-filter, .audit-log-head, .sg-data-head, .eqa-scope-controls, .users-toolbar, .history-points-toolbar, .target-level-toolbar, .rc-header-actions)'),
  role(['.rc-assessment .panel-head'], { gap: '--space-2' }),
  role(['th'], { 'padding-left': '--table-cell-px', 'padding-right': '--table-cell-px' }, 'thead th'),
  role(gridHeaders, { 'min-height': '--table-header-h' }),
];

export const roles = [
  role(['body'], { ...type('--text-base', '--weight-normal'), ...colors('--text-primary', '--surface-page') }),
  role(['.head h1'], { ...type('--title-page', '--title-page-weight'), color: '--text-primary' }),
  role(['.nav-group'], { ...type('--sidebar-group-font-size', '--weight-medium'), color: '--sidebar-group-text' }),
  role(['.sidebar-runtime-copy span'], { ...type('--sidebar-group-font-size', '--weight-medium'), color: '--sidebar-text-muted' }),
  role(['#primary-navigation a.active'], { 'font-weight': '--weight-semibold', ...colors('--sidebar-active-ink', '--sidebar-active-bg') }),
  role(['.config-shell-tabs button>b'], type('--text-sm', '--weight-bold')),
  role(['.config-shell-tabs button.on'], colors('--text-accent', '--accent-surface')),
  role(['.head p', '.hint', '.meta'], caption, '.head p, .hint:not(td,td *), .meta:not(.shift-item:is(.warn,.rej) .meta)'),

  role(['.head'], { 'background-color': '--surface-page-header' }),
  role(['.modal'], { 'background-color': '--surface' }, '.modal-bg[data-placement="right"] > .modal'),
  role(standaloneToolbars, { 'background-color': '--surface' }),
  role(Object.values(panelContentSurfaces).flat(), { 'background-color': '--surface' }),
  role(['.dash-device[data-selected=true] .dash-device-button'], { 'background-color': '--table-row-selected-bg' }),
  role(['.dash-device-label strong'], card),
  role([...standaloneTableHeadings, '.monthly-review-sign-heading', '.eqa-details>summary',
    '.nce-timeline-disclosure>summary'], { 'background-color': '--surface' }),
  // Tiêu đề bảng có thể đồng thời là phần tử đầu của khung.
  role(['.panel>.panel-head:first-child', '.panel>h2.panel-title:first-child'],
    { 'background-color': '--surface-section-header' },
    '.panel>:is(.panel-head,h2.panel-title):first-child:not(.table-title)'),
  role(['.modal>.modal-f'], { 'background-color': '--modal-footer-bg' }),
  role(['.row-action.is-detail'], { color: '--row-detail-ink' }, '.row-action.is-detail:not(:hover)'),
  role(['.modal-h'], { 'background-color': '--surface-section-header' },
    '.modal-bg:not([data-placement="right"])>.modal>.modal-h'),
  role(['.modal-bg[data-placement="right"]>.modal>.modal-h', '.eqa-analysis-head'],
    { 'background-color': '--drawer-header-bg' }),
  role([
    '.settings-profile-grid > .panel > h2.panel-title:first-child', '.entry-tree-head', '.lj-toolbar',
    '.wg-lj-heading', '.report-template-summary',
    '.assay-card-head', '.assay-advanced summary', '.rc-stat-section h4', '.rc-chart-box h3', '.sg-chart-box>h3', '.lj-mini-h',
  ], { 'background-color': '--surface-section-header' }),
  role(['.nce-workbar', '.nce-list-tools', '.monthly-review-followup>summary'], { 'background-color': '--surface' }),
  role(['.qc-sheet-heading', '.rcfg-toolbar', '.sg-data-head', '.audit-log-head',
    '.qc-table-card h4', '.history-detail-heading', '.history-points-toolbar',
    '.lot-panel-head', '.target-selector', '.target-level-toolbar',
    '.panel>:is(.panel-head,h2.panel-title,h3).table-title'], { 'background-color': '--table-title-bg' }),
  role(['.panel-head h2', '.panel>h2.panel-title:first-child', '.panel>h3.table-title', '.rcfg-title', '.lot-panel-head h3',
    '.users-toolbar-copy h2', '.modal-h h3', '.sg-data-head h2.panel-title', '.report-template-summary'],
    { ...panel, color: '--text-primary' }),
  role(['.qc-sheet-title strong'], { ...panel, color: '--text-strong' }),
  role(['.lj-mini-h h3'], { ...sub, color: '--text-strong' }),
  role(['.history-detail-heading', '.history-points-toolbar h4', '.rc-stat-section h4', '.qc-table-card h4',
    '.sg-chart-box>h3'], sub),
  role(['.target-level-toolbar .target-level-lot'], { ...type('--text-base', '--weight-bold'), color: '--text-accent' }),
  role(['.target-linked-count'], { color: '--text-tertiary' }),
  role([':is(.sg-tea-guide,.nce-technical-prefill)>summary'],
    { ...type('--text-sm', '--weight-semibold'), color: '--text-accent' }, '.sg-tea-guide>summary:not(:hover)'),
  role(['.lot-group-card-h b', '.assay-card-head b', '.rc-chart-box h3', '.wg-level-title'],
    { ...card, color: '--text-primary' }),
  role(['th'], { 'font-weight': '--table-head-weight', color: '--table-head-ink' }, 'thead th'),
  role(['th'], { 'background-color': '--table-head-bg' }, 'thead th:not(.sg-period-table th)'),
  role(['.sg-period-table th'], { 'background-color': '--table-title-bg' }),
  role(['th'], { 'font-size': '--table-head-size' }, 'thead th:not(.wg-guide th,.sg-cohort-table th)'),
  role(['.wg-guide th', '.sg-cohort-table th'], { 'font-size': '--table-head-size-sm' }),
  role(gridHeaders.filter(s => s !== '.rc-pair-head'), column),
  role(['.rc-pair-head'], { ...column, 'font-size': '--table-head-size-sm' }),
  role(['.eqa-zmap thead .eqa-zmap-test', '.lot-config-left > .lot-table thead th'], { 'background-color': '--table-head-bg' }),
  // Kiểm tra cả chữ bên trong ô. Đo riêng phần tử cha sẽ bỏ sót thẻ b
  // tăng độ đậm lên 900 hoặc dòng phụ kế thừa độ đậm của giá trị chính.
  role(['td'], { 'font-size': '--table-body-size' }, 'tbody td:not(.hint)'),
  role(['td'], cell, 'tbody td:not([class]):not(.qc-sheet td:first-child, .wg-guide td:first-child)'),
  role(['.target-row', '.assay-rule-row', '.rc-pair-row'], cell),
  role(['td.num', '.table-emphasis', '.sg-eqa-index', '.qc-value-cell', '.rc-idx', '.rc-calc',
    '.sg-pick-period', '.lot-assay-name b', '.audit-seq', '.eqa-test-link'], emphasis),
  role(['.qc-sheet td:first-child'], { color: '--text-strong' }),
  role(['td :where(b,strong)', '.qc-sheet td:first-child', '.wg-guide td:first-child', '.assay-rule-row b',
    '.stock-link', '.eqa-strong', '.eqa-history-open', '.sg-eqa-bias'],
    { 'font-weight': '--table-emphasis-weight' }),
  role(['td .hint', 'td.hint', 'td .eqa-sub', '.eqa-zmap-meta',
    '.lot-assay-name small', '.qc-run-slot small', '.wg-error-type small', '.sg-cell-meta',
    '.sg-level-source', '.sg-level-identity span', '.sg-level-sigma span', '.nce-sub'], note),
  role(['.eqa-zcell'], type('--table-body-size', '--button-font-weight'), '.eqa-zcell:not(.is-empty)'),
  role(['.qc-sheet input.qc-inline-input', '.rc-pair-panel .rc-pair-row input'],
    type('--text-base', '--weight-normal'),
    ':is(tbody, .target-row, .assay-rule-row, .rc-pair-row) :is(input:not([type="radio"],[type="checkbox"]), select, textarea)'),

  role(['.btn'], primary, '.btn:not(.ghost,.danger,:hover)'),
  role(['.btn'], { 'font-size': '--button-font-size' }, '.btn:not(.sm,.restore,.rc-pair-actions .btn)'),
  role(['.btn'], { 'font-weight': '--button-font-weight' }),
  role(['.btn.sm'], { 'font-size': '--text-sm' }, '.btn.sm:not(.restore)'),
  role(['.rc-pair-panel .rc-pair-actions .btn'], { 'font-size': '--text-sm' }),
  role(['.btn.restore'], { 'font-size': '--text-xs' }, '.btn.restore:not(tbody .btn.restore)'),
  role(['tbody .btn.restore'], { 'font-size': '--text-sm' }),
  role(['.btn.teal'], primary, '.btn.teal:not(:hover)'),
  // Nút dạng liên kết trong danh sách đợt ngoại kiểm và So sánh hoá chất dùng màu nhấn.
  role(['.btn.ghost'], colors('--text-button', '--surface'),
    '.btn.ghost:not(:hover, .eqa-report-link, .rc-links .btn, .rc-review-back, .rc-reset)'),
  role(['.eqa-round-list .eqa-report-link'], { color: '--accent-text' }),
  role(['.rc-links .btn.ghost'], { color: '--accent-text' }, '.rc-links .btn.ghost:not(:hover)'),
  role(['.btn.danger'], colors('--on-accent', '--button-danger-bg')),
  role(['.tag', '.pill', '.count'], badge),
  role(['.lj-point-count', '.qc-table-count'], { ...badge, color: '--text-tertiary' }),
  role(['.pill'], colors('--text-tertiary', '--surface-subtle')),
  role(['.count'], colors('--filter-count-text', '--surface-sunken'), '.count:not(.on>.count,.warn,.nce-urgent)'),
  role(['.nce-overview button:not(.on)>.nce-urgent'], colors('--danger-text', '--danger-surface')),
  role(['.on>.count'], primary, '.on>.count:not(.warn)'),
  role(['.count.warn'], colors('--warning-text', '--warning-surface')),
  role(['.dayseg button.on', '.dayseg>select.on'], colors('--on-accent', '--surface-inverse-soft')),
  ...Object.entries({ ok: 'success', warn: 'warning', rej: 'danger', none: 'neutral' }).map(([state, tone]) =>
    role([`.tag.${state}`], colors(`--${tone}-text`, `--${tone}-surface`))),

  role(['label'], { ...type('--text-sm', '--weight-semibold'), color: '--text-secondary' },
    '.field>label:not(:has(input)), .auth-field>label'),
  role(['input:not([type="checkbox"]):not([type="radio"])', 'select', 'textarea'],
    { ...type('--text-base', '--weight-normal'), ...field },
    ':is(input.search-input,.search-select>input,.field>textarea,.field>input[type="text"],select.assay-machine-select,select.panel-test-select):not(:disabled,[readonly])'),
  // Hai ô chọn trong bảng lấy màu từ select chung, trang chỉ đặt cỡ chữ và độ đậm.
  role(['.assay-machine-select', '.panel-test-select'], type('--text-base', '--weight-normal')),
];
