// Mô tả phiếu theo đợt một lần cho bản xem trước, PDF và Word.
// Chỉ hiển thị số liệu đã tính, không suy kết luận của người xem xét.
import type { EqaPaperEvidence, EqaReportView, EqaResultRow } from '../../shared/qc-api';
import { EQA_CLASS_LABEL } from '../../main/domain/eqa/evaluation';
import { eqaCaseGroups, eqaInvestigationReasons } from '../../main/domain/eqa/investigation';
import { createEqaSourceLookup, slotKey } from '../../main/domain/eqa/report-source';
import { EQA_ASSESSMENT_LABELS, eqaIssueDate, eqaPaperDate, eqaPaperModel, eqaPaperZ, type EqaPaperStage } from '../../main/domain/eqa/report-form';
import { NCE_STATUS_LABEL } from '../../main/domain/nce/state';
import { teaDisplay } from '../pages/eqa/tea-display';

type Pair = [string, string];
type Tone = 'warn' | 'rej' | 'ok';
export type PaperSection = {
  title: string; summary?: string; tone?: Tone; meta?: Pair[];
  tables?: { caption: string; headers: string[]; widths: number[]; rows: { cells: string[]; tone: Tone; exceeds: boolean }[] }[];
  lines: Pair[];
};
export type RoundSheet = {
  title: string; subtitle: string; sections: PaperSection[];
  signatures?: [string, EqaPaperStage][];
};
const join = (...items: (string | false | undefined)[]) => items.filter(Boolean).join(' · ');
const raw = (v: number) => Number.isFinite(v) ? String(Number(v.toPrecision(10))) : '—';
const zText = (r: EqaResultRow) => (r.z_official > 0 ? '+' : '') + eqaPaperZ(r.z_official);
const date = (value?: string) => value ? eqaPaperDate(value) : 'Chưa ghi nhận';
const unique = (values: string[]) => [...new Set(values)].join(', ');
const EQA_RESULT_HEADERS = ['Xét nghiệm', 'Đơn vị', 'KQ đã gửi', 'Ấn định', 'z-score', 'Lệch (%)', 'TEa (%)', 'Đánh giá'];
const EQA_RESULT_WIDTHS = [16, 10, 11, 11, 10, 11, 10, 21];

function iqcSummary(items: EqaPaperEvidence[]) {
  if (!items.length) return 'Phiếu cũ chưa lưu căn cứ nội kiểm.';
  const tested = items.filter(e => e.iqc?.total);
  if (!tested.length) return items.some(e => e.run_date) ? 'Chưa có lần chạy IQC để đối chiếu theo ngày chạy mẫu.' : 'Chưa có ngày chạy mẫu để đối chiếu.';
  const counts = (key: 'total' | 'rejected' | 'incomplete') => tested.reduce((n, e) => n + e.iqc![key], 0);
  return join(tested.length + '/' + items.length + ' lượt xét nghiệm có IQC', counts('total') + ' lần chạy',
    counts('rejected') + ' bị loại', counts('incomplete') + ' chưa đủ mức');
}

