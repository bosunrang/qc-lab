import type { MethodDetail, MethodLevelPlan, MethodReview, MethodRun } from '../../../shared/qc-api';
import { EP15_TEMPLATE } from '../../../main/domain/ep15';
import { DOCUMENT_CSS, documentHeader, escapeHtml as h } from '../../lib/print-document';
import { methodDay, methodDecision, methodNumber as n, methodTime } from './method-ui';

const table = (headers: string[], rows: (string | number)[][]) =>
  '<table><thead><tr>' + headers.map((cell) => '<th>' + h(cell) + '</th>').join('') + '</tr></thead><tbody>' +
  rows.map((row) => '<tr>' + row.map((cell) => '<td>' + h(cell) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
const field = (label: string, value: string) => '<p><b>' + h(label) + '</b> ' + h(value || '—') + '</p>';
const precisionLabel = { claim: 'Trong tuyên bố', uvl: 'Trong UVL', fail: 'Vượt UVL' };
const runRows = (runs: MethodRun[], level: number) => runs.map((run, index) => [
  index + 1, methodDay(run.date), run.qc === 'pass' ? 'Đạt' : run.qc === 'fail' ? 'Không đạt' : '—',
  ...run.values[level].map((value) => value || '—'), run.note || '—',
]);
function uncertaintyText(level: MethodLevelPlan, unit: string): string {
  const value = level.uncertainty + (unit ? ' ' + unit : '');
  if (level.uncertaintyKind === 'unsupported') return 'Nguồn chưa hỗ trợ';
  if (level.uncertaintyKind === 'peer') return 'SD nhóm ' + value + ' · ' + level.peerCount + ' phòng xét nghiệm';
  return value + (level.uncertaintyKind === 'expanded' ? ' · U, k = ' + level.coverage : ' · u');
}
const runHead = ['Phiên', 'Ngày', 'QC', 'Lần 1', 'Lần 2', 'Lần 3', 'Lần 4', 'Lần 5', 'Ghi chú'];

export function methodReportHtml(detail: MethodDetail, draftIdentity: { name: string; dept: string; address: string; logo_data: string }, draftReview: MethodReview): string {
  const signed = detail.signed;
  const { plan, runs, calculation } = signed ?? detail;
  const study = signed?.study ?? detail.study;
  const unit = study.unit;
  const review = signed?.review ?? draftReview;
  const identity = signed?.identity ?? draftIdentity;
  const template = (signed?.template ?? EP15_TEMPLATE).split(' v');
  const docHeader = documentHeader({
    labName: identity.name, labDept: identity.dept, labAddress: identity.address, logoData: identity.logo_data,
    form: { formCode: template[0], version: template[1], effectiveDate: '' },
  }, 'PHIẾU XÁC NHẬN GIÁ TRỊ SỬ DỤNG CỦA PHƯƠNG PHÁP', 'Độ chụm và độ chệch theo CLSI EP15-A3',
  [study.study_code + ' · Phiên bản ' + study.revision, signed ? 'Đã ký trong QC Lab' : 'Bản xem trước · Chưa ký']);

  const resultRows = calculation.levels.flatMap((row) => {
    const level = plan.levels[row.level - 1];
    const suffix = level.claimKind === 'cv' ? '%' : unit;
    return [
      ['Mức ' + row.level + ' · Lặp lại', n(row.repeat.observed) + ' ' + suffix, n(row.repeat.claim), n(row.repeat.uvl), precisionLabel[row.repeat.decision]],
      ['Mức ' + row.level + ' · Trong phòng', n(row.lab.observed) + ' ' + suffix, n(row.lab.claim), n(row.lab.uvl), precisionLabel[row.lab.decision]],
    ];
  });
  const biasRows = calculation.levels.map((row) => [
    'Mức ' + row.level, n(row.mean) + ' ' + unit, n(row.bias) + ' ' + unit + (row.biasPercent == null ? '' : ' (' + n(row.biasPercent) + '%)'),
    '±' + n(row.biasLimit) + ' ' + unit,
    row.biasInterval ? (row.biasInterval.detected ? 'Có độ chệch thống kê' : 'Chưa phát hiện độ chệch') +
      (row.biasInterval.sensitive ? '' : ' · Chưa đủ độ nhạy') : 'Chưa xác định khoảng',
    methodDecision[row.decision],
  ]);
  const levels = plan.levels.map((level, index) => {
    const result = calculation.levels[index];
    return '<section><h3>Mức ' + (index + 1) + ' · ' + h(level.sampleCode) + '</h3>' +
      field('Vật liệu và lô', [level.material, level.lot, level.supplier].filter(Boolean).join(' · ')) +
      field('Nguồn tuyên bố độ chụm', level.precisionSource) +
      field('Giá trị ấn định và nguồn', level.target + ' ' + unit + ' · ' + level.targetSource) +
      field('Bất định được cung cấp', uncertaintyText(level, unit)) +
      field('Nguồn giới hạn Bias', level.biasSource) +
      (result ? table(['Thành phần', 'Giá trị'], [
        ['SS trong / giữa phiên', n(result.ssWithin) + ' / ' + n(result.ssBetween)],
        ['MS trong / giữa phiên', n(result.msWithin) + ' / ' + n(result.msBetween)],
        ['Phương sai giữa phiên', n(result.betweenVariance) + (result.truncatedBetween ? ' (đưa về 0)' : '')],
        ['SD lặp lại / trong phòng', n(result.sdRepeat) + ' / ' + n(result.sdLab)],
        ['CV lặp lại / trong phòng', n(result.cvRepeat) + '% / ' + n(result.cvLab) + '%'],
        ['Bậc tự do độ chụm · lặp lại / trong phòng', n(result.repeat.df) + ' / ' + n(result.lab.df)],
        ['Khoảng xác minh trung bình', result.biasInterval ? n(result.biasInterval.lower) + ' đến ' + n(result.biasInterval.upper) : 'Chưa đủ thông tin'],
        ['Sai số chuẩn · trung bình / giá trị ấn định', result.biasInterval ? n(result.biasInterval.seMean) + ' / ' + n(result.biasInterval.seTarget) : '—'],
        ['Bậc tự do gộp · nửa độ rộng', result.biasInterval ? (result.biasInterval.df == null ? '∞' : n(result.biasInterval.df)) + ' / ' + n(result.biasInterval.halfWidth) : '—'],
        ['Phiên cần xem xét', result.flaggedRuns.join(', ') || '—'],
      ]) : '') + table(runHead, runRows(runs, index)) + '</section>';
  });
  const events = (signed?.events ?? detail.events).map((event) =>
    '<section><h4>' + h(event.kind) + ' · ' + h(event.actor_name) + ' · ' + h(methodTime(event.created_at)) + '</h4>' +
    (event.note ? field('Ghi nhận', event.note) : '') +
    (event.source ? field('Tệp gốc · SHA-256', event.source.name + ' · ' + event.source.hash) : '') +
    (event.previous_runs ? (event.previous_runs[0]?.values ?? []).map((_, level) => '<p>Dữ liệu trước thay đổi · Mức ' + (level + 1) + '</p>' +
      table(runHead, runRows(event.previous_runs!, level))).join('') : '') + '</section>');
  const release = detail.release;

  return '<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>' + h(study.study_code) +
    '</title><style>@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font:11px/1.4 system-ui,sans-serif;color:#1a2a32;margin:20px;overflow-wrap:anywhere}' +
    'h2{font-size:13px;margin:12px 0 5px;color:#215968}h3{font-size:12px}h4{font-size:11px;margin:8px 0 4px}p{margin:4px 0;white-space:pre-line}' +
    'table{width:100%;border-collapse:collapse;margin:6px 0 10px}th,td{text-align:left;padding:4px 6px;border:1px solid #c7d6dc}th{background:#ebf0f3}' +
    'thead{display:table-header-group}tr{break-inside:avoid}.appendix{margin-top:18px}.meta-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 15px}' +
    '.signed{border-top:1px solid #c7d6dc;padding-top:7px;margin-top:10px}.fingerprint{font-size:9px;color:#526975}' +
    '@media print{body{margin:0}.appendix{break-before:page;margin:0}}' + DOCUMENT_CSS + '</style></head><body>' +
    docHeader + '<div class="meta-grid">' +
    field('Xét nghiệm và máy', study.test_name + ' · ' + study.instrument_name) +
    field('SOP', plan.sop) + field('Phạm vi', plan.scope) + field('Mẫu và nguyên lý', [plan.specimen, plan.principle].filter(Boolean).join(' · ')) +
    field('Thiết kế', plan.levels.length + ' mức · ' + calculation.validRuns + '/5 phiên hợp lệ · 5 lần lặp mỗi mức/phiên') +
    field('Người lập', study.owner_name) + '</div>' +
    '<h2>1. Độ chụm</h2>' + (resultRows.length ? table(['Hạng mục', 'Kết quả', 'Tuyên bố', 'UVL', 'Nhận định'], resultRows) : '<p>Chưa đủ dữ liệu.</p>') +
    '<h2>2. Độ chệch</h2>' + (biasRows.length ? table(['Mức', 'Trung bình', 'Bias', 'Cho phép', 'Thống kê', 'Theo mức'], biasRows) : '<p>Chưa đủ dữ liệu.</p>') +
    [...calculation.issues, ...(calculation.notices ?? [])].map((issue) => '<p>' + h(issue) + '</p>').join('') +
    '<h2>3. Kết luận và hướng xử lý</h2>' + field(signed ? 'Kết luận đã ký' : 'Kết luận dự kiến', methodDecision[review.decision]) +
    field('Căn cứ', review.rationale) + (review.action ? field('Hướng xử lý', review.action) : '') +
    (review.nceRef ? field('Hồ sơ NCE', review.nceRef) : '') +
    '<div class="signed">' + field('Người phê duyệt', signed ? signed.signer + ' · ' + methodTime(signed.signedAt) : 'Chưa ký') +
    (signed ? '<p class="fingerprint">Mã kiểm tra bản ký · ' + h(signed.fingerprint) + '</p>' : '') + '</div>' +
    '<article class="appendix"><h2>Phụ lục · Dữ liệu gốc và căn cứ tính</h2>' +
    field('Thuật toán', calculation.version) +
    field('Thuốc thử và hiệu chuẩn', [plan.reagent, plan.reagentLot, plan.calibration].filter(Boolean).join(' · ')) +
    field('Tài liệu nhà sản xuất', plan.ifu) + field('Ngày bắt đầu dự kiến', methodDay(plan.plannedDate)) +
    field('SOP cho phép xem xét ngoại lệ về Bias', plan.statisticalException ? 'Có' : 'Không') +
    field('SOP yêu cầu quyền chốt kế hoạch', plan.approvePlan ? 'Có' : 'Không') +
    field('SOP yêu cầu người ký độc lập', plan.independentReviewer ? 'Có' : 'Không') +
    levels.join('') + '<h2>Lịch sử hồ sơ</h2>' + events.join('') +
    (release ? '<section><h2>Ghi nhận đưa vào sử dụng sau ký</h2>' + field('Ngày áp dụng', methodDay(release.effectiveDate)) +
      field('Người ghi nhận', release.by + ' · ' + methodTime(release.at)) + field('Căn cứ', release.evidence) + '</section>' : '') +
    '</article></body></html>';
}
