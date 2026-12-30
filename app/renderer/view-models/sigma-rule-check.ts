import type { RuleScopeItem } from '../../shared/qc-api';

// Dùng hành động hiệu lực theo xét nghiệm. Cảnh báo vẫn là luật đang bật,
// nhưng phải phân biệt với luật loại khi người phụ trách rà soát.
export function checkSigmaRules(suggested: string[], rules: RuleScopeItem[]) {
  const actions = new Map(rules.map(r => [r.id, r.action]));
  return {
    reject: rules.filter(r => r.action === 'reject').map(r => r.id),
    alert: rules.filter(r => r.action === 'alert').map(r => r.id),
    missing: suggested.filter(id => actions.get(id) === 'inactive'),
    unknown: suggested.filter(id => !actions.has(id)),
    warnOnly: suggested.filter(id => actions.get(id) === 'alert'),
  };
}
