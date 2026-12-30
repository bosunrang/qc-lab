import { useEffect, useState } from 'react';
import type { RuleScopeItem } from '../../../shared/qc-api';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { checkSigmaRules } from '../../view-models/sigma-rule-check';

export function SigmaRuleCheck({ testId, suggested }: { testId: string; suggested: string[] }) {
  const [revision, setRevision] = useState(0);
  const [rules, setRules] = useState<RuleScopeItem[] | null>();
  function reload() { setRevision(n => n + 1); }
  useStoreInvalidation(['app_meta','tests','test_levels','qc_lots','lot_groups','qc_panels','qc_panel_tests','lot_transitions'], testId, reload);
  useEffect(() => {
    let active = true;
    setRules(undefined);
    void window.qcApi.listRuleScopes(testId).then(rows => {
      if (active) setRules(rows);
    }).catch(() => { if (active) setRules(null); });
    return () => { active = false; };
  }, [testId, revision]);

  if (!rules) return rules === undefined ? <div className="hint" role="status">Đang đối chiếu luật Westgard…</div>
    : <div role="alert">Không đọc được cấu hình Westgard. <button className="btn ghost sm" onClick={reload}>Thử lại</button></div>;
  const {reject, alert, missing, unknown, warnOnly} = checkSigmaRules(suggested, rules);
  const pending = unknown.length || missing.length || warnOnly.length;
  return <section className="sg-rule-check" aria-label="Đối chiếu luật Westgard">
    <div><b>Luật loại lần chạy</b><div>{reject.join(' / ') || 'Không có'}</div></div>
    <div><b>Luật cảnh báo</b><div>{alert.join(' / ') || 'Không có'}</div></div>
    <div className={pending ? 'sg-rule-review' : ''}>
      <b>Đối chiếu với gợi ý Sigma</b>
      {!!missing.length && <div>Chưa bật theo gợi ý · {missing.join(' / ')}</div>}
      {!!warnOnly.length && <div>Chỉ cảnh báo · {warnOnly.join(' / ')}</div>}
      {!!unknown.length && <div>Chưa xác định cấu hình · {unknown.join(' / ')}</div>}
      {!pending && <div>Đã bật đủ các luật trong bộ gợi ý.</div>}
    </div>
  </section>;
}
