import { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useManageStore } from '../../store/manage-store';
import { infoDialog, errorDialog, reasonDialog, reauthDialog, choiceDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { readTarget, syncTargetRange, targetFieldSelector, targetInputText } from '../../lib/target-range';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { formError, type FormError } from '../../lib/field-error';
import { useInvalidField } from '../../lib/useInvalidField';
import { normalizeSearch } from '../../lib/useTestSelection';
import { usePageDay } from '../../lib/useBusinessDay';
import { EmptyState, panelLabels, RequiredMark } from './shared';
import { DecimalInput } from '../../components/DecimalInput';
import { HostOnly } from '../../components/HostOnly';

// Giữ các ô nhập dở khi lọc, nhưng chỉ chọn và lưu những dòng đang hiện.
const visibleTargetRows = '.target-row:not(.is-filtered-out)';

export function TargetsTab() {
  const { tests, lots, panels, lotGroups: allLotGroups, instruments, levelsByTestId, loadLevels, plannedTargets, saveTargetMatrix } =
    useManageStore(useShallow(s => ({
      tests: s.tests, lots: s.lots, panels: s.panels, lotGroups: s.lotGroups, instruments: s.instruments,
      levelsByTestId: s.levelsByTestId, loadLevels: s.loadLevels, plannedTargets: s.plannedTargets, saveTargetMatrix: s.saveTargetMatrix,
    })));
  // Nhóm lô "Đã lưu trữ" (`active===0`)/"Đã dừng" (`status==='stopped'`)
  // không còn là nơi gán Mean/SD hợp lý — người dùng yêu cầu ẩn khỏi bảng
  // chọn của tab này (khác tab "Lô & Nhóm QC", nơi vẫn cần thấy MỌI nhóm để
  // quản lý/kích hoạt lại). "Dự kiến"/"Chưa dùng" vẫn hiện vì đây chính là
  // nơi gán Mean/SD lần đầu cho một nhóm mới.
  const lotGroups = allLotGroups.filter((group) => group.active !== 0 && group.status !== 'stopped');
  const today = usePageDay();
  const [panelId, setPanelId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [level, setLevel] = useState(1);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<FormError | null>(null);
  const errorId = useInvalidField(tableRef, error);
  const panel = panels.find(item => item.id === panelId) ?? panels[0];
  const panelNames = panelLabels(panels, instruments);
  const testsById = new Map(tests.map(test => [test.id, test]));
  const panelTests = panel?.testIds.flatMap(id => testsById.get(id) ?? []) ?? [];
  const search = normalizeSearch(query);
  useEffect(() => { setError(null); }, [panelId, groupId, level, query]);
  useEffect(() => {
    if (lotGroups.length && !lotGroups.some((group) => group.id === groupId)) setGroupId(lotGroups[0].id);
  }, [groupId, lotGroups]);
  useEffect(() => { panel?.testIds.forEach((id) => loadLevels(id)); }, [panel, loadLevels]);

  const selectedGroup = lotGroups.find((item) => item.id === groupId);
  const groupLots = useMemo(
    () => selectedGroup ? lots.filter(lot => selectedGroup.lotIds.includes(lot.id)) : [],
    [lots, selectedGroup],
  );

  const groupLevels = useMemo(() => [...new Set(groupLots.map((lot) => lot.level).filter((value) => Number.isFinite(value)))]
    .sort((left, right) => left - right), [groupLots]);
  const levelLots = groupLots.filter((lot) => lot.level === level);
  // Mức đang chọn phải luôn nằm trong các mức của nhóm lô: tự rơi về mức đầu
  // tiên khi mức hiện tại không còn hợp lệ, ví dụ vừa đổi sang nhóm lô chỉ có
  // Mức 2.
  useEffect(() => {
    if (!groupLevels.length) return;
    if (!groupLevels.includes(level)) setLevel(groupLevels[0]);
  }, [groupLevels, level]);

  /** Mean/SD DỰ KIẾN của đúng (xét nghiệm, mức, lô) — số đã nhập sẵn cho lô
   * chưa dùng, chờ "Kích hoạt nhóm lô". Khác `target` (cấu hình ĐANG CHẠY). */
  const plannedFor = (testId: string, lotId: string) =>
    plannedTargets.find((item) => item.test_id === testId && item.level === level && item.qc_lot_id === lotId);

  const rows = panelTests.map((test) => ({
    test,
    target: levelsByTestId[test.id]?.find((item) => item.level === level),
    matches: normalizeSearch(test.name).includes(search),
  }));
  const loaded = rows.every(({ test }) => levelsByTestId[test.id] !== undefined);
  const linked = rows.filter(({ target }) => target?.qc_lot_id && groupLots.some((lot) => lot.id === target.qc_lot_id)).length;
  const empty = rows.filter(({ target }) => !target?.qc_lot_id).length;
  const other = rows.length - linked - empty;
  const missing = rows.filter(({ target }) => target?.mean == null || target?.sd == null || target.sd <= 0).length;
  const lotNumbers = levelLots.map((lot) => lot.lot_no).join(' / ') || '—';

  function toggleTargetRow(box: HTMLInputElement) {
    const row = box.closest<HTMLElement>('.target-row');
    if (!row) return;
    row.querySelectorAll<HTMLInputElement>(`input[data-target-field]:not(${targetFieldSelector('use')})`)
      .forEach((input) => { input.disabled = !box.checked || row.dataset.lab === 'true'; });
  }

  function targetCheckAll(on: boolean) {
    tableRef.current?.querySelectorAll<HTMLInputElement>(`${visibleTargetRows} ${targetFieldSelector('use')}`).forEach((box) => {
      if (box.disabled) return;
      box.checked = on;
      toggleTargetRow(box);
    });
  }

  // Chỉ ghi dòng đang hiện và có thay đổi. Hàng bị khoá không phải là yêu cầu gỡ lô.
  async function saveLevel() {
    if (!tableRef.current || !loaded || saving) return;
    const rowEls = tableRef.current.querySelectorAll<HTMLElement>(visibleTargetRows);
    const picked: { testId: string; level: number; mean: number; sd: number; low: number | null; high: number | null; qcLotId: string; name: string; switching: boolean }[] = [];
    const unlink: { testId: string; level: number; mean: number | null; sd: number | null; low: number | null; high: number | null }[] = [];
    for (const row of rowEls) {
      const use = row.querySelector<HTMLInputElement>(targetFieldSelector('use'));
      const testId = row.getAttribute('data-test') || '';
      const lotId = row.getAttribute('data-lot') || '';
      const current = (levelsByTestId[testId] || []).find((item) => item.level === level);
      if (!use || use.disabled || !lotId) continue;
      if (use.checked && row.dataset.lab === 'true') continue;
      if (!use.checked) {
        if (current?.qc_lot_id && current.qc_lot_id === lotId) {
          unlink.push({ testId, level, mean: current.mean, sd: current.sd, low: current.low, high: current.high });
        }
        continue;
      }
      const test = testsById.get(testId);
      if (!test) continue;
      const result = readTarget(row, current?.qc_lot_id === lotId ? current : plannedFor(testId, lotId) ?? current);
      if (!result || 'error' in result) {
        const code = result?.error;
        const field = code === 'invalid-range' || code === 'invalid-limits'
          ? row.querySelector<HTMLInputElement>(targetFieldSelector('low'))?.value ? 'high' : 'low'
          : code === 'invalid-sd' || code === 'missing-sd' ? 'sd' : 'mean';
        setError(formError(result?.message ?? 'Nhập Mean và SD hoặc bỏ chọn xét nghiệm này.', `${field}:${testId}`));
        return;
      }
      // Không ghi lại giới hạn gợi ý nếu người dùng chỉ sửa dòng khác.
      if (current?.qc_lot_id === lotId && current.mean === result.mean && current.sd === result.sd
        && (!row.dataset.source || (current.low === result.low && current.high === result.high))) continue;
      picked.push({
        testId, level, mean: result.mean, sd: result.sd, low: result.low, high: result.high, qcLotId: lotId, name: test.name,
        switching: !!(current?.qc_lot_id && lotId && current.qc_lot_id !== lotId),
      });
    }
    if (!picked.length && !unlink.length) {
      await infoDialog('Các giá trị đang hiển thị trùng với dữ liệu đã lưu. Bạn không cần lưu lại.', { title: 'Mean/SD chưa thay đổi', type: 'info' });
      return;
    }

    const switching = picked.filter((item) => item.switching);
    const future = picked.filter(item => !levelsByTestId[item.testId]?.some(r => r.level === level && r.qc_lot_id === item.qcLotId));
    const liveEdits = picked.length - future.length;
    let mode: 'switch' | 'planned' = 'switch';
    // Lô chưa tới ngày mở chỉ khai trước được, chưa áp dụng ngay.
    const notOpen = future.some(item => (lots.find(lot => lot.id === item.qcLotId)?.opened ?? '') > today);
    if (switching.length || (future.length && (selectedGroup?.status === 'planned' || notOpen))) {
      const choice = await choiceDialog({
        title: `Áp dụng nhóm lô ${selectedGroup?.name || ''}?`,
        message: `Có ${switching.length} xét nghiệm đang dùng lô khác và ${future.length - switching.length} xét nghiệm chưa gán lô. Chọn cách lưu Mean/SD.`,
        options: [
          { key: 'planned', label: 'Dự kiến', variant: 'ghost', hint: `Lưu dự kiến ${future.length} dòng. Không áp dụng hoặc gỡ lô đang dùng.` },
          { key: 'switch', label: 'Chuyển qua nhóm lô này', variant: 'teal', hint: `Áp dụng ngay ${picked.length} dòng và gỡ ${unlink.length} liên kết lô. Nhóm cũ chỉ dừng khi không còn mức nào sử dụng.` },
        ],
      });
      if (!choice) return;
      mode = choice === 'planned' ? 'planned' : 'switch';
    }
    const planning = mode === 'planned';
    // Lô đã có kết quả QC thì số mới có thể là dải mới hoặc số khai lại cho đúng.
    const withPoints = new Set<string>();
    let correctionReason: string | null = null;
    if (!planning) {
      await Promise.all(picked.filter(item => !future.includes(item)).map(async item => {
        const live = (await window.qcApi.listTestLevels(item.testId)).find(row => row.level === level);
        if (live?.has_points && live.qc_lot_id === item.qcLotId) withPoints.add(item.testId);
      }));
    }
    if (withPoints.size) {
      const names = picked.filter(item => withPoints.has(item.testId)).map(item => item.name);
      const choice = await choiceDialog({
        title: 'Đổi dải hay đính chính?',
        message: `Đã có kết quả QC với lô này: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` và ${names.length - 5} xét nghiệm khác` : ''}. Chọn cách áp dụng Mean/SD mới.`,
        options: [
          { key: 'change', label: 'Đổi dải từ hôm nay', variant: 'teal', hint: 'Các ngày trước vẫn dùng dải cũ.' },
          { key: 'correct', label: 'Đính chính số khai sai', variant: 'ghost', hint: 'Áp dụng từ ngày bắt đầu của dải sai. Kết quả đã nhập giữ nguyên Mean/SD lúc nhập.' },
        ],
      });
      if (!choice) return;
      if (choice === 'correct') {
        correctionReason = await reasonDialog({ title: 'Đính chính Mean/SD', message: 'Số cũ không còn được dùng cho kết quả nhập sau này. Nhật ký vẫn ghi số trước và sau.',
          label: 'Lý do đính chính', minLength: 10, confirmLabel: 'Đính chính' });
        if (!correctionReason) return;
      }
    }
    const notice = planning
      ? `Lưu dự kiến ${future.length} dòng. Không áp dụng ngay hoặc gỡ lô.` + (liveEdits + unlink.length ? ` Có ${liveEdits + unlink.length} thay đổi trên lô hiện hành chưa được lưu.` : '')
      : `Áp dụng ngay ${picked.length} dòng và gỡ ${unlink.length} liên kết lô.`;
    if (!await reauthDialog({ title: 'Xác thực Mean/SD', message: notice + ' Nhập lại mật khẩu để lưu.' })) return;

    setSaving(true);
    try {
      const items = [
        ...(planning ? future : picked).map(item => ({ ...item, planned: planning })),
        ...(planning ? [] : unlink).map(item => ({ ...item, qcLotId: '', planned: false })),
      ].map(({ testId, qcLotId, planned, mean, sd, low, high }) => ({
        testId, qcLotId, planned, mean, sd, low, high,
        expectedLotId: levelsByTestId[testId]?.find(row => row.level === level)?.qc_lot_id ?? null,
        expectedLevelVersion: levelsByTestId[testId]?.find(row => row.level === level)?.edit_version ?? null,
        expectedPlanVersion: plannedFor(testId, qcLotId)?.edit_version ?? null,
        ...(correctionReason && qcLotId && withPoints.has(testId) ? { correctionReason } : {}),
      }));
      const result = await saveTargetMatrix({ level, items });
      if (!result.ok) {
        if (result.error.code === 'stale' || result.error.code === 'stale-lot') {
          // Đọc riêng để đối chiếu. Nạp đè vào kho dữ liệu sẽ xoá nháp đang sửa.
          const plans = await window.qcApi.listPlannedTargets();
          const conflicts = await Promise.all(items.map(async item => {
            const live = (await window.qcApi.listTestLevels(item.testId)).find(r => r.level === level);
            const plan = plans.find(r => r.test_id === item.testId && r.level === level && r.qc_lot_id === item.qcLotId);
            const changedPlan = (plan?.edit_version ?? null) !== item.expectedPlanVersion;
            if (!changedPlan && (live?.edit_version ?? null) === item.expectedLevelVersion) return '';
            const saved = changedPlan ? plan : live;
            const lot = lots.find(r => r.id === saved?.qc_lot_id)?.lot_no;
            return `${testsById.get(item.testId)?.name} · ${changedPlan ? 'Dự kiến' : 'Hiện hành'} · Lô ${lot ?? '—'} · Mean/SD mới ${saved?.mean ?? '—'}/${saved?.sd ?? '—'} · Nháp ${item.mean ?? '—'}/${item.sd ?? '—'}`;
          }));
          await errorDialog([result.error.message, ...conflicts.filter(Boolean), 'Nháp vẫn còn trên bảng. Mở lại thẻ Mean/SD để nạp dữ liệu mới.'].join('\n'), { title: 'Mean/SD đã thay đổi' });
          return;
        }
        await errorDialog(result.error.message, { title: 'Chưa lưu được Mean/SD' });
        return;
      }
      if (mode === 'planned') {
        await infoDialog(
          <>Đã lưu dự kiến mức {level} cho <strong>{result.data.saved} xét nghiệm</strong>. Để áp dụng, chọn <strong>{selectedGroup?.inUse ? 'Áp dụng dự kiến' : 'Kích hoạt nhóm lô'}</strong> trong thẻ <strong>Lô &amp; Nhóm QC</strong>.</>,
          { type: 'success', title: 'Đã lưu Mean/SD dự kiến' },
        );
        return;
      }
      showToast(`Đã lưu Mean/SD mức ${level} cho ${result.data.saved} xét nghiệm.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel target-matrix-panel">
      {!tests.length ? <EmptyState title="Chưa có xét nghiệm">Tạo xét nghiệm trước, sau đó quay lại nhập Mean/SD theo nhóm lô.</EmptyState> : <>
      <div className="target-selector target-config-selector">
        <div className="field">
          <label htmlFor="target-panel">Panel QC<RequiredMark /></label>
          <select id="target-panel" aria-required="true" title={panel && panelNames.get(panel.id)} value={panel?.id ?? ''} onChange={(e) => { setPanelId(e.target.value); setLevel(1); }}>
            {panels.length ? panels.map((item) => <option key={item.id} value={item.id}>{panelNames.get(item.id)}</option>) : <option value="">Chưa có panel</option>}
          </select>
        </div>
        <div className="field">
          <label htmlFor="target-lot-group">Nhóm lô QC<RequiredMark /></label>
          <select id="target-lot-group" aria-required="true" title={selectedGroup?.name} value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            {lotGroups.length ? lotGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>) : <option value="">Không tìm thấy nhóm lô QC phù hợp</option>}
          </select>
        </div>
      </div>
      {panel && selectedGroup ? <>
        <div className="target-level-toolbar">
          <div className="target-summary" role="status">
            <span>Lô <b className="target-level-lot">{lotNumbers}</b></span>
            {loaded && rows.length > 0 && <>
              <span className="target-linked-count">· {linked}/{rows.length} đã gán</span>
              {other > 0 && <span className="tag warn">{other} đang dùng lô khác</span>}
              {empty > 0 && <span className="tag warn">{empty} chưa gán lô</span>}
              {missing > 0 && <span className="tag warn">{missing} thiếu Mean/SD</span>}
            </>}
          </div>
          <input className="search-input" type="search" aria-label="Tìm xét nghiệm" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm xét nghiệm..." />
          <div className="dayseg" role="group" aria-label="Chọn mức QC">
            {groupLevels.map((item) => <button type="button" key={item} className={item === level ? 'on' : ''} aria-pressed={item === level} onClick={() => setLevel(item)}>Mức {item}</button>)}
          </div>
        </div>
          <HostOnly>
          <div className="target-table" ref={tableRef}>
            <FormErrorMessage rootRef={tableRef} error={error} id={errorId} />
            <div className="target-head"><span>Dùng</span><span>Xét nghiệm</span><span>Trung bình mục tiêu</span><span>Giới hạn dưới</span><span>Giới hạn trên</span><span>Độ lệch chuẩn</span><span>Trạng thái</span></div>
            {!rows.some(({ matches }) => matches) && <EmptyState size="compact" title={search ? 'Không tìm thấy xét nghiệm phù hợp' : 'Panel chưa có xét nghiệm'} />}
            {rows.map(({ test, target, matches }) => {
              const decimals = test.decimal_places ?? 2;
              const k = target?.range_k && target.range_k > 0 ? target.range_k : 2;
              const linkedLot = target ? groupLots.find((lot) => lot.id === target.qc_lot_id) : undefined;
              // Ưu tiên lô đang gắn; nếu chưa gắn thì chọn lô còn dùng đầu
              // tiên của mức. Lô `depleted` bị khoá.
              const rowLot = linkedLot || levelLots.find((lot) => !lot.depleted) || levelLots[0];
              const locked = !rowLot || !!rowLot.depleted || !loaded;
              // Số DỰ KIẾN (nếu có) là thứ phải hiện trong 4 ô, không phải số
              // của lô đang chạy: người dùng vào lại nhóm lô này chính là để
              // xem/sửa số mình đã chuẩn bị.
              const savedPlan = rowLot ? plannedFor(test.id, rowLot.id) : undefined;
              const planned = linkedLot ? undefined : savedPlan;
              const lab = !!linkedLot && target?.applied === 'lab';
              const status = !loaded
                ? <b className="tag none">Đang tải…</b>
                : locked
                ? <b className="tag none">Lô đã hết dùng</b>
                : lab
                ? <b className="tag ok" title="Chỉnh hoặc hoàn dải tại Nhập QC & Biểu đồ">Dải PXN{savedPlan ? ' · Còn dự kiến cũ' : ''}</b>
                : linkedLot && savedPlan
                ? <b className="tag warn" title="Đang hiển thị Mean/SD hiện hành. Lô này vẫn còn bản dự kiến cũ.">Đã gán · Còn dự kiến cũ</b>
                : planned
                ? <b className="tag warn">Dự kiến · chờ kích hoạt</b>
                : !target?.qc_lot_id
                ? <b className="tag none">Chưa gán</b>
                : linkedLot ? <b className="tag ok">Đã gán</b> : <b className="tag warn">Đang dùng {lots.find((lot) => lot.id === target.qc_lot_id)?.lot_no || 'lô khác'}</b>;
              // Các ô dùng defaultValue nên cần dựng lại khi đổi mức, lô hoặc số đã lưu.
              const lotId = rowLot?.id || '';
              const checked = !locked && (!target?.qc_lot_id || !!linkedLot || !!planned);
              const shown = planned ?? target;
              const shownMean = shown?.mean, shownSd = shown?.sd;
              const ready = shownMean != null && shownSd != null && shownSd > 0;
              const low = shown?.low ?? (ready ? Number((shownMean - k * shownSd).toPrecision(15)) : null);
              const high = shown?.high ?? (ready ? Number((shownMean + k * shownSd).toPrecision(15)) : null);
              const key = [test.id, level, lotId, locked, lab, !!planned, target?.qc_lot_id, shownMean, shownSd, low, high].join(':');
              return <div className={`target-row${matches ? '' : ' is-filtered-out'}`} key={key} data-test={test.id} data-lot={lotId} data-lab={lab} data-decimals={decimals} data-k={k}>
              <label className="lot-assay-check" title={locked ? 'Lô QC đã hết dùng' : ''}><input data-target-field="use" type="checkbox" disabled={locked} defaultChecked={checked} onChange={(e) => toggleTargetRow(e.currentTarget)} aria-label={`Dùng Mean/SD mức ${level} cho ${test.name}`} /><span /></label>
              <div className="lot-assay-name"><b title={test.name}>{test.name}</b><small>{test.unit || 'Chưa có đơn vị'}</small></div>
              <DecimalInput data-target-field="mean" data-field={`mean:${test.id}`} disabled={!checked || lab} defaultValue={targetInputText(shownMean, decimals)} placeholder="Trung bình" aria-label={`Trung bình mục tiêu mức ${level} – ${test.name}`} onChange={(e) => syncTargetRange(e.currentTarget, 'target')} />
              <DecimalInput data-target-field="low" data-field={`low:${test.id}`} disabled={!checked || lab} defaultValue={targetInputText(low, decimals)} placeholder="Giới hạn dưới" aria-label={`Giới hạn dưới mức ${level} – ${test.name}`} onChange={(e) => syncTargetRange(e.currentTarget, 'limits')} />
              <DecimalInput data-target-field="high" data-field={`high:${test.id}`} disabled={!checked || lab} defaultValue={targetInputText(high, decimals)} placeholder="Giới hạn trên" aria-label={`Giới hạn trên mức ${level} – ${test.name}`} onChange={(e) => syncTargetRange(e.currentTarget, 'limits')} />
              <DecimalInput data-target-field="sd" data-field={`sd:${test.id}`} disabled={!checked || lab} defaultValue={targetInputText(shownSd, decimals)} placeholder="Độ lệch chuẩn" aria-label={`Độ lệch chuẩn mức ${level} – ${test.name}`} onChange={(e) => syncTargetRange(e.currentTarget, 'target')} />
              <span>{status}</span>
            </div>;
            })}
          </div>
          <div className="modal-f target-actions">
            <button type="button" className="btn ghost" onClick={() => targetCheckAll(false)}>Bỏ chọn tất cả</button>
            <button type="button" className="btn ghost" onClick={() => targetCheckAll(true)}>Chọn tất cả</button>
            <button type="button" className="btn teal" disabled={saving || !loaded || !levelLots.some(lot => !lot.depleted)} onClick={saveLevel}>Lưu Mean/SD mức này</button>
          </div>
          </HostOnly>
      </> : <EmptyState title="Chưa đủ cấu hình">Chọn Panel QC và nhóm lô QC để nhập Mean/SD hàng loạt.</EmptyState>}
      </>}
    </div>
  );
}

// ---------------- Chuyển tiếp lô ----------------


