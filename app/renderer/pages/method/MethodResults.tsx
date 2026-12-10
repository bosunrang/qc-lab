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
      {calculation.levels.length > 0 && <div className="method-result-overview">
        <div><h3>Tóm tắt theo mức QC</h3><p className="hint">Độ chụm và độ chệch theo tiêu chí của hồ sơ.</p></div>
        <span className="hint">{calculation.validRuns}/5 phiên hợp lệ · {calculation.levels.length} mức QC</span>
      </div>}
      {calculation.levels.map((result, index) => {
        const level = plan.levels[index];
        const unit = level.claimKind === 'cv' ? '%' : study.unit;
        const interval = result.biasInterval;
        return <section className="method-level-result" key={result.level}>
          <div className="method-result-level-head"><h3>Mức {result.level} · {level.sampleCode}</h3><MethodDecisionTag decision={result.decision} /></div>
          <div className="method-result-cards" role="group" aria-label={'Tóm tắt mức ' + result.level}>
            {([['Độ lặp lại', result.repeat], ['Độ chụm', result.lab]] as const).map(([label, value]) => <article className="method-result-card" key={label}>
              <h4>{label} <span>{level.claimKind === 'cv' ? 'CV' : 'SD'}</span></h4>
              <p className="method-result-value">{n(value.observed)} <span>{unit}</span></p>
              <p className="hint">Tuyên bố {n(value.claim)} {unit} · UVL {n(value.uvl)} {unit}</p>
              <div><span className={'tag ' + (value.decision === 'fail' ? 'rej' : 'ok')}>{precisionLabels[value.decision]}</span></div>
            </article>)}
            <article className="method-result-card">
              <h4>Bias <span>Độ chệch</span></h4>
              <p className="method-result-value">{n(result.bias)} <span>{study.unit}</span></p>
              <p className="hint">{result.biasPercent != null && n(result.biasPercent) + '% · '}Giới hạn ±{n(result.biasLimit)} {study.unit}</p>
              <div><span className={'tag ' + (result.biasWithinLimit ? 'ok' : 'rej')}>{result.biasWithinLimit ? 'Trong giới hạn' : 'Vượt giới hạn'}</span></div>
              <p className="hint">{interval ? (interval.detected ? 'Có độ chệch thống kê' : 'Chưa phát hiện độ chệch') : 'Nguồn chưa đủ căn cứ'}
                {interval && !interval.sensitive && ' · Chưa đủ độ nhạy'}
                {result.needsRationale && ' · Cần giải trình theo SOP khi ký'}</p>
            </article>
          </div>
          <details className="method-disclosure method-result-details"><summary>Bảng kết quả và chi tiết phép tính</summary>
            <div className="method-stack">
              <div className="method-table"><table className="method-centered">
                <thead><tr>{['Độ chụm', 'Kết quả', 'Tuyên bố', 'UVL', 'Nhận định'].map((header) => <th scope="col" key={header}>{header}</th>)}</tr></thead>
                <tbody>{([['Độ lặp lại', result.repeat], ['Độ chụm', result.lab]] as const).map(([label, value]) => <tr key={label}>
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
              <div>
                <h4 className="method-calculation-title">Chi tiết phép tính</h4>
                <dl className="method-facts">
                  <div><dt>Số đo</dt><dd>{result.n}</dd></div>
                  <div><dt>Trung bình từng phiên</dt><dd>{result.runMeans.map(n).join(' · ')}</dd></div>
                  <div><dt>SS trong / giữa phiên</dt><dd>{n(result.ssWithin)} / {n(result.ssBetween)}</dd></div>
                  <div><dt>MS trong / giữa phiên</dt><dd>{n(result.msWithin)} / {n(result.msBetween)}</dd></div>
                  <div><dt>Phương sai giữa phiên</dt><dd>{n(result.betweenVariance)}{result.truncatedBetween && ' (đưa về 0)'}</dd></div>
                  <div><dt>SD · độ lặp lại / độ chụm</dt><dd>{n(result.sdRepeat)} / {n(result.sdLab)}</dd></div>
                  <div><dt>CV · độ lặp lại / độ chụm</dt><dd>{n(result.cvRepeat)}% / {n(result.cvLab)}%</dd></div>
                  <div><dt>Bậc tự do · độ lặp lại / độ chụm</dt><dd>{n(result.repeat.df)} / {n(result.lab.df)}</dd></div>
                  <div><dt>Sai số chuẩn TB / ấn định</dt><dd>{interval ? n(interval.seMean) + ' / ' + n(interval.seTarget) : '—'}</dd></div>
                  <div><dt>Nửa độ rộng khoảng xác minh</dt><dd>{n(interval?.halfWidth)}</dd></div>
                </dl>
              </div>
            </div>
          </details>
        </section>;
      })}
      <p className="hint">{calculation.version}</p>
    </div>
  </MethodPanel>;
}
