// Cấu hình chung — máy xét nghiệm, xét nghiệm (kể cả gán nhiều máy), mức QC
// với Mean/SD, phạm vi luật Westgard theo xét nghiệm và Panel QC. Tách khỏi
// `config-handlers.ts` ngày 2026-09-26 (kế hoạch kiến trúc C.1); tách thuần,
// không đổi hành vi. Renderer chỉ gọi các hàm này qua bảng thao tác IPC.
import type { Db } from '../db/sqlite-like';
// Kiểu dữ liệu trả về lấy từ HỢP ĐỒNG dùng chung, không khai lại: trước
// 2026-09-10 các hàm này khai `IpcResult<unknown>` nên renderer tin vào
// một hình dạng mà không gì bảo đảm.
import type { Instrument, PlannedTarget, QcPanel, TargetMatrixDraft, Test, TestLevel } from '../../shared/qc-api';
import { targetVersion, teaConfigVersion } from '../domain/target-version';
import { preparePlannedChanges } from './config-lot-handlers';
import { parallelTransitionConflict } from './parallel-columns';
import { cleanId, cleanText, uid, sameText } from '../domain/text-utils';
import { validateInstrument, validateTest, validateTestLevel, appendMeanSdHistory, firstRangeStart, rangeStartForLot, withoutLotHistory, validatePanel, type InstrumentInput, type TestInput, type PreparedTest, type TestLevelInput, type PanelInput } from '../domain/manage-validation';
import { parseRuleScopes, parseRuleActions, effectiveRuleConfigList } from '../domain/rule-config';
import type { RuleScope } from '../domain/westgard-rules';
import { countOperationalLevels, listOperationalLevels } from '../db/operational-levels';
import { isoLocalDate, viDate } from '../domain/local-date';
import { lotUnavailable } from '../domain/lot-target';
import { validateRangeReason } from '../domain/range-workflow';
import { type IpcResult, nowIso } from './shared';
import { sha256Hex } from '../domain/sha256';
import { checkEditVersion, writeCommand, type WriteSteps, type WriteTx } from './write-command';
import { recordCusumChange, type CusumConfig } from '../db/cusum-config-history';
import { NOT_RETROACTIVE_NOTE } from '../domain/rule-config';
import { RuleChangeError, applyRuleChanges, planRuleChanges } from './rule-changes';
import { commitKeepingRejectedRuns } from './pending-runs-guard';
import { nceRequiringLevel } from '../db/nce-evaluation';
import { isLotGroupInUse } from '../db/lot-groups';
import { hasLevelLotPoints, lockedPeriodWithin, usedLotHistory } from '../db/lot-correction';
import { LostRejectedRunsError, assertNoLostRejectedRuns, unrecordedRejectedRuns } from '../db/nce-evaluation';
import { preserveSigmaTeaHistory } from '../db/sigma-tea-history';

/** Ghi lịch sử ngưỡng CUSUM và trả mô tả thay đổi cho nhật ký. Rỗng khi
 * không đổi. */
function applyCusumChange(db: Db, testId: string, before: CusumConfig, after: Pick<PreparedTest, 'cusumOn' | 'cusumK' | 'cusumH'>, changedBy: string): string {
  const text = (on: boolean, k: number, h: number) =>
    `${on ? 'bật' : 'tắt'}, k = ${String(k).replace('.', ',')}, h = ${String(h).replace('.', ',')}`;
  const old = text(!!before.cusum_on, before.cusum_k, before.cusum_h), next = text(after.cusumOn, after.cusumK, after.cusumH);
  if (old === next) return '';
  const kept = recordCusumChange(db, testId, before, { cusum_on: after.cusumOn ? 1 : 0, cusum_k: after.cusumK, cusum_h: after.cusumH }, changedBy);
  return `CUSUM: ${old} → ${next}${kept ? ` (${NOT_RETROACTIVE_NOTE})` : ''}`;
}

