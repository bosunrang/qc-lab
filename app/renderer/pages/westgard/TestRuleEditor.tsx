import { useState } from 'react';
import type { TestRuleActionsInput, TestRuleSettings } from '../../../shared/qc-api';
import { RuleDrawer, type ReviewStep, type RuleEditorProps } from './WestgardRuleEditor';

type Rule = TestRuleSettings['rules'][number];
type Changes = TestRuleActionsInput['data']['changes'];
const options = ['', 'inactive', 'alert', 'reject'] as const;
export const actionLabels = { '': 'Mặc định Westgard', inactive: 'Không dùng', alert: 'Cảnh báo', reject: 'Loại bỏ' };
/** Cùng cách gọi với ô Phạm vi áp dụng ở Cấu hình chung. */
export const NOT_RUNNABLE_TEXT = 'Không chạy được với số mức hiện tại';
const saved = (rule: Rule) => rule.custom ? rule.action : '';
const describe = (rule: Rule, action: Changes[string]) =>
  action ? actionLabels[action] + ' · Riêng' : actionLabels[rule.defaultAction] + ' · Mặc định';

export function TestRuleEditor({ initial, live, error, reload, onClose }: RuleEditorProps<TestRuleSettings>) {
  const [base, setBase] = useState(initial);
  const [draft, setDraft] = useState<Changes>({});
  const { testId, testName, instrumentName, levelCount, rules, version } = base;
  const valueOf = (rule: Rule) => draft[rule.id] ?? saved(rule);
  const changed = rules.filter(rule => valueOf(rule) !== saved(rule));
  const custom = rules.filter(rule => valueOf(rule) !== '');
  const changes: Changes = Object.fromEntries(changed.map(rule => [rule.id, valueOf(rule)]));
  const different = live && (live.testId !== testId || live.instrumentId !== base.instrumentId);

  function compareLatest() {
    if (!live || different) return;
    // Giữ đúng các ô đã sửa, kể cả khi đã chọn bỏ thiết lập riêng.
    setDraft(changes);
    setBase(live);
  }

  function review(step: ReviewStep) {
    const resetting = step === 'reset';
    return <>
      <p>{resetting ? 'Các luật sau sẽ trở về mặc định theo số mức QC. Phạm vi từng mức và liên mức được giữ nguyên.'
        : step === 'discard' ? 'Các thay đổi sau sẽ bị bỏ.'
        : 'Chỉ áp dụng cho các lần chạy nhập sau khi lưu. Kết luận cũ được giữ nguyên.'}</p>
      <div className="wg-rule-table">
        <table aria-label="Đối chiếu thay đổi"><thead><tr>
          <th>Luật</th><th>{resetting ? 'Bản nháp' : 'Hiện tại'}</th><th>{step === 'discard' ? 'Bản nháp' : 'Sau khi lưu'}</th>
        </tr></thead>
          <tbody>{(resetting ? custom : changed).map(rule => <tr key={rule.id}>
            <td><b>{rule.id}</b></td>
            <td>{describe(rule, resetting ? valueOf(rule) : saved(rule))}</td>
            <td>{describe(rule, resetting ? '' : valueOf(rule))}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>;
  }

  return <RuleDrawer context={[testName, instrumentName, levelCount + ' mức QC'].filter(Boolean).join(' · ')}
    scope={'Chỉ áp dụng cho ' + testName + (instrumentName ? ' trên ' + instrumentName : '') + '.'}
    count={changed.length} ready={!!live && !different} stale={!!live && !different && live.version !== version}
    error={different ? 'Xét nghiệm hoặc máy đã thay đổi. Đóng bảng và chọn lại xét nghiệm.' : error}
    reload={reload} onClose={onClose} compareLatest={compareLatest} review={review}
    canReset={!!custom.length} resetLabel="Bỏ thiết lập riêng"
    reset={() => setDraft(Object.fromEntries(rules.map(rule => [rule.id, ''])))}
    saveLabel={'Lưu cho ' + testName}
    save={() => window.qcApi.saveTestRuleActions({ testId, expectedVersion: version, data: { changes } })}>
    <table className="wg-rule-matrix" aria-label={'Luật của ' + testName}>
      <thead><tr><th scope="col">Luật Westgard</th><th scope="col">Mặc định</th><th scope="col">Thiết lập riêng</th></tr></thead>
      <tbody>{rules.map(rule => {
        const modified = valueOf(rule) !== saved(rule);
        return <tr key={rule.id}>
          <td><b>{rule.id}</b>{modified && <span className="wg-rule-mark" aria-label="Chưa lưu"> *</span>}
            <div className="hint">{rule.desc}{!rule.runnable && ' · ' + NOT_RUNNABLE_TEXT}</div></td>
          <td><span className="wg-rule-caption hint" aria-hidden="true">Mặc định</span>{actionLabels[rule.defaultAction]}</td>
          <td className={modified ? 'wg-rule-delta' : undefined}>
            <span className="wg-rule-caption hint" aria-hidden="true">Thiết lập riêng</span>
            <select aria-label={'Hành động ' + rule.id} value={valueOf(rule)} onChange={event => {
              const value = options.find(option => option === event.currentTarget.value);
              if (value !== undefined) setDraft(previous => ({ ...previous, [rule.id]: value }));
            }}>
              {options.map(option => <option key={option} value={option}>{actionLabels[option]}</option>)}
            </select>
          </td>
        </tr>;
      })}</tbody>
    </table>
  </RuleDrawer>;
}
