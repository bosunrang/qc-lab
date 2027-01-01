// Một đường ghi luật Westgard riêng của xét nghiệm, dùng chung cho form Xét
// nghiệm, bảng sửa luật ở Phân tích Westgard và lệnh đổi từng luật. Nhiều luật
// trong một lần lưu tạo đúng một phiên bản lịch sử và một dòng nhật ký.
import type { Db } from '../db/sqlite-like';
import type { TestRuleChanges } from '../../shared/qc-api';
import { countOperationalLevels } from '../db/operational-levels';
import { recordRuleConfigChange } from '../db/rule-config-history';
import { NOT_RETROACTIVE_NOTE, RULE_ACTION_LABEL, isRuleAction, makeRuleActionLayered, parseRuleActions, parseRuleScopes, serializeRuleActions, serializeRuleScopes, type RuleActionsMap } from '../domain/rule-config';
import { WG_RULE_BY_ID, isAllowedRuleScope } from '../domain/westgard-rules';
import type { IpcResult } from './shared';
import type { WriteTx } from './write-command';

type RuleChangePlan = {
  /** Rỗng khi mọi giá trị trùng cấu hình đang lưu. */
  details: string[];
  actions: RuleActionsMap;
  write: (tx: WriteTx, changedBy: string) => void;
};

/** Lỗi dữ liệu phát hiện khi đang ghi, để huỷ cả giao dịch lưu xét nghiệm. */
export class RuleChangeError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

const invalid = (code: string, message: string) => ({ ok: false, error: { code, message } }) as const;

/** Kiểm toàn bộ thay đổi trước khi ghi; một luật sai thì không luật nào được đổi. */
export function planRuleChanges(db: Db, testId: string, changes: TestRuleChanges, levelCount = countOperationalLevels(db, testId)): IpcResult<RuleChangePlan> {
  const row = db.prepare(`SELECT t.name, i.name AS instrument_name, t.rule_actions_json, t.rule_scopes_json
    FROM tests t LEFT JOIN instruments i ON i.id=t.instrument_id WHERE t.id=?`).get(testId) as
    { name: string; instrument_name: string | null; rule_actions_json: string; rule_scopes_json: string } | undefined;
  if (!row) return invalid('not-found', 'Không tìm thấy xét nghiệm.');
  const before = { rules: parseRuleActions(row.rule_actions_json), scopes: parseRuleScopes(row.rule_scopes_json) };
  const after = { rules: { ...before.rules }, scopes: { ...before.scopes } };
  const actionOf = makeRuleActionLayered({}, before.rules, levelCount);
  const actionDetails: string[] = [], scopeDetails: string[] = [];

  for (const [id, value] of Object.entries(changes.actions ?? {})) {
    if (!Object.hasOwn(WG_RULE_BY_ID, id)) return invalid('invalid-rule', 'Mã luật không hợp lệ.');
    if (value !== '' && !isRuleAction(value)) return invalid('invalid-action', 'Hành động luật không hợp lệ.');
    const previous = Object.hasOwn(before.rules, id) ? actionOf(id) : '';
    if (previous === value) continue;
    if (value) after.rules[id] = value; else delete after.rules[id];
    const label = (action: typeof value) => action ? RULE_ACTION_LABEL[action] : 'theo mặc định Westgard';
    actionDetails.push(`Luật ${id}: ${label(previous)} → ${label(value)}.`);
  }
  for (const [id, value] of Object.entries(changes.scopes ?? {})) {
    if (!Object.hasOwn(WG_RULE_BY_ID, id)) return invalid('invalid-rule', 'Mã luật không hợp lệ.');
    if (value !== '' && !isAllowedRuleScope(id, value)) return invalid('invalid-scope', 'Phạm vi này không được hỗ trợ bởi luật Westgard đã chọn.');
    const previous = before.scopes[id] ?? '';
    if (previous === value) continue;
    // N7: kênh liên mức của luật cần đủ số mức đang vận hành; thiếu thì luật
    // không bao giờ chạy, nên không cho lưu.
    if (value !== '' && !isAllowedRuleScope(id, value, levelCount)) {
      return invalid('scope-needs-levels', `Luật ${id} xét chéo mức cần ít nhất ${WG_RULE_BY_ID[id].scopeMin} mức QC đang vận hành; xét nghiệm này có ${levelCount} mức.`);
    }
    if (value) after.scopes[id] = value; else delete after.scopes[id];
    const label = (scope: typeof value) => scope ? `phạm vi ${scope}` : 'phạm vi SOP khuyến nghị';
    scopeDetails.push(`Luật ${id}: ${label(previous)} → ${label(value)}.`);
  }

  const details = [...actionDetails, ...scopeDetails];
  return { ok: true, data: {
    details, actions: after.rules,
    write(tx, changedBy) {
      db.prepare('UPDATE tests SET rule_actions_json=?, rule_scopes_json=? WHERE id=?')
        .run(serializeRuleActions(after.rules), serializeRuleScopes(after.scopes), testId);
      recordRuleConfigChange(db, testId, before, after, changedBy);
      tx.audit(actionDetails.length ? 'Sửa cấu hình luật Westgard' : 'Sửa phạm vi luật Westgard',
        [...details, NOT_RETROACTIVE_NOTE].join(' '), [row.name, row.instrument_name].filter(Boolean).join(' · '));
      tx.changed(['tests', 'rule_config_history'], [testId]);
    },
  } };
}

/** Áp cùng thay đổi cho các xét nghiệm vừa lưu, trong giao dịch đang mở.
 * Máy vừa gán chưa có mức QC nên phạm vi luật xét theo số mức của máy nguồn. */
export function applyRuleChanges(db: Db, tx: WriteTx, testIds: readonly string[], changes: TestRuleChanges, changedBy: string, levelCount?: number): void {
  for (const testId of testIds) {
    const plan = planRuleChanges(db, testId, changes, levelCount);
    if (!plan.ok) throw new RuleChangeError(plan.error.code, plan.error.message);
    if (plan.data.details.length) plan.data.write(tx, changedBy);
  }
}