function appendix(r: EqaResultRow, evidence: EqaPaperEvidence | undefined, source: string, period: string, covers: readonly EqaResultRow[] = []): RoundSheet {
  const record = evidence?.nce;
  const detail = record?.detail;
  const reasons = eqaInvestigationReasons(r);
  const heading = join(r.test_name, r.instrument_name, r.sample && 'Mẫu ' + r.sample, period);
  const comparison = {
    caption: '', headers: ['Nguồn đối chiếu', r.test_name + (r.unit ? ' (' + r.unit + ')' : ''), 'Bằng chứng'],
    widths: [27, 23, 50],
    rows: [
      ['Kết quả trên máy', 'Chưa ghi nhận', 'Cần đối chiếu nhật ký máy hoặc LIS.'],
      ['Kết quả đã gửi', raw(r.result), source],
      ['Giá trị ấn định', raw(r.assigned), source],
    ].map(cells => ({ cells, tone: 'ok' as const, exceeds: false })),
  };
  const check: Pair[] = [
    ['Đánh giá', join('z=' + eqaPaperZ(r.z_official), EQA_CLASS_LABEL[r.class])],
    ['Căn cứ', join(reasons.reasons.join(' · ') || 'Hồ sơ điều tra đã liên kết', covers.length > 0 && 'Xem xét chung mẫu ' + covers.map(c => c.sample || '—').join(', '))],
    ['Nội kiểm', evidence ? join(evidence.run_date && runDay(evidence), iqcSummary([evidence])) : iqcSummary([])],
  ];
  const missing = !evidence ? 'Phiếu cũ chưa lưu căn cứ NCE.' : record ? 'Xem hồ sơ ' + record.code + ' với tài khoản có quyền.' : 'Chưa có hồ sơ NCE liên kết với kết quả này.';
  if (detail) check.push(['Nguyên nhân', detail.cause || 'Chưa xác định'], ['Xử lý ban đầu', detail.correction || 'Chưa ghi nhận']);
  const sections: PaperSection[] = [
    { title: '1. Xác minh sai lệch', summary: record ? join(record.code, NCE_STATUS_LABEL[record.status]) : 'Chưa có liên kết',
      tone: record?.status === 'closed' ? 'ok' : 'warn', tables: [comparison], lines: check },
  ];
  if (!detail || !record) {
    sections.push({ title: '2. Đánh giá ảnh hưởng đến người bệnh', lines: [['Căn cứ', missing]] },
      { title: '3. Hành động khắc phục', lines: [['Hồ sơ', record ? record.code : 'Chưa có dữ liệu trên phiếu.']] },
      { title: '4. Đánh giá hiệu lực', lines: [['Kết quả', record ? 'Xem hồ sơ ' + record.code : 'Chưa có dữ liệu trên phiếu.']] });
  } else {
    const scope = join(detail.reviewed != null && 'Đã rà soát ' + detail.reviewed + ' kết quả',
      detail.affected != null && detail.affected + ' kết quả bị ảnh hưởng', detail.notified && 'Đã ghi nhận thông báo');
    const impact: Pair[] = [['Quyết định đã ghi', detail.impact || 'Chưa ghi nhận quyết định.']];
    if (scope) impact.push(['Phạm vi', scope]);
    if (detail.assessed_at) impact.push(['Người đánh giá', join(detail.assessment_by, date(detail.assessed_at))]);
    impact.push(['Đối chiếu', 'Xem căn cứ đánh giá, sửa báo cáo và thông báo (nếu có) tại ' + record.code + '.']);
    const actions: Pair[] = [['Phụ trách', join(record.owner, record.due_date && 'Hạn ' + date(record.due_date)) || 'Chưa phân công']];
    detail.actions.forEach((a, i) => actions.push(['Hành động ' + (i + 1), join(a.description, a.owner,
      a.done_at ? 'Đã thực hiện ' + date(a.done_at) : a.due_date ? 'Hạn ' + date(a.due_date) : 'Đang mở')]));
    if (!detail.actions.length) actions.push(['Hành động', 'Chưa ghi nhận hành động trong hồ sơ.']);
    sections.push({ title: '2. Đánh giá ảnh hưởng đến người bệnh', lines: impact },
      { title: '3. Hành động khắc phục', lines: actions },
      { title: '4. Đánh giá hiệu lực', lines: [
        ['Tiêu chí', detail.criteria || 'Chưa ghi nhận'], ['Hạn đánh giá', date(detail.review_due)],
        ['Lần đánh giá cuối', join(detail.effectiveness, detail.reviewed_at && date(detail.reviewed_at)) || 'Chưa ghi nhận'],
      ] });
  }
  return { title: r.class === 'rej' ? 'PHỤ LỤC XỬ LÝ KẾT QUẢ KHÔNG PHÙ HỢP' : 'PHỤ LỤC XỬ LÝ KẾT QUẢ NGOẠI KIỂM', subtitle: heading, sections };
}

