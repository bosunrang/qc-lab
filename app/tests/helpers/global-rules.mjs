// Đổi cấu hình luật chung qua đúng lệnh lưu một lần của màn hình Westgard.
export const saveRules = (westgard, data, actor, expectedVersion = westgard.listRuleSettings().version) =>
  westgard.saveRuleSettings({ expectedVersion, data: { changes: {}, ...data } }, actor);
export const setRule = (westgard, ruleId, on, actor) => saveRules(westgard, { changes: { [ruleId]: on } }, actor);
export const resetRules = (westgard, actor) => saveRules(westgard, { reset: true }, actor);
