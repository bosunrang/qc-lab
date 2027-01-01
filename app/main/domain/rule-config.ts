// Chính sách từng luật Westgard THEO TỪNG XÉT NGHIỆM. Cấu hình chung vẫn là
// boolean bật/tắt; ghi đè riêng xét nghiệm có đủ ba hành động:
// không dùng / cảnh báo / loại bỏ. Boolean cũ vẫn được đọc để dữ liệu đã lưu
// trước khi nâng cấp không bị mất nghĩa.
import { WG_RULES, WG_RULE_BY_ID, allowedRuleScopes, defaultRuleAction, defaultRuleScope, isAllowedRuleScope, ruleDefaultOn, type RuleScope } from './westgard-rules';

export type RuleAction = 'inactive' | 'alert' | 'reject';

/** Mọi thay đổi cấu hình luật chỉ áp cho lần chạy nhập sau thời điểm đổi
 * (GV2, `db/rule-config-history.ts`). Câu này đi vào nhật ký và lời nhắc ở
 * các màn hình cấu hình luật. */
export const NOT_RETROACTIVE_NOTE = 'Áp dụng cho các lần chạy nhập sau thời điểm này; kết luận của các lần chạy đã có giữ nguyên.';
export const RULE_ACTION_LABEL: Readonly<Record<RuleAction, string>> = Object.freeze({ inactive: 'không dùng', alert: 'cảnh báo', reject: 'loại bỏ' });
export type RuleActionsMap = Record<string, boolean | RuleAction>;

export function isRuleAction(value: unknown): value is RuleAction {
  return value === 'inactive' || value === 'alert' || value === 'reject';
}

export function parseRuleActions(json: string | null | undefined): RuleActionsMap {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: RuleActionsMap = {};
    for (const [ruleId, value] of Object.entries(parsed)) {
      if ((typeof value === 'boolean' || isRuleAction(value)) && WG_RULE_BY_ID[ruleId]) clean[ruleId] = value;
    }
    return clean;
  } catch {
    return {};
  }
}

export function serializeRuleActions(overrides: RuleActionsMap): string {
  return JSON.stringify(overrides);
}

/** Luật riêng của xét nghiệm được ưu tiên trước mặc định theo số mức QC.
 * Cấu hình chung chỉ còn trong lịch sử các lần chạy trước nâng cấp 33. */
export function makeIsOnLayered(globalRules: RuleActionsMap, overrides: RuleActionsMap, levelCount: number): (ruleId: string) => boolean {
  const actionOf = makeRuleActionLayered(globalRules, overrides, levelCount);
  return (ruleId: string) => actionOf(ruleId) !== 'inactive';
}

/** Phân giải đúng thứ tự: hành động riêng của xét nghiệm → trạng thái
 * chung → mặc định registry theo `levelCount` mức QC đang vận hành. `true`
 * cũ mang hành động mặc định của luật. */
export function makeRuleActionLayered(globalRules: RuleActionsMap, overrides: RuleActionsMap, levelCount: number): (ruleId: string) => RuleAction {
  return (ruleId: string) => {
    const override = overrides[ruleId];
    if (isRuleAction(override)) return override;
    if (typeof override === 'boolean') return defaultRuleAction(ruleId, override);
    const shared = globalRules[ruleId];
    if (isRuleAction(shared)) return shared;
    if (typeof shared === 'boolean') return defaultRuleAction(ruleId, shared);
    return defaultRuleAction(ruleId, ruleDefaultOn(ruleId, levelCount));
  };
}

/** Danh sách trạng thái luật trước khi áp dụng ngoại lệ của xét nghiệm. */
export function globalRuleList(globalRules: RuleActionsMap, levelCount: number): { id: string; on: boolean; custom: boolean }[] {
  const actionOf = makeRuleActionLayered(globalRules, {}, levelCount);
  return WG_RULES.map(id => ({
    id,
    on: actionOf(id) !== 'inactive',
    custom: Object.hasOwn(globalRules, id),
  }));
}

export type RuleScopesMap = Record<string, RuleScope>;

export function parseRuleScopes(json: string | null | undefined): RuleScopesMap {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: RuleScopesMap = {};
    for (const [ruleId, value] of Object.entries(parsed)) {
      // Chỉ giữ các phạm vi hợp lệ cho luật hiện tại.
      if (WG_RULE_BY_ID[ruleId] && isAllowedRuleScope(ruleId, value)) clean[ruleId] = value;
    }
    return clean;
  } catch {
    return {};
  }
}

export function serializeRuleScopes(overrides: RuleScopesMap): string {
  return JSON.stringify(overrides);
}

/** Phạm vi áp dụng luật (within/across/both) theo xét nghiệm, ghi đè lên mặc
 * định `defaultRuleScope()` (phụ thuộc số mức đang vận hành). Entry và
 * Westgard dùng kết quả này để tách hai kênh đánh giá từng mức/liên mức. */
export function makeScopeOf(overrides: RuleScopesMap, levelCount: number): (ruleId: string) => RuleScope {
  return (ruleId: string) => {
    const override = overrides[ruleId];
    return isAllowedRuleScope(ruleId, override) ? override : defaultRuleScope(ruleId, levelCount);
  };
}

/** Trả cả mặc định theo số mức QC và hành động, phạm vi đang áp dụng. */
export function effectiveRuleConfigList(
  overrides: RuleScopesMap, levelCount: number, globalRules: RuleActionsMap = {}, actionOverrides: RuleActionsMap = {},
): { id: string; scope: RuleScope; scopeMin: number; desc: string; allowedScopes: readonly RuleScope[]; defaultScope: RuleScope; defaultAction: RuleAction; action: RuleAction; runnable: boolean }[] {
  const scopeOf = makeScopeOf(overrides, levelCount);
  // `defaultAction` = phân giải KHI xét nghiệm không có ghi đè riêng, nên
  // truyền `{}` ở tham số overrides.
  const defaultActionOf = makeRuleActionLayered(globalRules, {}, levelCount);
  const actionOf = makeRuleActionLayered(globalRules, actionOverrides, levelCount);
  return WG_RULES.map(id => ({
    id,
    // Phạm vi đang áp có ít nhất một kênh chạy được với số mức hiện tại.
    // Vd R4s ở xét nghiệm 1 mức: vẫn bật nhưng không bao giờ vi phạm.
    runnable: allowedRuleScopes(id, levelCount).some(allowed => allowed === scopeOf(id) || scopeOf(id) === 'both'),
    scope: scopeOf(id),
    scopeMin: WG_RULE_BY_ID[id]?.scopeMin ?? 2,
    desc: WG_RULE_BY_ID[id]?.desc ?? '',
    // Chỉ phạm vi chạy được với số mức hiện tại (N7). `scope` vẫn là phạm vi
    // đang áp, kể cả phạm vi cũ không còn chạy được: đổi nó là việc của người
    // dùng, ghi phiên bản cấu hình mới, không tự sửa ngược (GV2).
    allowedScopes: allowedRuleScopes(id, levelCount),
    defaultScope: defaultRuleScope(id, levelCount),
    defaultAction: defaultActionOf(id),
    action: actionOf(id),
  }));
}