export function roundSheets(report: EqaReportView, m: ReturnType<typeof eqaPaperModel>): RoundSheet[] {
  const view = report.rounds[0];
  const { round, config, results } = view;
  const facts = new Map(report.paper_evidence?.map(e => [e.result_id, e]));
  const bySample = new Map<string, EqaResultRow[]>();
  for (const result of results) {
    const key = slotKey(result.instrument_id, result.sample);
    if (!bySample.has(key)) bySample.set(key, []);
    bySample.get(key)!.push(result);
  }
  const lookup = createEqaSourceLookup(view);
  const annexes: RoundSheet[] = [];
  const cases = new Map(eqaCaseGroups(results, r => {
    const fact = facts.get(r.id), code = fact?.nce?.code ?? fact?.covered_by;
    return code ? { id: code, code, own: !!fact?.nce, leadRejected: false } : undefined;
  }).map(g => [g.lead.id, g.covers]));
  const tables = [...bySample.values()].map(group => {
    const [first] = group;
    const src = lookup(first.instrument_id, first.sample);
    const source = join(src.report_code || 'Chưa có mã báo cáo', eqaIssueDate(src));
    const days = unique(group.map(r => runDay(facts.get(r.id))));
    const caption = bySample.size > 1 ? join(first.instrument_name, first.sample && 'Mẫu ' + first.sample, source, 'Ngày chạy ' + days) : '';
    const rows = group.map(r => {
      const evidence = facts.get(r.id);
      if (cases.has(r.id) || evidence?.nce) annexes.push(appendix(r, evidence, source, m.period, cases.get(r.id)));
      const tea = teaDisplay(r);
      const pct = tea.deviation.replace('%', '');
      return { tone: r.class, exceeds: r.within_tea === false, cells: [r.test_name, r.unit || '—', raw(r.result), raw(r.assigned),
        zText(r) + (r.z_provider == null ? '*' : ''), (Number(pct) > 0 ? '+' : '') + pct, tea.limit.replace('%', ''), EQA_CLASS_LABEL[r.class]] };
    });
    return { caption, rows, headers: EQA_RESULT_HEADERS, widths: EQA_RESULT_WIDTHS };
  });
  const summary = report.totals;
  const linked = (report.paper_evidence || []).flatMap(e => e.nce ? [e.nce] : []);
  const criteria: Pair[] = [
    ['Xếp loại z', 'Chấp nhận khi |z| ≤ ' + config.z_warn + ', cảnh báo khi ' + config.z_warn + ' < |z| < ' + config.z_reject + ', không chấp nhận khi |z| ≥ ' + config.z_reject + '.' +
      (results.some(r => r.z_provider == null) ? ' * QC Lab tính z khi thiếu z của nhà cung cấp.' : '')],
    ['Đối chiếu PXN', 'TEa theo giá trị ấn định, dùng để đối chiếu nội bộ. ' + teaSummary(results)],
  ];
  if (summary.warn || summary.rej) criteria.push(['Cần lưu ý', m.attention]);
  criteria.push(['Sơ khởi', join(EQA_ASSESSMENT_LABELS[m.preliminary.assessment], m.preliminary.conclusion)]);
  // Nhiều mẫu của cùng một xét nghiệm trong ngày có chung các lần chạy IQC.
  const daily = new Map<string, EqaPaperEvidence>();
  for (const r of results) {
    const item = facts.get(r.id);
    if (item) daily.set(JSON.stringify([r.test_id, item.run_date]), item);
  }
  const analysis: Pair[] = [['Xu hướng', m.trend], ['Nội kiểm (IQC)', iqcSummary([...daily.values()])], ['Kết luận PXN', m.analysis.conclusion]];
  if (m.warning) analysis.push(['Cảnh báo', m.warning]);
  const actions: Pair[] = [['Đề xuất CAR', join(m.carLabel, m.carReference !== '—' && m.carReference)]];
  if (annexes.length) {
    actions.push(['Điều tra', join(unique(linked.map(n => n.code + ' (' + NCE_STATUS_LABEL[n.status] + ')')),
      linked.length < annexes.length && (annexes.length - linked.length) + ' kết quả chưa có liên kết NCE', 'Xem phụ lục')]);
    const decisions = linked.flatMap(n => n.detail?.impact ? [n.detail.impact] : []);
    actions.push(['Người bệnh', join(unique(decisions), decisions.length < annexes.length &&
      (annexes.length - decisions.length) + ' kết quả chưa có kết luận trên phiếu')]);
  } else if (!m.requiresInvestigation) actions.push(['Tín hiệu', 'Không có kết quả thuộc diện bắt buộc điều tra theo xếp loại z và xu hướng.']);
  const info: Pair[] = [['Trao đổi', join(m.communication, m.communicationDate !== 'Chưa ghi nhận' && m.communicationDate)]];
  if (m.nextReviewDate) info.push(['Hẹn xem xét', m.nextReviewDate]);
  return [{
    title: m.title, subtitle: join(report.program_name, m.period, m.instruments),
    sections: [
      { title: 'I. Thông tin chung', lines: [], meta: [
        ['Mã chương trình', round.program_code || '—'], ['Đơn vị tổ chức', round.provider || '—'],
        ['Báo cáo gốc', m.reportCode], ['Mẫu ngoại kiểm', bySample.size > 1 ? 'Theo từng bảng' : results[0]?.sample || '—'],
        ['Ngày chạy mẫu', bySample.size > 1 ? 'Theo từng bảng' : unique(results.map(r => runDay(facts.get(r.id)))) || '—'],
        ['Ngày phát hành', m.reportDate], ['Ngày nhận', m.receivedDate], ['Hạn xem xét', 'Chưa thiết lập'],
      ] },
      { title: 'II. Kết quả ngoại kiểm', summary: m.totals, tone: summary.rej ? 'rej' : summary.warn ? 'warn' : 'ok', tables, lines: criteria },
      { title: 'III. Phân tích và kết luận', summary: EQA_ASSESSMENT_LABELS[m.analysis.assessment],
        tone: m.analysis.assessment === 'not_appropriate' ? 'rej' : m.analysis.assessment === 'appropriate' ? 'ok' : undefined, lines: analysis },
      { title: 'IV. Xử lý kết quả bất thường', lines: actions },
      { title: 'V. Truyền đạt và xác nhận', lines: info },
    ],
    signatures: [['Người xem xét sơ khởi', m.preliminary], ['Người xem xét phân tích', m.analysis]],
  }, ...annexes];
}

function runDay(e?: EqaPaperEvidence) {
  return e?.run_date ? date(e.run_date) + (e.run_source === 'schedule' ? ' (theo lịch)' : ' (NCE)') : 'Chưa ghi nhận';
}
function teaSummary(results: EqaResultRow[]) {
  const outside = results.filter(r => r.within_tea === false);
  const unknown = results.filter(r => r.within_tea == null);
  return join(outside.length > 0 && 'Vượt TEa ở ' + outside.map(r => join(r.test_name, r.instrument_name, r.sample)).join(', '),
    unknown.length > 0 && unknown.length + ' kết quả chưa đủ dữ liệu đối chiếu') || 'Không có kết quả vượt TEa.';
}
