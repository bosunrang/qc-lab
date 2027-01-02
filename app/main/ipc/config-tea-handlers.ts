// Cấu hình chung — bảng TEa tham chiếu (CLIA, Ricos/Westgard BV, EFLM) và
// hồ sơ TEa chuẩn hoá của phòng xét nghiệm. Tách khỏi `config-handlers.ts`
// ngày 2026-09-26 (kế hoạch kiến trúc C.1); tách thuần, không đổi hành vi.
import type { Db } from '../db/sqlite-like';
// Kiểu dữ liệu trả về lấy từ HỢP ĐỒNG dùng chung, không khai lại: trước
// 2026-09-10 các hàm này khai `IpcResult<unknown>` nên renderer tin vào
// một hình dạng mà không gì bảo đảm.
import type { TeaRef, TeaRefVersion } from '../../shared/qc-api';
import { cleanId, cleanText, uid } from '../domain/text-utils';
import { validateTeaRef, TEA_LAB_SOURCE_LABELS, type TeaRefInput } from '../domain/tea-ref-validation';
import { type IpcResult, nowIso } from './shared';
import { writeCommand } from './write-command';
import { quoteIdent } from '../db/sql-ident';
import { TEA_CATALOG } from '../domain/tea-catalog';
import { existingTeaRow } from '../domain/sigma-tea-core';

