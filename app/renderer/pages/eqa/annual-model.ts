import type { EqaReportView, EqaWorkload } from '../../../shared/qc-api';

const reviewed = { pending: 'Chưa xem xét', preliminary: 'Đã ký sơ khởi', analysis: 'Đã ký phân tích' };
/** Dùng cùng độ chính xác cho dải tổng hợp, chuỗi xét nghiệm và tổng kết năm.
 * Chỉ hiển thị đúng 0% hoặc 100% khi số lượng thực sự ở hai đầu thang. */
export function eqaAcceptanceRate(ok: number, total: number): string {
  if (!total) return '—';
  const text = (100 * ok / total).toFixed(1);
  if (ok > 0 && text === '0.0') return '<0.1%';
  if (ok < total && text === '100.0') return '>99.9%';
  return text + '%';
}
const date = (day: string) => day ? day.split('-').reverse().join('/') : '—';

/** Bảng và bản in lấy chung một tập dữ liệu, chỉ tính các đợt hiện hành của phạm vi năm. */
export function annualSummary(report: EqaReportView, work: EqaWorkload) {
  const { scope, totals, rounds, coverage } = report;
  const states = new Map(work.rounds.map(r => [r.round_id, r.state]));
  if (scope.roundId || states.size !== rounds.length || rounds.some(r => !states.has(r.round.id))) {
    throw new Error('Danh sách đợt vừa thay đổi. Tải lại tổng kết năm.');
  }
  const byTest = new Map<string, { rounds: Set<string>; warning: Set<string>; rejected: Set<string> }>();
  for (const { round, results } of rounds) for (const result of results) {
    const item = byTest.get(result.test_id) ?? { rounds: new Set<string>(), warning: new Set<string>(), rejected: new Set<string>() };
    item.rounds.add(round.id);
    if (result.class === 'warn') item.warning.add(round.id);
    if (result.class === 'rej') item.rejected.add(round.id);
    byTest.set(result.test_id, item);
  }
  const machine = scope.instrumentId ? rounds[0]?.instruments.find(i => i.instrument_id === scope.instrumentId)?.instrument_name : 'Tất cả máy';
  const count = (state: EqaWorkload['rounds'][number]['state']) => work.rounds.filter(r => r.state === state).length;
  const sections: { title: string; headers: string[]; rows: (string | number)[][] }[] = [
    {
      title: 'Kết quả theo đợt',
      headers: ['Đợt', 'Máy', 'Kết quả', 'Chấp nhận', 'Tỷ lệ', 'Cảnh báo', 'Không chấp nhận', 'Xem xét'],
      rows: rounds.map(({ round: r, instruments }) => [r.round, instruments.length, r.total, r.ok, eqaAcceptanceRate(r.ok, r.total), r.warn, r.rej, reviewed[states.get(r.id)!]]),
    },
    {
      title: 'Kết quả theo xét nghiệm và máy',
      headers: ['Xét nghiệm', 'Máy', 'Số đợt', 'Kết quả', 'Chấp nhận', 'Tỷ lệ', 'Đợt có cảnh báo', 'Đợt không chấp nhận'],
      rows: [...report.tests].sort((a, b) => b.rej - a.rej || b.warn - a.warn || a.test_name.localeCompare(b.test_name, 'vi')).map(t => {
        const info = byTest.get(t.test_id)!;
        return [t.test_name, t.instrument_name, info.rounds.size, t.total, t.ok, eqaAcceptanceRate(t.ok, t.total), info.warning.size, info.rejected.size];
      }),
    },
  ];
  const review = report.reviews.find(r => r.current && r.kind === 'system_review');
  if (coverage.missing.length) sections.push({
    title: 'Xét nghiệm chưa được bao phủ và phương pháp thay thế đã ký',
    headers: ['Xét nghiệm', 'Máy', 'Phương pháp', 'Lý do', 'Kết quả'],
    rows: coverage.missing.map(t => {
      const alt = review?.alternatives.find(a => a.testId === t.test_id);
      return [t.test_name, t.instrument_name, alt?.method || '—', alt?.reason || '—', alt?.result || '—'];
    }),
  });
  return {
    title: `Tổng kết ngoại kiểm năm ${scope.year}`,
    subtitle: `${report.program_name} · ${machine || 'Máy đã chọn'}`,
    meta: [`${rounds.length} đợt · ${totals.total} kết quả · ${totals.ok} chấp nhận (${eqaAcceptanceRate(totals.ok, totals.total)}) · ${totals.warn} cảnh báo · ${totals.rej} không chấp nhận`,
      `Xem xét theo đợt · ${count('pending')} chưa xem xét · ${count('preliminary')} sơ khởi · ${count('analysis')} phân tích`,
      `Khắc phục · ${work.required} kết quả cần lập hồ sơ · ${work.ongoing} hồ sơ đang xử lý · ${work.closed} hồ sơ đã đóng`,
      `Bao phủ mọi chương trình từ ${date(coverage.start_date)} đến ${date(coverage.end_date)} · ${coverage.missing.length} xét nghiệm chưa có kết quả`,
      review ? `Xem xét hệ thống · ${review.actor_name} · Hẹn xem xét ${date(review.next_review_date)}` : 'Chưa có phiếu xem xét hệ thống còn hiệu lực'],
    sections,
  };
}
