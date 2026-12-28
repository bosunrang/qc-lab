import type { TechnicalPayload } from './decision-data';

export function NewLotEvidence({ value }: { value: Partial<TechnicalPayload> }) {
  return <dl className="nce-technical-evidence">
    <div><dt>Lô mới chưa có Bias nền</dt><dd><b>{value.newLotContext}</b><p>{value.metricReason}</p></dd></div>
    <div><dt>SOP và phiên bản</dt><dd>{value.newLotSop}</dd></div>
    <div><dt>Tiêu chí thay thế</dt><dd>{value.newLotCriteria}</dd></div>
    <div><dt>Kết quả và bằng chứng</dt><dd>{value.newLotEvidence}</dd></div>
  </dl>;
}
