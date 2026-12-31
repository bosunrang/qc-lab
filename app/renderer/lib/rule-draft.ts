import type { RuleSetting } from '../../shared/qc-api';

/** Thay đổi đang soạn của cấu hình luật chung, chỉ ghi khi bấm Lưu. `version`
 * là bản đã đọc lúc bắt đầu sửa. */
export interface RuleDraft { version: string; reset: boolean; changes: Record<string, boolean> }

const baseOn = (rule: RuleSetting, draft: RuleDraft | null) => draft?.reset ? rule.defaultOn : rule.on;

/** Trạng thái đang hiện của luật: thay đổi đang soạn, hoặc cấu hình đã lưu. */
export function draftRule(rule: RuleSetting, draft: RuleDraft | null) {
  const changed = !!draft && Object.hasOwn(draft.changes, rule.id);
  return { on: changed ? draft.changes[rule.id] : baseOn(rule, draft), custom: changed || (!draft?.reset && rule.custom) };
}

/** Không còn gì để lưu thì trả `null`, nên bật rồi tắt lại một luật không để lại nháp. */
const compact = (draft: RuleDraft): RuleDraft | null => draft.reset || Object.keys(draft.changes).length ? draft : null;

export function toggleRule(rule: RuleSetting, on: boolean, draft: RuleDraft | null, version: string): RuleDraft | null {
  const { [rule.id]: _old, ...changes } = draft?.changes ?? {};
  if (on !== baseOn(rule, draft)) changes[rule.id] = on;
  return compact({ version: draft?.version ?? version, reset: !!draft?.reset, changes });
}

export function resetRules(rules: readonly RuleSetting[], draft: RuleDraft | null, version: string): RuleDraft | null {
  return compact({ version: draft?.version ?? version, reset: rules.some(rule => rule.custom), changes: {} });
}
