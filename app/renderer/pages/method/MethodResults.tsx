import type { MethodDetail } from '../../../shared/qc-api';
import { MethodDecisionTag, methodNumber as n, MethodPanel } from './method-ui';

const precisionLabels = { claim: 'Trong tuyên bố', uvl: 'Trong UVL', fail: 'Vượt UVL' };

export function MethodResults({ detail }: { detail: MethodDetail }) {
  const { study, plan, calculation } = detail;
  return <MethodPanel title="Kết quả xác minh" tools={<MethodDecisionTag decision={calculation.decision} />}>
    <div className="method-stack">
      {calculation.issues.length + (calculation.notices?.length ?? 0) > 0 && <ul className="method-issues">
        {[...calculation.issues, ...(calculation.notices ?? [])].map((issue) => <li key={issue}>{issue}</li>)}
      </ul>}
      {calculation.levels.map((result, index) => {
        const level = plan.levels[index];
        const unit = level.claimKind === 'cv' ? '%' : study.unit;
        const interval = result.biasInterval;
        return <section className="method-level-result" key={result.level}>
          <div className="method-toolbar"><h3>Mức {result.level} · {level.sampleCode}</h3><MethodDecisionTag decision={result.decision} /></div>
          <div className="method-table"><table className="method-centered">
            <thead><tr>{['Độ chụm', 'Kết quả', 'Tuyên bố', 'UVL', 'Nhận định'].map((header) => <th scope="col" key={header}>{header}</th>)}</tr></thead>
            <tbody>{([['Lặp lại', result.repeat], ['Trong phòng', result.lab]] as const).map(([label, value]) => <tr key={label}>
              <td>{label}</td><td>{n(value.observed)} {unit}</td><td>{n(value.claim)} {unit}</td><td>{n(value.uvl)} {unit}</td>
              <td><span className={'tag ' + (value.decision === 'fail' ? 'rej' : 'ok')}>{precisionLabels[value.decision]}</span></td>
            </tr>)}</tbody>
          </table></div>
          <div className="method-table"><table className="method-centered">
            <thead><tr>{['Độ chệch', 'Giá trị', 'Tiêu chí', 'Nhận định'].map((header) => <th scope="col" key={header}>{header}</th>)}</tr></thead>
            <tbody><tr><td>Bias quan sát</td><td>{n(result.bias)} {study.unit}{result.biasPercent != null && ' (' + n(result.biasPercent) + '%)'}</td>
              <td>±{n(result.biasLimit)} {study.unit}</td><td>{result.biasWithinLimit ? 'Trong giới hạn' : 'Vượt giới hạn'}</td></tr>
              <tr><td>Khoảng xác minh</td><td>TB {n(result.mean)} {study.unit}</td>
                <td>{interval ? n(interval.lower) + ' – ' + n(interval.upper) + ' ' + study.unit : '—'}</td>
                <td>{interval ? (interval.detected ? 'Có độ chệch thống kê' : 'Chưa phát hiện độ chệch') : 'Nguồn chưa đủ căn cứ'}
                  {interval && !interval.sensitive && <div className="hint">Chưa đủ độ nhạy</div>}
                  {result.needsRationale && <div className="hint">Cần giải trình theo SOP khi ký</div>}</td></tr>
            </tbody>
          </table></div>
          <details className="method-disclosure"><summary>Chi tiết phép tính</summary>
            <dl className="method-facts">
              <div><dt>Số đo</dt><dd>{result.n}</dd></div>
              <div><dt>Trung bình từng phiên</dt><dd>{result.runMeans.map(n).join(' · ')}</dd></div>
              <div><dt>SS trong / giữa phiên</dt><dd>{n(result.ssWithin)} / {n(result.ssBetween)}</dd></div>
              <div><dt>MS trong / giữa phiên</dt><dd>{n(result.msWithin)} / {n(result.msBetween)}</dd></div>
              <div><dt>Phương sai giữa phiên</dt><dd>{n(result.betweenVariance)}{result.truncatedBetween && ' (đưa về 0)'}</dd></div>
              <div><dt>SD lặp lại / trong phòng</dt><dd>{n(result.sdRepeat)} / {n(result.sdLab)}</dd></div>
              <div><dt>CV lặp lại / trong phòng</dt><dd>{n(result.cvRepeat)}% / {n(result.cvLab)}%</dd></div>
              <div><dt>Bậc tự do độ chụm</dt><dd>{n(result.repeat.df)} / {n(result.lab.df)}</dd></div>
              <div><dt>Sai số chuẩn TB / ấn định</dt><dd>{interval ? n(interval.seMean) + ' / ' + n(interval.seTarget) : '—'}</dd></div>
              <div><dt>Nửa độ rộng khoảng xác minh</dt><dd>{n(interval?.halfWidth)}</dd></div>
            </dl>
          </details>
        </section>;
      })}
      <p className="hint">{calculation.version}</p>
    </div>
  </MethodPanel>;
}