export function createCatalogConfigHandlers(db: Db) {
  const lotGroupInUse = (lotIds: string[]): boolean => isLotGroupInUse(db, lotIds);

  // Các hồ sơ cũ tra máy và đơn vị theo test_id. Đổi trực tiếp sẽ gán
  // nhãn mới cho số cũ, kể cả kết quả đã huỷ và bản xem xét của kỳ khoá.
  function wouldRelabelHistory(id: string, oldMachine: unknown, oldUnit: unknown, next: PreparedTest) {
    if (oldMachine === next.instrumentId && String(oldUnit ?? '').normalize('NFC') === next.unit.normalize('NFC')) return false;
    return !!db.prepare(`SELECT 1 WHERE EXISTS (SELECT 1 FROM qc_points WHERE test_id=?)
      OR EXISTS (SELECT 1 FROM eqa_results WHERE test_id=?)
      OR EXISTS (SELECT 1 FROM sigma_data WHERE test_id=?)
      OR EXISTS (SELECT 1 FROM nce_records WHERE test_id=? OR EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(instrument_scope_json) THEN instrument_scope_json END, '$.tests') t
        WHERE t.type='object' AND json_extract(t.value,'$.id')=?))
      OR EXISTS (SELECT 1 FROM test_levels WHERE test_id=? AND (mean IS NOT NULL OR sd IS NOT NULL
        OR low IS NOT NULL OR high IS NOT NULL OR mfg_mean IS NOT NULL OR mfg_sd IS NOT NULL OR mean_sd_history_json<>'[]'))
      OR EXISTS (SELECT 1 FROM planned_targets WHERE test_id=?)
      OR EXISTS (SELECT 1 FROM lot_transitions tr
        JOIN json_each(CASE WHEN json_valid(tr.criteria_json) THEN tr.criteria_json END) criterion
        WHERE criterion.type='object' AND json_extract(criterion.value,'$.testId')=?)
      `).get(id, id, id, id, id, id, id, id);
  }
  const historyError = { ok: false, error: { code: 'test-history',
    message: 'Xét nghiệm đã có hồ sơ hoặc thông số QC. Giữ nguyên máy và đơn vị của dữ liệu cũ. Hãy tạo cấu hình mới nếu thay đổi máy hoặc đơn vị đo.' } } as const;

  function instrumentView(row: Instrument): Instrument {
    const { id, name, manufacturer, model, serial, section, active } = row;
    return { ...row, edit_version: sha256Hex(JSON.stringify([id, name, manufacturer, model, serial, section, active])) };
  }

  function readInstrument(id: string): Instrument | undefined {
    const row = db.prepare('SELECT * FROM instruments WHERE id=?').get(id) as Instrument | undefined;
    return row && instrumentView(row);
  }

  function listInstruments() {
    return (db.prepare('SELECT * FROM instruments ORDER BY name').all() as unknown as Instrument[]).map(instrumentView);
  }

  const saveInstrument = writeCommand(db, 'saveInstrument', 'admin', (w, input: { id?: string; expectedVersion?: unknown; data: InstrumentInput }): IpcResult<Instrument> => {
    const id = input.id || '';
    const existingNames = (db.prepare('SELECT name FROM instruments WHERE id != ?').all(id) as { name: string }[]).map(r => r.name);
    const result = validateInstrument(input.data, existingNames);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { name, manufacturer, model, serial, section, active } = result.data;
    if (id) {
      const existing = readInstrument(id);
      if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy máy xét nghiệm cần cập nhật.' } };
      const saved = w.commit((tx) => {
        checkEditVersion(input.expectedVersion, readInstrument(id)?.edit_version);
        db.prepare('UPDATE instruments SET name=?,manufacturer=?,model=?,serial=?,section=?,active=? WHERE id=?')
          .run(name, manufacturer, model, serial, section, active ? 1 : 0, id);
        const status = (enabled: boolean) => enabled ? 'Đang hoạt động' : 'Ngừng hoạt động';
        const changes = [[existing.name, name, 'Tên'], [existing.serial, serial, 'Sê-ri'], [existing.section, section, 'Khoa'],
          [status(existing.active === 1), status(active), 'Trạng thái']]
          .filter(([old, next]) => old !== next).map(([old, next, field]) => field + ': ' + (old || '—') + ' → ' + (next || '—'));
        tx.audit('Sửa máy xét nghiệm', ['Cập nhật máy ' + name, ...changes].join(' · '), name);
        tx.changed(['instruments']);
        return readInstrument(id)!;
      });
      return { ok: true, data: saved };
    }
    const newId = cleanId(uid());
    const saved = w.commit((tx) => {
      db.prepare('INSERT INTO instruments(id,name,manufacturer,model,serial,section,active) VALUES (?,?,?,?,?,?,?)')
        .run(newId, name, manufacturer, model, serial, section, active ? 1 : 0);
      tx.audit('Thêm máy xét nghiệm', `Tạo máy "${name}"`, name);
      tx.changed(['instruments']);
      return readInstrument(newId)!;
    });
    return { ok: true, data: saved };
  });

  const removeInstrument = writeCommand(db, 'removeInstrument', 'admin', (w, input: { id: unknown }): IpcResult<{ id: string }> => {
    const id = String(input.id || '');
    const existing = db.prepare('SELECT id, name FROM instruments WHERE id=?').get(id) as { id: string; name: string } | undefined;
    if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy máy xét nghiệm.' } };
    const testCount = (db.prepare('SELECT COUNT(*) AS n FROM tests WHERE instrument_id=?').get(id) as { n: number }).n;
    if (testCount > 0) return { ok: false, error: { code: 'in-use', message: `Máy đang gắn với ${testCount} xét nghiệm. Hãy chuyển các xét nghiệm này sang máy khác trước khi xoá.` } };
    const panelCount = (db.prepare('SELECT COUNT(*) AS n FROM qc_panels WHERE instrument_id=?').get(id) as { n: number }).n;
    if (panelCount > 0) return { ok: false, error: { code: 'in-use', message: `Máy đang gắn với ${panelCount} Panel QC. Hãy gỡ liên kết với các Panel QC này trước khi xoá.` } };
    if (db.prepare('SELECT 1 FROM instrument_events WHERE instrument_id=? LIMIT 1').get(id)) {
      return { ok: false, error: { code: 'in-use', message: 'Máy đã có ghi chép trong Sổ sự kiện máy nên không xoá được. Hãy bỏ chọn "Máy đang hoạt động" thay vì xoá.' } };
    }
    if (db.prepare('SELECT 1 FROM eqa_schedule_instruments WHERE instrument_id=? LIMIT 1').get(id)) {
      return { ok: false, error: { code: 'in-use', message: 'Máy đang có trong lịch Ngoại kiểm nên không xoá được. Hãy bỏ chọn "Máy đang hoạt động" thay vì xoá.' } };
    }
    w.commit((tx) => {
      db.prepare('DELETE FROM instruments WHERE id=?').run(id);
      tx.audit('Xoá máy xét nghiệm', `Xoá "${existing.name}"`, existing.name);
      tx.changed(['instruments']);
    });
    return { ok: true, data: { id } };
  });

  // Thứ tự hiển thị xét nghiệm (danh mục xét nghiệm, danh sách chọn trong
  // Panel QC...) LÀ thứ tự tạo (xét nghiệm thêm trước nằm trước). `ORDER BY
  // name` trước đây tự sắp lại theo alphabet, làm mất thứ tự đó. `rowid`
  // (ngầm định của SQLite cho bảng có PK dạng TEXT) chính là thứ tự chèn.
  function listTests() {
    return (db.prepare('SELECT * FROM tests ORDER BY rowid').all() as unknown as Test[])
      .map(row => ({ ...row, tea_version: teaConfigVersion(row) }));
  }

  /** Form danh mục mới cho phép gán một analyte vào nhiều máy. Mỗi máy vẫn
   * là một hàng `tests` riêng để Mean/SD, lô, điểm QC và Westgard không bị
   * trộn; `analyte_id` chỉ gom các hàng đó thành một mục ở giao diện. Gọi từ
   * `saveTest` (đã qua cổng quyền), ghi qua đúng lần ghi `w` của nó. */
  function saveTestAssignments(w: WriteSteps, input: { id?: string; data: TestInput }): IpcResult<Test> {
    // Giữ cùng thứ tự kiểm tra với `validateTest`: tên là bước đầu của form,
    // máy là bước sau. Mọi caller IPC đều phải nhận lỗi thiếu tên trước khi
    // nhận lỗi thiếu máy khi cả hai cùng trống.
    if (!cleanText(input.data.name).trim()) {
      return { ok: false, error: { code: 'missing-name', message: 'Nhập tên xét nghiệm.' } };
    }
    const instrumentIds = [...new Set((Array.isArray(input.data.instrumentIds) ? input.data.instrumentIds : [])
      .map(cleanId).filter(Boolean))];
    if (!instrumentIds.length) return { ok: false, error: { code: 'missing-instrument', message: 'Chọn ít nhất một máy xét nghiệm.' } };

    const instruments = db.prepare('SELECT id, section FROM instruments').all() as { id: string; section: string }[];
    const instrumentById = new Map(instruments.map(row => [row.id, row]));
    if (instrumentIds.some(instrumentId => !instrumentById.has(instrumentId))) {
      return { ok: false, error: { code: 'missing-instrument', message: 'Có máy xét nghiệm đã chọn không còn tồn tại.' } };
    }

    const assignmentIds = [...new Set((input.id && Array.isArray(input.data.assignmentIds) ? input.data.assignmentIds : [])
      .map(cleanId).filter(Boolean))];
    if (input.id && !assignmentIds.includes(input.id)) assignmentIds.push(input.id);
    // Nếu người dùng bấm "Thêm" rồi chọn một analyte đã có trên máy khác,
    // tự nối vào đúng danh mục hiện hữu thay vì tạo một nhóm trùng tên.
    let matchingAnalyte = '';
    if (!input.id) {
      // Thêm xét nghiệm chỉ tạo dòng trên máy đã chọn. Giữ mã danh mục chung
      // nhưng không đưa máy cũ vào tập sửa, kể cả khi tên và đơn vị khớp.
      const name = cleanText(input.data.name).trim();
      const unit = cleanText(input.data.unit).trim();
      const teaRefKey = cleanText(input.data.teaRefKey, 80).trim();
      const catalogMatches = db.prepare('SELECT analyte_id, name, unit, tea_ref_key FROM tests').all() as
        { analyte_id: string; name: string; unit: string; tea_ref_key: string }[];
      for (const row of catalogMatches) {
        const matchesCatalog = teaRefKey
          ? row.tea_ref_key === teaRefKey
          : sameText(row.name, name) && sameText(row.unit, unit);
        if (matchesCatalog && row.analyte_id) { matchingAnalyte = row.analyte_id; break; }
      }
    }
    const existingAssignments = assignmentIds.length
      ? db.prepare(`SELECT * FROM tests WHERE id IN (${assignmentIds.map(() => '?').join(',')})`).all(...assignmentIds) as Record<string, unknown>[]
      : [];
    if (input.id && !existingAssignments.some(row => row.id === input.id)) {
      return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy xét nghiệm cần cập nhật.' } };
    }

    // Máy đã có dữ liệu luôn được giữ lại. Việc gỡ một cấu hình máy phải đi
    // qua thao tác xoá có xác thực và cổng kỳ khoá, không được âm thầm xoá
    // điểm QC chỉ vì bỏ dấu tick trong một form cấu hình chung.
    const targetInstrumentIds = [...new Set([
      ...existingAssignments.map(row => String(row.instrument_id || '')),
      ...instrumentIds,
    ].filter(Boolean))];
    const managedIds = new Set(existingAssignments.map(row => String(row.id)));
    const prepared: { instrumentId: string; section: string; data: PreparedTest }[] = [];
    for (const instrumentId of targetInstrumentIds) {
      const duplicateRows = db.prepare('SELECT id, name, tea_ref_key FROM tests WHERE instrument_id=?').all(instrumentId) as
        { id: string; name: string; tea_ref_key: string }[];
      const outsideGroup = duplicateRows.filter(row => !managedIds.has(row.id));
      const result = validateTest({ ...input.data, instrumentId, section: instrumentById.get(instrumentId)?.section || '' },
        new Set(instrumentById.keys()), outsideGroup.map(row => row.name), outsideGroup.map(row => row.tea_ref_key).filter(Boolean));
      if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
      prepared.push({ instrumentId, section: instrumentById.get(instrumentId)?.section || '', data: result.data });
    }

    const firstExisting = existingAssignments[0];
    const analyteId = cleanId(matchingAnalyte) || cleanId(input.data.analyteId)
      || cleanId(firstExisting?.analyte_id)
      || cleanId(input.data.teaRefKey)
      || cleanId(uid());
    const savedIds: string[] = [];
    const preserveExisting = input.data.preserveExistingAssignments === true;
    if (!preserveExisting) for (const row of existingAssignments) {
      const next = prepared.find(item => item.instrumentId === row.instrument_id)?.data;
      if (next && input.data.unit === undefined) next.unit = String(row.unit ?? '');
      if (next && wouldRelabelHistory(String(row.id), row.instrument_id, row.unit, next)) return historyError;
    }
    // Form nhiều máy cũng có thể ngừng dùng các cấu hình đã có. Kiểm cả lần
    // lưu trong một giao dịch để không cập nhật dở các máy trước khi bị chặn.
    const leavesOperation = !preserveExisting && existingAssignments.some((row) => row.active
      && prepared.some((item) => item.instrumentId === row.instrument_id && !item.data.active));
    const commitAssignments = <R>(work: (tx: WriteTx) => R): IpcResult<R> => leavesOperation
      ? commitKeepingRejectedRuns(db, w, 'Ngừng sử dụng xét nghiệm này', work)
      : { ok: true, data: w.commit(work) };
    const saved = commitAssignments((tx) => {
      let preserved = 0;
      const sourceChanges: string[] = [], cusumChanges: string[] = [];
      // Máy gán thêm nhận cả luật riêng đang hiển thị trong form của máy nguồn.
      const origin = preserveExisting ? existingAssignments.find(row => row.id === input.id) : undefined;
      for (const item of prepared) {
        const current = existingAssignments.find(row => row.instrument_id === item.instrumentId);
        const d = item.data;
        if (current) {
          const currentId = String(current.id);
          if (!preserveExisting) {
            const source = input.data.operationalTeaSource == null ? String(current.operational_tea_source || '') : d.operationalTeaSource;
            preserved += preserveSigmaTeaHistory(db, currentId);
            const cusum = applyCusumChange(db, currentId, current as CusumConfig, d, w.actor.name || w.actor.username);
            if (cusum) cusumChanges.push(`${item.instrumentId}: ${cusum}`);
            if (source !== current.operational_tea_source) sourceChanges.push(`${item.instrumentId}: ${current.operational_tea_source || 'tự động'} → ${source || 'tự động'}`);
            db.prepare(`UPDATE tests SET analyte_id=?,name=?,instrument_id=?,unit=?,decimal_places=?,tea=?,section=?,
              tea_source=?,tea_ref_key=?,operational_tea_source=?,method=?,reagent=?,cusum_on=?,cusum_k=?,cusum_h=?,active=? WHERE id=?`)
              .run(analyteId, d.name, item.instrumentId, d.unit, d.decimalPlaces, d.tea, item.section,
                source || d.teaSource, d.teaRefKey, source, d.method, d.reagent, d.cusumOn ? 1 : 0, d.cusumK, d.cusumH, d.active ? 1 : 0, currentId);
          }
          savedIds.push(currentId);
        } else {
          const newId = cleanId(uid());
          db.prepare(`INSERT INTO tests(id,analyte_id,name,instrument_id,unit,decimal_places,tea,section,tea_source,tea_ref_key,operational_tea_source,method,reagent,cusum_on,cusum_k,cusum_h,active,rule_actions_json,rule_scopes_json)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
            .run(newId, analyteId, d.name, item.instrumentId, d.unit, d.decimalPlaces, d.tea, item.section,
              d.teaSource, d.teaRefKey, d.operationalTeaSource, d.method, d.reagent, d.cusumOn ? 1 : 0, d.cusumK, d.cusumH, d.active ? 1 : 0,
              String(origin?.rule_actions_json || '{}'), String(origin?.rule_scopes_json || '{}'));
          db.prepare('INSERT INTO test_levels(id,test_id,level) VALUES (?,?,1)').run(`${newId}:1`, newId);
          savedIds.push(newId);
        }
      }
      const action = preserveExisting ? 'Gán thêm máy xét nghiệm' : existingAssignments.length ? 'Sửa xét nghiệm' : 'Thêm xét nghiệm';
      const detail = preserveExisting
        ? `Gán thêm máy cho xét nghiệm "${prepared[0].data.name}"`
        : `${existingAssignments.length ? 'Cập nhật' : 'Tạo'} xét nghiệm "${prepared[0].data.name}" trên ${savedIds.length} máy`;
      tx.audit(action, `${detail}${sourceChanges.length ? `; nguồn TEa vận hành: ${sourceChanges.join('; ')}` : ''}${cusumChanges.length ? `; ${cusumChanges.join('; ')}` : ''}${preserved ? `; giữ TEa của ${preserved} kỳ cũ` : ''}`, prepared[0].data.name);
      if (input.data.rules) {
        // Khi gán thêm máy, cấu hình của các máy đã có được giữ nguyên.
        const kept = new Set(preserveExisting ? existingAssignments.map(row => String(row.id)) : []);
        applyRuleChanges(db, tx, savedIds.filter(id => !kept.has(id)), input.data.rules, w.actor.name || w.actor.username,
          origin ? countOperationalLevels(db, String(origin.id)) : undefined);
      }
      tx.changed(preserved ? ['tests', 'test_levels', 'sigma_data'] : ['tests', 'test_levels'], savedIds);
      const representativeId = input.id && savedIds.includes(input.id) ? input.id : savedIds[0];
      return db.prepare('SELECT * FROM tests WHERE id=?').get(representativeId) as Test;
    });
    if (!saved.ok) return saved;
    return { ok: true, data: { ...saved.data, assignment_ids: savedIds } };
  }

  const saveTest = writeCommand(db, 'saveTest', 'admin', (w, input: { id?: string; data: TestInput }): IpcResult<Test> => {
    const expected = input.data.rules?.expected;
    if (input.id && input.data.rules) {
      // Mở form rồi người khác đổi luật thì báo lại, không ghi đè.
      const row = db.prepare('SELECT rule_actions_json, rule_scopes_json FROM tests WHERE id=?').get(input.id) as
        { rule_actions_json: string; rule_scopes_json: string } | undefined;
      if (row) checkEditVersion(JSON.stringify([expected?.actions, expected?.scopes]), JSON.stringify([row.rule_actions_json, row.rule_scopes_json]));
    }
    if (input.id && input.data.expectedTeaVersion !== undefined) {
      // Six Sigma và máy khác cùng sửa nguồn TEa: không ghi lại nguồn cũ của form.
      const row = db.prepare('SELECT * FROM tests WHERE id=?').get(input.id) as Test | undefined;
      if (row) checkEditVersion(input.data.expectedTeaVersion, teaConfigVersion(row));
    }
    try {
      return saveTestWithRules(w, input);
    } catch (error) {
      if (error instanceof RuleChangeError) return { ok: false, error: { code: error.code, message: error.message } };
      throw error;
    }
  });

  /** Xét nghiệm và luật Westgard của nó ghi trong một giao dịch: luật không
   * lưu được thì xét nghiệm cũng không đổi. */
  function saveTestWithRules(w: WriteSteps, input: { id?: string; data: TestInput }): IpcResult<Test> {
    const changedBy = w.actor.name || w.actor.username;
    if (Array.isArray(input.data.instrumentIds)) return saveTestAssignments(w, input);
    const id = input.id || '';
    const knownInstrumentIds = new Set((db.prepare('SELECT id FROM instruments').all() as { id: string }[]).map(r => r.id));
    const instrumentId = cleanId(input.data.instrumentId);
    const existingTests = db.prepare('SELECT name, tea_ref_key FROM tests WHERE id != ? AND instrument_id=?').all(id, instrumentId) as
      { name: string; tea_ref_key: string }[];
    const result = validateTest(input.data, knownInstrumentIds,
      existingTests.map(row => row.name), existingTests.map(row => row.tea_ref_key).filter(Boolean));
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { name, unit, decimalPlaces, tea, section, teaSource, teaRefKey, operationalTeaSource, method, reagent, cusumOn, cusumK, cusumH, active } = result.data;
    if (id) {
      const existing = db.prepare('SELECT id, instrument_id, unit, active, operational_tea_source, cusum_on, cusum_k, cusum_h FROM tests WHERE id=?').get(id) as
        ({ id: string; instrument_id: string; unit: string; active: number; operational_tea_source: string } & CusumConfig) | undefined;
      if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy xét nghiệm cần cập nhật.' } };
      const unit = input.data.unit === undefined ? existing.unit : result.data.unit;
      if (wouldRelabelHistory(id, existing.instrument_id, existing.unit, { ...result.data, unit })) return historyError;
      const source = input.data.operationalTeaSource == null ? existing.operational_tea_source : operationalTeaSource;
      let removedPanelMemberships = 0;
      // Ngừng dùng hoặc đổi máy đưa xét nghiệm ra khỏi vận hành: giữ lần chạy
      // bị loại chưa lập hồ sơ NCE (R03). Sửa thông tin khác không cần đọc hàng chờ.
      const leavesOperation = (!!existing.active && !active) || existing.instrument_id !== result.data.instrumentId;
      const pendingBefore = leavesOperation ? unrecordedRejectedRuns(db) : new Map();
      try {
        w.commit((tx) => {
          const preserved = preserveSigmaTeaHistory(db, id);
          db.prepare(`UPDATE tests SET name=?,instrument_id=?,unit=?,decimal_places=?,tea=?,section=?,
            tea_source=?,tea_ref_key=?,operational_tea_source=?,method=?,reagent=?,cusum_on=?,cusum_k=?,cusum_h=?,active=? WHERE id=?`)
            .run(name, result.data.instrumentId, unit, decimalPlaces, tea, section,
              source || teaSource, teaRefKey, source, method, reagent, cusumOn ? 1 : 0, cusumK, cusumH, active ? 1 : 0, id);
          if (existing.instrument_id !== result.data.instrumentId) {
            removedPanelMemberships = Number(db.prepare(`DELETE FROM qc_panel_tests
              WHERE test_id=? AND panel_id IN (SELECT id FROM qc_panels WHERE instrument_id!=?)`)
              .run(id, result.data.instrumentId).changes);
          }
          assertNoLostRejectedRuns(db, pendingBefore, active ? 'Đổi máy của xét nghiệm này' : 'Ngừng sử dụng xét nghiệm này');
          const cusum = applyCusumChange(db, id, existing, result.data, changedBy);
          tx.audit('Sửa xét nghiệm', `Cập nhật xét nghiệm "${name}"${cusum ? `; ${cusum}` : ''}${source !== existing.operational_tea_source ? `; nguồn TEa vận hành: ${existing.operational_tea_source || 'tự động'} → ${source || 'tự động'}` : ''}${preserved ? `; giữ TEa của ${preserved} kỳ cũ` : ''}`, name);
          if (input.data.rules) applyRuleChanges(db, tx, [id], input.data.rules, changedBy);
          tx.changed(['tests', ...(removedPanelMemberships ? ['qc_panels', 'qc_panel_tests'] : []), ...(preserved ? ['sigma_data'] : [])], [id]);
        });
      } catch (e) {
        if (e instanceof RuleChangeError) throw e;
        return { ok: false, error: { code: e instanceof LostRejectedRunsError ? e.code : 'save-failed', message: e instanceof Error ? e.message : 'Cập nhật xét nghiệm thất bại.' } };
      }
      return { ok: true, data: db.prepare('SELECT * FROM tests WHERE id=?').get(id) };
    }
    const newId = cleanId(uid());
    try {
      w.commit((tx) => {
        db.prepare(`INSERT INTO tests(id,name,instrument_id,unit,decimal_places,tea,section,tea_source,tea_ref_key,operational_tea_source,method,reagent,cusum_on,cusum_k,cusum_h,active)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(newId, name, result.data.instrumentId, unit, decimalPlaces, tea, section, teaSource, teaRefKey, operationalTeaSource, method, reagent, cusumOn ? 1 : 0, cusumK, cusumH, active ? 1 : 0);
        db.prepare('INSERT INTO test_levels(id,test_id,level) VALUES (?,?,1)').run(`${newId}:1`, newId);
        tx.audit('Thêm xét nghiệm', `Tạo xét nghiệm "${name}"`, name);
        if (input.data.rules) applyRuleChanges(db, tx, [newId], input.data.rules, changedBy);
        tx.changed(['tests'], [newId]);
      });
    } catch (e) {
      if (e instanceof RuleChangeError) throw e;
      return { ok: false, error: { code: 'save-failed', message: e instanceof Error ? e.message : 'Tạo xét nghiệm thất bại.' } };
    }
    return { ok: true, data: db.prepare('SELECT * FROM tests WHERE id=?').get(newId) };
  }

  /** Mọi mức đã khai của xét nghiệm, kèm cờ `operational` = mức có thuộc
   * THIẾT KẾ QC ĐANG VẬN HÀNH không (`operational-levels.ts`, nguồn dùng
   * chung với Nhập QC và Phân tích Westgard).
   *
   * Cờ này tồn tại vì trang Six Sigma từng đếm mức bằng chính danh sách thô
   * này — không cổng nhóm lô nào — rồi lấy con số đó chọn bảng Westgard Sigma
   * Rules. Một mức gắn lô thuộc nhóm ĐÃ DỪNG vẫn được đếm, nên cùng một xét
   * nghiệm mà thẻ Sigma nói 2 mức còn thẻ Westgard nói 1 mức. Danh sách vẫn
   * trả VỀ ĐỦ (Bảng Mean/SD và Lịch sử cần thấy cả mức đã dừng); chỗ nào cần
   * "thiết kế QC đang chạy" thì lọc theo cờ. */
  function listTestLevels(testId: string) {
    const rows = db.prepare('SELECT tl.*, l.lot_no FROM test_levels tl LEFT JOIN qc_lots l ON l.id=tl.qc_lot_id WHERE tl.test_id=? ORDER BY tl.level')
      .all(testId) as (TestLevel & { lot_no: string | null })[];
    const operational = new Set(listOperationalLevels(db, testId).map((row) => row.level));
    return rows.map(({ lot_no, ...row }): TestLevel => ({ ...row, edit_version: targetVersion(row)!, operational: operational.has(row.level) ? 1 : 0,
      has_points: lot_no && hasLevelLotPoints(db, testId, row.level, lot_no) ? 1 : 0 }));
  }


  function syncLotGroupStatusAfterMove(fromLotId: string, toLotId: string, at: string): void {
    const groupIdOf = (lotId: string) => (db.prepare('SELECT group_id FROM qc_lots WHERE id=?').get(lotId) as { group_id: string | null } | undefined)?.group_id || '';
    const fromGroup = groupIdOf(fromLotId);
    const toGroup = groupIdOf(toLotId);
    if (fromGroup && fromGroup !== toGroup) {
      const remaining = (db.prepare('SELECT id FROM qc_lots WHERE group_id=?').all(fromGroup) as { id: string }[]).map((r) => r.id);
      if (!lotGroupInUse(remaining)) db.prepare("UPDATE lot_groups SET status='stopped', stopped_at=? WHERE id=?").run(at, fromGroup);
    }
    if (toGroup) db.prepare("UPDATE lot_groups SET status='', stopped_at='' WHERE id=? AND status<>''").run(toGroup);
  }

  type LevelChange = { lotWillChange: boolean; apply: (tx: WriteTx) => TestLevel };

  function prepareLevelChange(input: { testId: string; data: TestLevelInput }): IpcResult<LevelChange> {
    const testId = cleanId(input.testId);
    const test = db.prepare('SELECT id,name FROM tests WHERE id=?').get(testId) as { id: string; name: string } | undefined;
    if (!test) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy xét nghiệm.' } };
    const result = validateTestLevel(input.data);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { level, mean, sd, low, high, qcLotId } = result.data;
    const selectedLot = qcLotId ? db.prepare('SELECT id, lot_no, level, depleted, opened, exp FROM qc_lots WHERE id=?').get(qcLotId) as
      { id: string; lot_no: string; level: number; depleted: number; opened: string; exp: string } | undefined : undefined;
    if (qcLotId) {
      if (!selectedLot) return { ok: false, error: { code: 'missing-lot', message: 'Không tìm thấy lô QC đã chọn.' } };
      if (selectedLot.level !== level) {
        return { ok: false, error: { code: 'wrong-lot-level', message: `Lô QC đã chọn thuộc Mức ${selectedLot.level}, không thể gán cho Mức ${level}.` } };
      }
      // Lô đã hết dùng bị khoá toàn bộ hàng, không gán Mean/SD mới.
      if (selectedLot.depleted) return { ok: false, error: { code: 'depleted-lot', message: 'Lô QC đã hết dùng, không thể gán Mean/SD mới.' } };
    }
    const levelId = `${testId}:${level}`;
    const existing = db.prepare('SELECT id, mean, sd, low, high, qc_lot_id, mfg_mean, mfg_sd, applied, mean_sd_history_json, mean_sd_effective_from FROM test_levels WHERE id=?').get(levelId) as
      { id: string; mean: number | null; sd: number | null; low: number | null; high: number | null; qc_lot_id: string | null; mfg_mean: number | null; mfg_sd: number | null; applied: 'mfg' | 'lab'; mean_sd_history_json: string; mean_sd_effective_from: string } | undefined;
    // UPSERT theo (testId, level): mọi xét nghiệm luôn có sẵn Mức 1 tự tạo
    // lúc thêm xét nghiệm (không có Mean/SD) — lưu lại Mean/SD cho MỘT mức
    // đã tồn tại là cập nhật, không phải tạo mới; mức KHÁC chưa có thì tạo mới.
    // Trang "Lịch sử dữ liệu" đọc `mean_sd_history_json` — chốt giá trị CŨ
    // vào lịch sử trước khi ghi đè, không âm thầm mất dấu vết thay đổi target.
    const today = isoLocalDate();
    const rangeChanged = !!existing && (existing.mean !== mean || existing.sd !== sd || existing.low !== low || existing.high !== high);
    const sameLotEdit = rangeChanged && !!selectedLot && existing.qc_lot_id === selectedLot.id;
    if (sameLotEdit && existing.applied === 'lab') {
      return { ok: false, error: { code: 'lab-range-protected', message: 'Lô đang dùng dải PXN. Vào Nhập QC & Biểu đồ để thiết lập lại dải hoặc hoàn dải trước khi sửa Mean/SD.' } };
    }
    // Đổi lô của một mức đưa lô cũ ra khỏi vận hành: giữ lần chạy bị loại chưa
    // lập hồ sơ NCE trong hàng chờ (R03). Chỉ sửa Mean/SD thì không phải đọc hàng chờ.
    const lotWillChange = (existing?.qc_lot_id ?? null) !== (qcLotId || null);
    if (lotWillChange && !qcLotId) {
      const owner = nceRequiringLevel(db, testId, level);
      if (owner) return { ok: false, error: { code: 'nce-required-level',
        message: `Hồ sơ ${owner} cần M${level} để xác minh. Giữ mức này hoặc gán lô khác cùng mức trước khi cho hoạt động trở lại.` } };
    }
    const unavailable = lotWillChange && selectedLot ? lotUnavailable(selectedLot, today) : null;
    if (unavailable) return { ok: false, error: unavailable };
    // Lô chưa có điểm QC thì sửa số là đính chính. Đã có điểm thì mặc định là
    // đổi dải từ hôm nay, chỉ đính chính khi người dùng chọn và nêu lý do.
    const unusedRange = sameLotEdit && !hasLevelLotPoints(db, testId, level, selectedLot!.lot_no);
    const correctedFrom = sameLotEdit ? existing.mean_sd_effective_from || selectedLot!.opened : '';
    let correctionReason = '';
    if (sameLotEdit && !unusedRange && input.data.correctionReason !== undefined) {
      const reason = validateRangeReason(input.data.correctionReason, 10);
      if (!reason) return { ok: false, error: { code: 'missing-reason', message: 'Nhập lý do đính chính, ít nhất 10 ký tự.' } };
      const locked = lockedPeriodWithin(db, correctedFrom, today);
      if (locked) return { ok: false, error: { code: 'period-locked',
        message: `Chưa đính chính được "${test.name}" mức ${level}: dải này áp dụng${correctedFrom ? ` từ ${viDate(correctedFrom)}` : ''}, trong đó kỳ ${locked.slice(5)}/${locked.slice(0, 4)} đã khoá. Hãy đổi dải từ hôm nay hoặc mở khoá kỳ trước.` } };
      correctionReason = reason;
    }
    const valueText = (row: { mean: number | null; sd: number | null; low: number | null; high: number | null }) =>
      `Mean=${row.mean ?? '—'} SD=${row.sd ?? '—'}${row.low != null || row.high != null ? ` giới hạn ${row.low ?? '—'} đến ${row.high ?? '—'}` : ''}`;
    const apply = (tx: WriteTx) => {
      if (existing) {
        const lotChanged = existing.qc_lot_id !== (qcLotId || null);
        const changed = lotChanged || rangeChanged;
        const oldLot = existing.qc_lot_id ? db.prepare('SELECT lot_no, opened, exp FROM qc_lots WHERE id=?').get(existing.qc_lot_id) as
          { lot_no: string; opened: string; exp: string } | undefined : undefined;
        const history = lotChanged && selectedLot
          ? usedLotHistory(db, testId, level, selectedLot, { mean, sd }, existing.mean_sd_history_json) : existing.mean_sd_history_json;
        const nextEffectiveFrom = lotChanged
          ? selectedLot ? rangeStartForLot(history, selectedLot, { mean, sd }, selectedLot.opened || today, today) : today
          : unusedRange ? firstRangeStart(history, selectedLot!.id) || correctedFrom || today
          : correctionReason ? correctedFrom
          : changed ? today : (existing.mean_sd_effective_from || selectedLot?.opened || today);
        // Đính chính không đưa số khai sai vào lịch sử. Nhật ký vẫn ghi số trước và sau.
        const historyJson = unusedRange ? withoutLotHistory(history, selectedLot!.id)
          : changed && !correctionReason
          ? appendMeanSdHistory(history, {
            mean: existing.mean, sd: existing.sd, low: existing.low, high: existing.high,
            qcLotId: existing.qc_lot_id || '', lot: oldLot?.lot_no || '',
            effectiveFrom: existing.mean_sd_effective_from || oldLot?.opened || '',
            effectiveTo: today,
            source: existing.applied,
          }, nowIso())
          : history;
        // Nếu đang dùng dải NSX, giá trị vừa lưu là mốc để quy trình
        // "Hoàn dải" phục hồi; dải PXN giữ nguyên mốc NSX dự phòng.
        const applied = lotChanged ? 'mfg' : existing.applied;
        const mfgMean = applied === 'mfg' ? mean : existing.mfg_mean;
        const mfgSd = applied === 'mfg' ? sd : existing.mfg_sd;
        db.prepare('UPDATE test_levels SET mean=?,sd=?,low=?,high=?,qc_lot_id=?,mfg_mean=?,mfg_sd=?,applied=?,mean_sd_history_json=?,mean_sd_effective_from=? WHERE id=?')
          .run(mean, sd, low, high, qcLotId || null, mfgMean, mfgSd, applied, historyJson, nextEffectiveFrom, levelId);
      } else {
        db.prepare("INSERT INTO test_levels(id,test_id,level,mean,sd,low,high,qc_lot_id,mfg_mean,mfg_sd,applied,mean_sd_effective_from) VALUES (?,?,?,?,?,?,?,?,?,?,'mfg',?)")
          .run(levelId, testId, level, mean, sd, low, high, qcLotId || null, mean, sd, selectedLot?.opened || today);
      }
      // Lô vừa trở thành lô ĐANG DÙNG thì Mean/SD đã nhập sẵn cho đúng lô đó
      // hết nghĩa — giữ lại sẽ thành số mồ côi, và lần kích hoạt nhóm sau đó
      // áp đè một giá trị cũ hơn cả giá trị vừa lưu.
      if (qcLotId) db.prepare('DELETE FROM planned_targets WHERE test_id=? AND level=? AND qc_lot_id=?').run(testId, level, qcLotId);
      if (qcLotId && existing?.qc_lot_id !== qcLotId) {
        syncLotGroupStatusAfterMove(existing?.qc_lot_id || '', qcLotId, today);
      }
      tx.audit(existing ? 'Sửa mức QC' : 'Thêm mức QC', `Mức ${level} của xét nghiệm "${test.name}": ${rangeChanged ? `${valueText(existing)} → ` : ''}${valueText({ mean, sd, low, high })}`
        + (unusedRange || correctionReason ? `; đính chính số khai sai của lô ${selectedLot!.lot_no}, giữ ngày bắt đầu hiệu lực` : '')
        + (correctionReason ? `. Lý do: ${correctionReason}` : ''), test.name);
      const row = db.prepare('SELECT * FROM test_levels WHERE id=?').get(levelId) as TestLevel;
      return { ...row, edit_version: targetVersion(row)! };
    };
    return { ok: true, data: { lotWillChange, apply } };
  }

  const saveTestLevel = writeCommand(db, 'saveTestLevel', 'admin', (w, input: { testId: string; data: TestLevelInput }): IpcResult<TestLevel> => {
    const change = prepareLevelChange(input);
    if (!change.ok) return change;
    const apply = (tx: WriteTx) => {
      const row = change.data.apply(tx);
      tx.changed(['test_levels', 'lot_groups', 'planned_targets'], [row.test_id]);
      return row;
    };
    return change.data.lotWillChange
      ? commitKeepingRejectedRuns(db, w, 'Đổi lô QC của mức này', apply)
      : { ok: true, data: w.commit(apply) };
  });

  // Một lần xác nhận trên bảng tương ứng với một giao dịch, kể cả khi vừa
  // đặt dự kiến cho lô mới vừa gán hoặc gỡ các xét nghiệm khác.
  const saveTargetMatrix = writeCommand(db, 'saveTargetMatrix', 'admin', (w, input: TargetMatrixDraft): IpcResult<{ saved: number }> => {
    if (!Number.isInteger(input?.level) || input.level < 1 || input.level > 6 || !Array.isArray(input.items) || !input.items.length) {
      return { ok: false, error: { code: 'invalid-matrix', message: 'Chọn mức QC và các xét nghiệm cần lưu.' } };
    }
    const seen = new Set<string>();
    const changes: LevelChange[] = [];
    const liveIds: string[] = [];
    const planned = [];
    const currentLot = db.prepare('SELECT qc_lot_id FROM test_levels WHERE test_id=? AND level=?');
    for (const item of input.items) {
      const testId = cleanId(item?.testId);
      if (!testId || seen.has(testId) || typeof item.planned !== 'boolean' || typeof item.qcLotId !== 'string'
        || ![item.expectedLevelVersion, item.expectedPlanVersion].every(value => value === null || typeof value === 'string')
        || ![item.mean, item.sd, item.low, item.high].every(value => value === null || Number.isFinite(value))) {
        return { ok: false, error: { code: 'invalid-row', message: 'Dòng Mean/SD thiếu dữ liệu, sai định dạng hoặc trùng xét nghiệm.' } };
      }
      seen.add(testId);
      const current = currentLot.get(testId, input.level) as { qc_lot_id: string | null } | undefined;
      if ((current?.qc_lot_id ?? null) !== item.expectedLotId) {
        return { ok: false, error: { code: 'stale-lot', message: 'Lô đang dùng đã thay đổi. Mở lại thẻ Mean/SD để kiểm tra trước khi lưu.' } };
      }
      const data = { ...item, testId, level: input.level };
      if (item.planned) {
        planned.push(data);
      } else {
        const change = prepareLevelChange({ testId, data });
        if (!change.ok) return change;
        changes.push(change.data);
        liveIds.push(testId);
      }
    }
    const future = planned.length ? preparePlannedChanges(db, { items: planned }, w.actor.username || w.actor.name || '') : null;
    if (future && !future.ok) return future;
    const apply = (tx: WriteTx) => {
      // Kiểm tra toàn bộ phiên bản trước khi ghi dòng đầu tiên, kể cả khi mã lô giữ nguyên.
      const currentLevel = db.prepare('SELECT * FROM test_levels WHERE test_id=? AND level=?');
      const currentPlan = db.prepare('SELECT * FROM planned_targets WHERE test_id=? AND level=? AND qc_lot_id=?');
      for (const item of input.items) {
        const testId = cleanId(item.testId);
        const live = currentLevel.get(testId, input.level) as TestLevel | undefined;
        const plan = currentPlan.get(testId, input.level, cleanId(item.qcLotId)) as PlannedTarget | undefined;
        checkEditVersion(item.expectedLevelVersion ?? 'absent', targetVersion(live) ?? 'absent');
        checkEditVersion(item.expectedPlanVersion ?? 'absent', targetVersion(plan) ?? 'absent');
      }
      // Ghi nhật ký có phát tín hiệu sao lưu, nên chờ đủ các dòng kể cả khi chỉ sửa số.
      const audits: Parameters<WriteTx['audit']>[] = [];
      const batch: WriteTx = { ...tx, audit: (...args) => { audits.push(args); } };
      future?.data?.apply(batch);
      for (const change of changes) change.apply(batch);
      for (const args of audits) tx.audit(...args);
      if (liveIds.length) tx.changed(['test_levels', 'lot_groups', 'planned_targets'], liveIds);
      return { saved: seen.size };
    };
    return changes.some(change => change.lotWillChange)
      ? commitKeepingRejectedRuns(db, w, 'Đổi lô QC của mức này', apply)
      : { ok: true, data: w.commit(apply) };
  });

  /** Phạm vi áp dụng (within/across) từng luật, theo xét nghiệm — lưu ở
   * `tests.rule_scopes_json` và được Entry/Westgard thực thi. Chuỗi rỗng xoá
   * ghi đè để quay lại phạm vi SOP khuyến nghị. */
  function listRuleScopes(testId: string, levelCount?: number) {
    const row = db.prepare('SELECT rule_scopes_json, rule_actions_json FROM tests WHERE id=?').get(testId) as
      { rule_scopes_json: string; rule_actions_json: string } | undefined;
    // Số mức do MAIN tự đếm, không nhận từ renderer: phạm vi khuyến nghị phụ
    // thuộc số mức ĐANG VẬN HÀNH (`operational-levels.ts`, dùng chung với
    // Entry/Westgard), thứ renderer không có cách nào biết đúng. Tham số chỉ
    // để test bơm số mức giả khi kiểm nhánh sanitize.
    const levels = levelCount ?? countOperationalLevels(db, testId);
    return effectiveRuleConfigList(
      parseRuleScopes(row ? row.rule_scopes_json : null), levels,
      {}, parseRuleActions(row ? row.rule_actions_json : null),
    );
  }

  const saveRuleScope = writeCommand(db, 'saveRuleScope', 'admin', (w, testId: string, ruleId: string, scope: RuleScope | ''): IpcResult<{ ruleId: string; scope: RuleScope | '' }> => {
    const plan = planRuleChanges(db, testId, { scopes: { [ruleId]: scope } });
    if (!plan.ok) return plan;
    if (!plan.data.details.length) return w.noChange({ ruleId, scope });
    w.commit(tx => plan.data.write(tx, w.actor.name || w.actor.username));
    return { ok: true, data: { ruleId, scope } };
  });

  function listPanels() {
    const panels = db.prepare('SELECT * FROM qc_panels ORDER BY name').all() as Omit<QcPanel, 'testIds'>[];
    // `ORDER BY` là BẮT BUỘC, không phải trang trí: thiếu nó thì SQLite đọc
    // thẳng từ index khoá chính `(panel_id, test_id)` và trả về theo test_id
    // ngẫu nhiên. `rowid` là chốt phụ cho dòng `position` NULL (backup cũ
    // phục hồi lại) — thứ tự chèn chính là thứ tự trong backup.
    return panels.map(p => ({ ...p, testIds: (db.prepare('SELECT test_id FROM qc_panel_tests WHERE panel_id=? ORDER BY position, rowid').all(p.id) as { test_id: string }[]).map(r => r.test_id) }));
  }

  const savePanel = writeCommand(db, 'savePanel', 'admin', (w, input: { id?: string; data: PanelInput }): IpcResult<QcPanel> => {
    const id = input.id || '';
    const knownInstrumentIds = new Set((db.prepare('SELECT id FROM instruments').all() as { id: string }[]).map(r => r.id));
    const result = validatePanel(input.data, knownInstrumentIds);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { name, instrumentId, note, active, testIds } = result.data;
    // Các cổng còn lại: không lưu Panel QC rỗng xét nghiệm hoặc chứa xét
    // nghiệm KHÁC máy đã chọn (im lặng, không báo).
    if (!testIds.length) return { ok: false, error: { code: 'missing-tests', message: 'Chọn ít nhất một xét nghiệm.' } };
    const testRows = db.prepare(`SELECT id, instrument_id FROM tests WHERE id IN (${testIds.map(() => '?').join(',')})`).all(...testIds) as { id: string; instrument_id: string }[];
    const knownTests = new Set(testRows.map((t) => t.id));
    const validTestIds = testIds.filter((t) => knownTests.has(t));
    if (!validTestIds.length) return { ok: false, error: { code: 'missing-tests', message: 'Chọn ít nhất một xét nghiệm hợp lệ.' } };
    // MỌI id không tồn tại được coi như một xét nghiệm không thuộc máy đã
    // chọn và từ chối TOÀN BỘ lần lưu. Không được âm thầm bỏ id hỏng rồi lưu
    // phần còn lại: kết quả sẽ khác với lựa chọn mà người dùng vừa xác nhận.
    if (validTestIds.length !== testIds.length) {
      return { ok: false, error: { code: 'wrong-instrument', message: 'Panel QC chỉ được chứa xét nghiệm thuộc máy đã chọn.' } };
    }
    if (testRows.some((t) => t.instrument_id !== instrumentId)) {
      return { ok: false, error: { code: 'wrong-instrument', message: 'Panel QC chỉ được chứa xét nghiệm thuộc máy đã chọn.' } };
    }
    const sameInstrumentNames = (db.prepare('SELECT name FROM qc_panels WHERE id!=? AND instrument_id=?').all(id || '', instrumentId) as { name: string }[]).map((panel) => panel.name);
    if (sameInstrumentNames.some((existingName) => sameText(existingName, name))) {
      return { ok: false, error: { code: 'duplicate-panel', message: 'Panel QC này đã tồn tại trên máy đã chọn.' } };
    }
    let panelId = id;
    if (id && !db.prepare('SELECT id FROM qc_panels WHERE id=?').get(id)) {
      return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy Panel QC cần cập nhật.' } };
    }
    if (id) {
      const running = db.prepare(`SELECT id, panel_id, from_lot_id, criteria_json FROM lot_transitions
        WHERE panel_id=? AND status='active'`).all(id) as { id: string; panel_id: string; from_lot_id: string; criteria_json: string }[];
      for (const transition of running) {
        const conflict = parallelTransitionConflict(db, transition, validTestIds);
        if (conflict) return { ok: false, error: { code: 'parallel-conflict', message: conflict } };
      }
    }
    if (!id) panelId = cleanId(uid());
    // Tắt Panel hoặc bỏ xét nghiệm khỏi Panel đang chạy có thể đưa xét nghiệm
    // ra khỏi vận hành: giữ lần chạy bị loại chưa lập hồ sơ NCE (R03).
    const pendingBefore = id ? unrecordedRejectedRuns(db) : new Map();
    // Hàng Panel và toàn bộ bảng nối là MỘT lần lưu nghiệp vụ. Transaction
    // ngăn trạng thái nửa vời nếu một insert bảng nối thất bại sau khi hàng
    // Panel đã cập nhật hoặc sau khi liên kết cũ đã bị xoá.
    try {
      w.commit((tx) => {
        if (id) {
          db.prepare('UPDATE qc_panels SET name=?,instrument_id=?,note=?,active=? WHERE id=?').run(name, instrumentId, note, active ? 1 : 0, id);
        } else {
          db.prepare('INSERT INTO qc_panels(id,name,instrument_id,note,active) VALUES (?,?,?,?,?)').run(panelId, name, instrumentId, note, active ? 1 : 0);
        }
        db.prepare('DELETE FROM qc_panel_tests WHERE panel_id=?').run(panelId);
        // Vị trí ghi TƯỜNG MINH theo thứ tự `validTestIds` — thứ tự người dùng
        // tick trong modal. Đừng sắp lại theo tên ở bất kỳ tầng nào.
        validTestIds.forEach((testId, position) => {
          db.prepare('INSERT INTO qc_panel_tests(panel_id,test_id,position) VALUES (?,?,?)').run(panelId, testId, position);
        });
        assertNoLostRejectedRuns(db, pendingBefore, active ? 'Bỏ xét nghiệm khỏi Panel QC này' : 'Tắt Panel QC này');
        tx.audit(id ? 'Sửa Panel QC' : 'Thêm Panel QC', `Panel "${name}" (${validTestIds.length} xét nghiệm)`, name);
        tx.changed(['qc_panels', 'qc_panel_tests']);
      });
    } catch (e) {
      return { ok: false, error: { code: e instanceof LostRejectedRunsError ? e.code : 'save-failed', message: e instanceof Error ? e.message : 'Lưu Panel QC thất bại.' } };
    }
    const panelRow = db.prepare('SELECT * FROM qc_panels WHERE id=?').get(panelId) as Omit<QcPanel, 'testIds'>;
    return { ok: true, data: { ...panelRow, testIds: validTestIds } };
  });


  /** Chỉ xoá cấu hình xét nghiệm hoàn toàn mới, chưa phát sinh dữ liệu.
   * Điểm QC (kể cả đã huỷ), Mean/SD, lô đang gán, lịch sử Mean/SD, Sigma hay
   * hồ sơ NCE đều là hồ sơ chất lượng phải giữ lại. Khi đã có một trong các
   * dấu vết đó, đường đúng là chuyển xét nghiệm sang `active=0`; tuyệt đối
   * không xoá dữ liệu để làm biến mất lịch sử. */
  const removeTest = writeCommand(db, 'removeTest', 'admin', (w, input: { id: unknown; ids?: unknown }): IpcResult<{ id: string; pointsCount: number }> => {
    const id = String(input.id || '');
    const ids = [...new Set([id, ...(Array.isArray(input.ids) ? input.ids.map(String) : [])].filter(Boolean))];
    const placeholders = ids.map(() => '?').join(',');
    const existingRows = ids.length ? db.prepare(`SELECT id, name FROM tests WHERE id IN (${placeholders})`).all(...ids) as { id: string; name: string }[] : [];
    const existing = existingRows.find(row => row.id === id);
    if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy xét nghiệm.' } };
    const existingIds = existingRows.map(row => row.id);
    const existingPlaceholders = existingIds.map(() => '?').join(',');
    const points = db.prepare(`SELECT test_id, date FROM qc_points WHERE test_id IN (${existingPlaceholders})`).all(...existingIds) as { test_id: string; date: string }[];
    const configuredLevels = Number((db.prepare(`SELECT COUNT(*) AS n FROM test_levels WHERE test_id IN (${existingPlaceholders})
      AND (mean IS NOT NULL OR sd IS NOT NULL OR qc_lot_id IS NOT NULL OR TRIM(COALESCE(mean_sd_history_json,'')) NOT IN ('','[]'))`)
      .get(...existingIds) as { n: number }).n);
    const sigmaCount = Number((db.prepare(`SELECT COUNT(*) AS n FROM sigma_data WHERE test_id IN (${existingPlaceholders})`)
      .get(...existingIds) as { n: number }).n);
    // Hồ sơ NCE (bảng mới và bảng `actions` cũ còn giữ hồ sơ đổi dải) là lịch sử phải giữ.
    const actionCount = Number((db.prepare(`SELECT (SELECT COUNT(*) FROM actions WHERE test_id IN (${existingPlaceholders})) + (SELECT COUNT(*) FROM nce_records WHERE test_id IN (${existingPlaceholders})
      OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(instrument_scope_json) THEN instrument_scope_json END, '$.tests') t
        WHERE t.type='object' AND json_extract(t.value,'$.id') IN (${existingPlaceholders}))) AS n`)
      .get(...existingIds, ...existingIds, ...existingIds) as { n: number }).n);
    const eqaCount = Number((db.prepare(`SELECT (SELECT COUNT(*) FROM eqa_results WHERE test_id IN (${existingPlaceholders}))
      + (SELECT COUNT(*) FROM eqa_test_map WHERE test_id IN (${existingPlaceholders})) AS n`).get(...existingIds, ...existingIds) as { n: number }).n);
    const usedBy = [points.length && 'Nhập QC', configuredLevels && 'Mean/SD', sigmaCount && 'Six Sigma', actionCount && 'hồ sơ khắc phục sự cố',
      eqaCount && 'Ngoại kiểm'].filter(Boolean);
    if (usedBy.length) {
      return {
        ok: false,
        error: {
          code: 'has-history',
          message: `Không thể xoá "${existing.name}" vì đã có dữ liệu ở: ${usedBy.join(', ')}. Hãy chọn “Ngừng sử dụng” để giữ nguyên hồ sơ.`,
        },
      };
    }
    try {
      w.commit((tx) => {
        db.prepare(`DELETE FROM test_levels WHERE test_id IN (${existingPlaceholders})`).run(...existingIds);
        db.prepare(`DELETE FROM qc_panel_tests WHERE test_id IN (${existingPlaceholders})`).run(...existingIds);
        db.prepare(`DELETE FROM tests WHERE id IN (${existingPlaceholders})`).run(...existingIds);
        tx.audit('Xoá xét nghiệm', `Xoá cấu hình chưa phát sinh dữ liệu "${existing.name}" trên ${existingIds.length} máy`, existing.name);
        tx.changed(['tests', 'test_levels', 'qc_panels'], existingIds);
      });
    } catch (e) {
      return { ok: false, error: { code: 'delete-failed', message: e instanceof Error ? e.message : 'Xoá xét nghiệm thất bại.' } };
    }
    return { ok: true, data: { id, pointsCount: 0 } };
  });


  const removePanel = writeCommand(db, 'removePanel', 'admin', (w, input: { id: unknown }): IpcResult<{ id: string }> => {
    const id = String(input.id || '');
    const existing = db.prepare('SELECT id, name FROM qc_panels WHERE id=?').get(id) as { id: string; name: string } | undefined;
    if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy Panel QC.' } };
    const usedByTransition = (db.prepare('SELECT COUNT(*) as c FROM lot_transitions WHERE panel_id=?').get(id) as { c: number }).c;
    if (usedByTransition) {
      return {
        ok: false,
        error: { code: 'used-by-transition', message: 'Panel này đang có lịch sử chuyển tiếp lô. Hãy xoá/chuyển các dòng chuyển tiếp trước.' },
      };
    }
    const pendingBefore = unrecordedRejectedRuns(db);
    try {
      w.commit((tx) => {
        db.prepare('DELETE FROM qc_panel_tests WHERE panel_id=?').run(id);
        db.prepare('DELETE FROM qc_panels WHERE id=?').run(id);
        assertNoLostRejectedRuns(db, pendingBefore, 'Xoá Panel QC này');
        tx.audit('Xoá Panel QC', `Xoá Panel QC "${existing.name}"`, existing.name);
        tx.changed(['qc_panels']);
      });
    } catch (e) {
      return { ok: false, error: { code: e instanceof LostRejectedRunsError ? e.code : 'delete-failed', message: e instanceof Error ? e.message : 'Xoá Panel QC thất bại.' } };
    }
    return { ok: true, data: { id } };
  });

  return { listInstruments, saveInstrument, removeInstrument, listTests, saveTest, listTestLevels, saveTestLevel, saveTargetMatrix, listRuleScopes, saveRuleScope, listPanels, savePanel, removeTest, removePanel };
}
