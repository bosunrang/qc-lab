import type { EqaReportView } from '../../shared/qc-api';
import type { eqaPaperModel } from '../../main/domain/eqa/report-form';
import { escapeHtml as text, type PrintIdentity } from './print-document';
import type { RoundSheet, PaperSection } from './eqa-round-paper';

export function roundPaperIdentity(identity: PrintIdentity, report: EqaReportView, model: ReturnType<typeof eqaPaperModel>) {
  const signed = [model.preliminary, model.analysis].filter(s => s.signed).length;
  return {
    lab: identity.labName || 'Đơn vị xét nghiệm', dept: identity.labDept,
    code: identity.form.formCode,
    status: model.isDraft ? 'BẢN NHÁP · CHƯA KÝ' : report.live_evidence_changed ? 'Căn cứ đã thay đổi · Xem bản ký trong lịch sử'
      : signed === 2 ? 'Đã ký hai bước' : signed ? 'Đã ký sơ khởi' : 'Chưa ký xem xét',
    version: ['Phiên bản ' + (identity.form.version || '—'), identity.form.effectiveDate && 'Hiệu lực ' + identity.form.effectiveDate].filter(Boolean).join(' · '),
    reference: [model.reportCode, model.instruments, report.rounds[0].round.round].filter(Boolean).join(' · '),
  };
}

function definitions(items: [string, string][], cls: string) {
  return '<dl class="' + cls + '">' + items.map(([label, value]) =>
    '<div><dt>' + text(label) + '</dt><dd>' + text(value) + '</dd></div>').join('') + '</dl>';
}

function sectionBody(s: PaperSection) {
  const tables = (s.tables || []).map(t => {
    const header = t.headers.map(h => '<th scope="col">' + text(h) + '</th>').join('');
    // Nhấn tên xét nghiệm; dòng cần chú ý nhấn thêm z-score và cột cuối.
    const rows = t.rows.map(row => '<tr class="is-' + row.tone + '">' + row.cells.map((v, i) => {
      const alert = ['rej', 'warn'].includes(row.tone) && (i === 4 || i === row.cells.length - 1);
      const over = i === 6 && row.exceeds;
      const cls = [(i === 0 || alert || over) && 'table-emphasis', over && 'is-over'].filter(Boolean).join(' ');
      return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + text(v) + '</td>';
    }).join('') + '</tr>').join('');
    return '<div class="eqa-bm-scroll"><table class="eqa-bm-grid">' +
      (t.caption ? '<caption>' + text(t.caption) + '</caption>' : '') + '<thead><tr>' + header + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }).join('');
  return '<section><div class="eqa-bm-heading"><h3>' + text(s.title) + '</h3>' +
    (s.summary ? '<span class="is-' + (s.tone || 'pending') + '">' + text(s.summary) + '</span>' : '') + '</div>' +
    (s.meta ? definitions(s.meta, 'eqa-bm-meta') : '') + tables +
    (s.lines.length ? definitions(s.lines, 'eqa-bm-lines') : '') + '</section>';
}

export function roundPaperHtml(id: ReturnType<typeof roundPaperIdentity>, sheets: RoundSheet[]): string {
  return sheets.map((page, i) => `<div class="eqa-bm-sheet">
    <header class="eqa-paper-header"><div><b>${text(id.lab)}</b>${id.dept ? '<span>' + text(id.dept) + '</span>' : ''}</div>
      <div><b>${text(id.code)}</b><span>${text(id.status)}</span></div></header>
    <h2 class="eqa-paper-title">${text(page.title)}</h2><p class="eqa-bm-subtitle">${text(page.subtitle)}</p>
    ${page.sections.map(sectionBody).join('')}
    ${page.signatures ? '<div class="eqa-bm-signatures">' + page.signatures.map(([role, stage]) =>
      '<div class="eqa-paper-sign"><b>' + text(role) + '</b><span>' + text(stage.reviewer) + '</span><span>Ngày xem xét ' + text(stage.date) + '</span></div>').join('') + '</div>' : ''}
    <footer class="eqa-paper-footer"><span>${text(id.version)}</span><span>${text(id.reference)}</span><span>${i ? 'Phụ lục ' + i + ' / ' + (sheets.length - 1) : 'Phiếu xem xét'}</span></footer>
  </div>`).join('');
}