export function createTeaRefHandlers(db: Db) {

  // ---- Bảng TEa tham chiếu ----
  function levelTeasOf(teaRefId: string): { level: number; tea: number }[] {
    return db.prepare('SELECT level,tea FROM tea_ref_level_defaults WHERE tea_ref_id=? ORDER BY level').all(teaRefId) as { level: number; tea: number }[];
  }

  function attachLabLevels(rows: Record<string, unknown>[]): TeaRef[] {
    const defaults = db.prepare('SELECT tea_ref_id,level,tea FROM tea_ref_level_defaults ORDER BY level').all() as
      { tea_ref_id: string; level: number; tea: number }[];
    const versions = db.prepare('SELECT * FROM tea_ref_versions ORDER BY rowid').all() as unknown as VersionRow[];
    return rows.map((row) => ({
      ...row,
      lab_level_defaults: defaults.filter((item) => item.tea_ref_id === row.id)
        .map(({ level, tea }) => ({ level, tea })),
      // Nối cả phiên bản của hồ sơ cùng analyte đã bị xoá rồi lập lại.
      lab_versions: versions
        .filter((item) => item.tea_ref_id === row.id || (!!item.analyte_id && item.analyte_id === row.analyte_id))
        .map(({ levels_json, ...item }) => ({ ...item, levels: parseLevels(levels_json) })),
    })) as unknown as TeaRef[];
  }

  type VersionRow = Omit<TeaRefVersion, 'levels'> & { tea_ref_id: string; analyte_id: string; name: string; levels_json: string };
  function parseLevels(json: string): { level: number; tea: number }[] {
    try { const parsed = JSON.parse(json || '[]'); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
  }

  /** Ghi một phiên bản hồ sơ TEa PXN (N8). `state` null là trạng thái sau khi
   * xoá hồ sơ. Gọi bên trong `w.commit()` để phiên bản và thay đổi là một đơn vị. */
  function recordVersion(ref: { id: string; analyte_id: string; name: string }, action: TeaRefVersion['action'], actorName: string, state: LabState | null) {
    db.prepare(`INSERT INTO tea_ref_versions(id,tea_ref_id,analyte_id,name,action,saved_at,saved_by,lab,levels_json,lab_source,lab_prepared_by,lab_next_review_date,sources_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(cleanId(uid()), ref.id, ref.analyte_id || '', ref.name, action,
      action === 'baseline' ? '' : nowIso(), action === 'baseline' ? '' : actorName,
      state?.lab ?? null, JSON.stringify(state?.levels || []), state?.lab_source || '', state?.lab_prepared_by || '',
      state?.lab_next_review_date || '', state?.sources_json || '{}');
  }
  type LabState = { lab: number | null; levels: readonly { level: number; tea: number }[]; lab_source: string; lab_prepared_by: string; lab_next_review_date: string; sources_json: string };

  /** Hồ sơ đã có TEa PXN từ trước khi app lưu phiên bản: chụp lại nó làm phiên
   * bản gốc trước lần đổi đầu tiên, để lịch sử không bắt đầu từ giữa chừng. */
  function ensureBaseline(ref: { id: string; analyte_id: string; name: string }, state: LabState) {
    if (state.lab == null && !state.levels.length) return;
    const has = db.prepare('SELECT 1 FROM tea_ref_versions WHERE tea_ref_id=? OR (analyte_id<>\'\' AND analyte_id=?) LIMIT 1').get(ref.id, ref.analyte_id || '');
    if (!has) recordVersion(ref, 'baseline', '', state);
  }

  /** "M1 3.2%, M2 4.8%" — nhật ký phải ghi đủ giá trị từng mức để truy vết
   * được thay đổi TEa, không chỉ đếm số mức. */
  function levelText(levels: readonly { level: number; tea: number }[]): string {
    return levels.length ? levels.map((item) => `M${item.level} ${item.tea}%`).join(', ') : '—';
  }

  function listTeaRefs(): TeaRef[] {
    return attachLabLevels(db.prepare('SELECT * FROM tea_refs ORDER BY name').all() as Record<string, unknown>[]);
  }

  function teaRefById(id: string): TeaRef {
    const row = db.prepare('SELECT * FROM tea_refs WHERE id=?').get(id) as Record<string, unknown>;
    return attachLabLevels([row])[0];
  }

  /** dd/mm/yyyy — audit log của hồ sơ TEa PXN đọc lại bởi người phụ trách
   * tuân thủ, ISO thô khó đọc hơn hẳn so với các dòng audit khác trong file
   * này (phần lớn không có ngày trong `detail`). */
  function dmy(value: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : value;
  }

  const saveTeaRef = writeCommand(db, 'saveTeaRef', 'admin', (w, input: { id?: string; data: TeaRefInput }): IpcResult<TeaRef> => {
    const id = input.id || '';
    const result = validateTeaRef(input.data);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { analyteId, name, unit, section, labValue, levelValues, labSource, reference, sourceUrl, reason, effectiveDate, approvedDate, nextReviewDate, preparedBy, approvedBy } = result.data;
    const levels = [...levelValues].sort((left, right) => left.level - right.level);
    // `sourceUrl` chỉ có mặt khi được nhập: hồ sơ cũ không có khoá này, và lưu
    // lại y nguyên phải ra đúng chuỗi cũ để `noChange` vẫn nhận ra.
    const sourcesJson = JSON.stringify({ reference, ...(sourceUrl ? { sourceUrl } : {}), reason, effectiveDate, approvedDate, approvedBy });
    const sourceLabel = TEA_LAB_SOURCE_LABELS[labSource] || labSource;
    const detailOf = (before: number | null, beforeLevels: readonly { level: number; tea: number }[]) =>
      `${name} · TEa chung ${before ?? '—'}% → ${labValue ?? '—'}% · Theo mức ${levelText(beforeLevels)} → ${levelText(levels)}`
      + ` · ${sourceLabel} · ${reference}${sourceUrl ? ` (${sourceUrl})` : ''} · Hiệu lực ${dmy(effectiveDate)}`
      + ` · Xây dựng: ${preparedBy} · Phê duyệt: ${approvedBy} (${dmy(approvedDate)})`
      + `${nextReviewDate ? ' · Xem xét lại ' + dmy(nextReviewDate) : ''} · Lý do: ${reason}`;
    const writeLevels = (teaRefId: string) => {
      db.prepare('DELETE FROM tea_ref_level_defaults WHERE tea_ref_id=?').run(teaRefId);
      const insert = db.prepare('INSERT INTO tea_ref_level_defaults(tea_ref_id,level,tea) VALUES (?,?,?)');
      for (const item of levels) insert.run(teaRefId, item.level, item.tea);
    };
    type ExistingRow = { id: string; analyte_id: string; name: string; unit: string; section: string; lab: number | null; lab_source: string; lab_prepared_by: string; lab_next_review_date: string; sources_json: string };
    const existingSql = 'SELECT id,analyte_id,name,unit,section,lab,lab_source,lab_prepared_by,lab_next_review_date,sources_json FROM tea_refs';
    const savedState: LabState = { lab: labValue, levels, lab_source: labSource, lab_prepared_by: preparedBy, lab_next_review_date: nextReviewDate, sources_json: sourcesJson };
    const actorName = w.actor.name || w.actor.username;
    // Không có `id` mà analyte đã có dòng (vd chỉ ghi đè CLIA/Ricos) thì gắn hồ
    // sơ vào đúng dòng đó, không tạo dòng thứ hai cho cùng analyte.
    const existing = id
      ? db.prepare(`${existingSql} WHERE id=?`).get(id) as ExistingRow | undefined
      : analyteId
        ? db.prepare(`${existingSql} WHERE analyte_id=?`).get(analyteId) as ExistingRow | undefined
        : undefined;
    if (id && !existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy hồ sơ TEa cần cập nhật.' } };
    if (existing) {
      const beforeLevels = levelTeasOf(existing.id);
      const unchanged = existing.name === name && existing.unit === unit && existing.section === section
        && existing.lab === labValue && existing.lab_source === labSource && existing.lab_prepared_by === preparedBy
        && existing.lab_next_review_date === nextReviewDate && existing.sources_json === sourcesJson
        && levelText(beforeLevels) === levelText(levels);
      if (unchanged) return w.noChange(teaRefById(existing.id));
      const isNew = existing.lab == null && beforeLevels.length === 0;
      const saved = w.commit((tx) => {
        db.prepare(`UPDATE tea_refs SET name=?,unit=?,section=?,lab=?,lab_source=?,lab_prepared_by=?,lab_next_review_date=?,sources_json=? WHERE id=?`)
          .run(name, unit, section, labValue, labSource, preparedBy, nextReviewDate, sourcesJson, existing.id);
        writeLevels(existing.id);
        const ref = { id: existing.id, analyte_id: existing.analyte_id, name };
        ensureBaseline(ref, { ...existing, levels: beforeLevels });
        recordVersion(ref, 'save', actorName, savedState);
        tx.audit(isNew ? 'Thiết lập TEa chuẩn hoá' : 'Cập nhật TEa chuẩn hoá', detailOf(existing.lab, beforeLevels), name);
        tx.changed(['tea_refs', 'tea_ref_level_defaults', 'tea_ref_versions']);
        return teaRefById(existing.id);
      });
      return { ok: true, data: saved };
    }
    const newId = cleanId(uid());
    const saved = w.commit((tx) => {
      db.prepare(`INSERT INTO tea_refs(id,analyte_id,name,unit,section,lab,lab_source,lab_prepared_by,lab_next_review_date,sources_json)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(newId, analyteId, name, unit, section, labValue, labSource, preparedBy, nextReviewDate, sourcesJson);
      writeLevels(newId);
      recordVersion({ id: newId, analyte_id: analyteId, name }, 'save', actorName, savedState);
      tx.audit('Thiết lập TEa chuẩn hoá', detailOf(null, []), name);
      tx.changed(['tea_refs', 'tea_ref_level_defaults', 'tea_ref_versions']);
      return teaRefById(newId);
    });
    return { ok: true, data: saved };
  });


  const setTeaRefValue = writeCommand(db, 'setTeaRefValue', 'admin', (w, input: { analyteId: unknown; field: unknown; value: unknown; name?: unknown; unit?: unknown; section?: unknown }): IpcResult<{ analyteId: string }> => {
    const analyteId = cleanId(String(input.analyteId || ''));
    const field = String(input.field || '');
    if (!analyteId) return { ok: false, error: { code: 'invalid-analyte', message: 'Thiếu mã analyte.' } };
    if (field !== 'clia' && field !== 'ricos') return { ok: false, error: { code: 'invalid-field', message: 'Chỉ sửa được TEa CLIA% hoặc Ricos%.' } };
    const raw = String(input.value ?? '').trim();
    let value: number | null = null;
    if (raw !== '') {
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        return { ok: false, error: { code: 'invalid-value', message: 'TEa phải là số lớn hơn 0.' } };
      }
      value = parsed;
    }
    const name = String(input.name || analyteId);
    const existing = db.prepare('SELECT * FROM tea_refs WHERE analyte_id=?').get(analyteId) as
      { id: string; clia: number | null; ricos: number | null; lab: number | null; clia_absolute: number | null } | undefined;
    const catalogValue = TEA_CATALOG.find((item) => item.id === analyteId)?.[field] ?? null;
    // So với giá trị đang có hiệu lực, kể cả khi ô chỉ đang hiển thị mặc định từ danh mục.
    if ((existing?.[field] ?? catalogValue) === (value ?? catalogValue)) return w.noChange({ analyteId });
    // Nhập lại đúng mặc định là bỏ ghi đè của ô này, vẫn giữ hồ sơ PXN và ô còn lại.
    if (value === catalogValue) value = null;
    const label = field === 'clia' ? 'CLIA' : 'Ricos';
    w.commit((tx) => {
      if (existing) {
        db.prepare(`UPDATE tea_refs SET ${quoteIdent(field)}=? WHERE id=?`).run(value, existing.id);
        const after = db.prepare('SELECT clia, ricos, lab, clia_absolute FROM tea_refs WHERE id=?').get(existing.id) as
          { clia: number | null; ricos: number | null; lab: number | null; clia_absolute: number | null };
        const hasLevelTea = levelTeasOf(existing.id).length > 0;
        if (after.clia == null && after.ricos == null && after.lab == null && after.clia_absolute == null && !hasLevelTea) db.prepare('DELETE FROM tea_refs WHERE id=?').run(existing.id);
      } else {
        const newId = cleanId(uid());
        db.prepare(`INSERT INTO tea_refs(id,analyte_id,name,unit,section,${quoteIdent(field)}) VALUES (?,?,?,?,?,?)`)
          .run(newId, analyteId, name, String(input.unit || ''), String(input.section || ''), value);
      }
      tx.audit('Sửa bảng TEa tham chiếu',
        value == null ? `Bỏ ghi đè TEa ${label} của "${name}"` : `Đặt TEa ${label} của "${name}" = ${value}%`, name);
      tx.changed(['tea_refs']);
    });
    return { ok: true, data: { analyteId } };
  });


  const addTeaAnalyte = writeCommand(db, 'addTeaAnalyte', 'admin', (w, input: { name: unknown; abbreviation?: unknown; matrix?: unknown; unit?: unknown; section?: unknown; clia?: unknown; ricos?: unknown; cliaRule?: unknown; cliaAbsolute?: unknown; cliaAbsoluteUnit?: unknown }): IpcResult<{ analyteId: string }> => {
    const name = cleanText(input.name, 120).trim();
    if (!name) return { ok: false, error: { code: 'missing-name', message: 'Nhập tên xét nghiệm.' } };
    // Khoá analyte suy từ tên (bỏ dấu, gạch nối) — dùng chung một quy ước để
    // hồ sơ PXN và ghi đè CLIA/Ricos khớp nhau.
    const analyteId = cleanId(name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || uid());
    const refs = listTeaRefs();
    const existing = existingTeaRow(name, refs, TEA_CATALOG) ?? refs.find(ref => ref.analyte_id === analyteId)?.name;
    if (existing) return { ok: false, error: { code: 'duplicate', message: `Đã có “${existing}” trong Bảng TEa tham chiếu. Hãy sửa TEa ở dòng đó.` } };
    const numbers: Record<'clia' | 'ricos' | 'cliaAbsolute', number | null> = { clia: null, ricos: null, cliaAbsolute: null };
    for (const [field, code, label] of [['clia', 'invalid-clia', 'TEa CLIA'], ['ricos', 'invalid-ricos', 'TEa Ricos'], ['cliaAbsolute', 'invalid-clia-absolute', 'Giới hạn CLIA tuyệt đối']] as const) {
      const raw = String(input[field] ?? '').trim();
      if (!raw) continue;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed <= 0) return { ok: false, error: { code, message: `${label} phải là số lớn hơn 0.` } };
      numbers[field] = parsed;
    }
    const { cliaAbsolute } = numbers;
    const cliaRule = ['percent', 'absolute', 'greater-of'].includes(String(input.cliaRule || '')) ? String(input.cliaRule) : '';
    if (cliaRule === 'absolute' && cliaAbsolute == null) return { ok: false, error: { code: 'missing-clia-absolute', message: 'Nhập giới hạn CLIA tuyệt đối khi chọn quy tắc tuyệt đối.' } };
    w.commit((tx) => {
      db.prepare(`INSERT INTO tea_refs(id,analyte_id,name,abbreviation,matrix,unit,section,clia,ricos,clia_rule,clia_absolute,clia_absolute_unit)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        cleanId(uid()), analyteId, name, cleanText(input.abbreviation, 40).trim(), cleanText(input.matrix, 80).trim(),
        cleanText(input.unit, 40).trim(), cleanText(input.section, 80).trim(), numbers.clia, numbers.ricos, cliaRule, cliaAbsolute,
        cleanText(input.cliaAbsoluteUnit, 40).trim() || cleanText(input.unit, 40).trim(),
      );
      tx.audit('Thêm xét nghiệm tham chiếu', `Thêm "${name}" vào bảng TEa tham chiếu`, name);
      tx.changed(['tea_refs']);
    });
    return { ok: true, data: { analyteId } };
  });

  /** Bỏ MỌI ghi đè CLIA/Ricos của 1 analyte (nút "Khôi phục") — giữ
   * lại hồ sơ TEa PXN nếu có, chỉ trả 2 giá trị tham chiếu về mặc định. */
  const restoreTeaRefDefaults = writeCommand(db, 'restoreTeaRefDefaults', 'admin', (w, input: { analyteId: unknown }): IpcResult<{ analyteId: string }> => {
    const analyteId = cleanId(String(input.analyteId || ''));
    const existing = db.prepare('SELECT id, name, lab FROM tea_refs WHERE analyte_id=?').get(analyteId) as
      { id: string; name: string; lab: number | null } | undefined;
    if (!existing) return w.noChange({ analyteId });
    w.commit((tx) => {
      const hasLevelTea = levelTeasOf(existing.id).length > 0;
      if (existing.lab == null && !hasLevelTea) db.prepare('DELETE FROM tea_refs WHERE id=?').run(existing.id);
      else db.prepare('UPDATE tea_refs SET clia=NULL, ricos=NULL, clia_rule=\'\', clia_absolute=NULL, clia_absolute_unit=\'\' WHERE id=?').run(existing.id);
      tx.audit('Khôi phục TEa tham chiếu', `Bỏ ghi đè CLIA/Ricos của "${existing.name}"`, existing.name);
      tx.changed(['tea_refs']);
    });
    return { ok: true, data: { analyteId } };
  });

  const removeTeaRef = writeCommand(db, 'removeTeaRef', 'admin', (w, input: { id: unknown }): IpcResult<{ id: string }> => {
    const id = String(input.id || '');
    const existing = db.prepare('SELECT id, analyte_id, name, lab, lab_source, lab_prepared_by, lab_next_review_date, sources_json FROM tea_refs WHERE id=?').get(id) as
      ({ id: string; analyte_id: string; name: string } & Omit<LabState, 'levels'>) | undefined;
    if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy hồ sơ TEa.' } };
    const levelsBefore = levelTeasOf(id);
    const hadLabProfile = existing.lab != null || levelsBefore.length > 0;
    w.commit((tx) => {
      if (hadLabProfile) {
        ensureBaseline(existing, { ...existing, levels: levelsBefore });
        recordVersion(existing, 'remove', w.actor.name || w.actor.username, null);
      }
      db.prepare('DELETE FROM tea_refs WHERE id=?').run(id);
      tx.audit('Xoá hồ sơ TEa', `Xoá "${existing.name}"`, existing.name);
      tx.changed(hadLabProfile ? ['tea_refs', 'tea_ref_level_defaults', 'tea_ref_versions'] : ['tea_refs']);
    });
    return { ok: true, data: { id } };
  });


  const removeTeaLabProfile = writeCommand(db, 'removeTeaLabProfile', 'admin', (w, input: { id: unknown }): IpcResult<{ id: string; removedRecord: boolean }> => {
    const id = String(input.id || '');
    const existing = db.prepare('SELECT id, analyte_id, name, clia, ricos, clia_absolute, abbreviation, matrix, lab, lab_source, lab_prepared_by, lab_next_review_date, sources_json FROM tea_refs WHERE id=?').get(id) as
      ({ id: string; analyte_id: string; name: string; clia: number | null; ricos: number | null; clia_absolute: number | null; abbreviation: string; matrix: string } & Omit<LabState, 'levels'>) | undefined;
    if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy hồ sơ TEa.' } };
    const levelsBefore = levelTeasOf(id);
    if (existing.lab == null && levelsBefore.length === 0) return w.noChange({ id, removedRecord: false });
    const isCustomAnalyte = !!(existing.abbreviation || existing.matrix);
    const removedRecord = !isCustomAnalyte && existing.clia == null && existing.ricos == null && existing.clia_absolute == null;
    w.commit((tx) => {
      ensureBaseline(existing, { ...existing, levels: levelsBefore });
      recordVersion(existing, 'remove', w.actor.name || w.actor.username, null);
      db.prepare(`UPDATE tea_refs SET lab=NULL, lab_source='', lab_prepared_by='', lab_next_review_date='', sources_json='{}' WHERE id=?`).run(id);
      db.prepare('DELETE FROM tea_ref_level_defaults WHERE tea_ref_id=?').run(id);
      if (removedRecord) db.prepare('DELETE FROM tea_refs WHERE id=?').run(id);
      tx.audit('Xoá TEa chuẩn hoá', `${existing.name} · TEa chung ${existing.lab == null ? '—' : `${Number(existing.lab).toFixed(2)}%`} · Theo mức ${levelText(levelsBefore)}`, existing.name);
      tx.changed(['tea_refs', 'tea_ref_level_defaults', 'tea_ref_versions']);
    });
    return { ok: true, data: { id, removedRecord } };
  });

  return { listTeaRefs, saveTeaRef, setTeaRefValue, addTeaAnalyte, restoreTeaRefDefaults, removeTeaRef, removeTeaLabProfile };
}
