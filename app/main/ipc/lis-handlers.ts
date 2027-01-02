import type { Db } from '../db/sqlite-like';
import type { LisImportAnswers, LisImportOutcome as ImportOutcome, LisQueue } from '../../shared/qc-api';
import { extremeQcPointDeviation } from '../domain/entry-validation';
import { createEntryHandlers } from './entry-handlers';
import {
  DEFAULT_LIS_GATEWAY_SETTINGS, normalizeGatewayUrl, resultToPointInput,
  lisGatewayKey, lisMessageFingerprint, lisTargetFingerprint, lisText,
  type LisGatewaySettings, type LisQueueRecord, type LisPointInput,
} from '../domain/lis-client';
import { type Actor, type IpcResult, nowIso, requireWrite } from './shared';
import { writeCommand, writeCommandAsync } from './write-command';
import { uid } from '../domain/text-utils';
import { listParallelColumns } from './parallel-columns';
import { lisRunId } from '../db/lis-run-order';
import { replacedLotOnDate } from '../domain/manage-validation';
import { viDate } from '../domain/local-date';

const APP_META_KEY = 'lisGatewaySettings';
const OWNER_KEY = 'lisGatewayOwner';
const FETCH_TIMEOUT_MS = 8000;
const ACK_RETRY_LIMIT = 20;
const QUEUE_PAGE_SIZE = 500;
const QUEUE_MAX_PAGES = 20;
const measurementTime = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});

class DecisionConflict extends Error {}
function gatewayError(error: unknown): IpcResult<never> {
  return { ok: false, error: { code: error instanceof DecisionConflict ? 'lis-decision-conflict' : 'gateway-error',
    message: error instanceof Error ? error.message : 'Không kết nối được LIS Gateway.' } };
}

interface LisImportReceipt {
  id: string; gateway_origin: string; message_id: string; point_id: string;
  record_json: string; imported_by: string; acknowledged_at: string;
}

function readSettings(db: Db): LisGatewaySettings {
  const row = db.prepare("SELECT value FROM app_meta WHERE key=?").get(APP_META_KEY) as { value: string } | undefined;
  if (!row) return DEFAULT_LIS_GATEWAY_SETTINGS;
  try {
    const parsed = JSON.parse(row.value);
    return {
      enabled: parsed.enabled === true,
      url: normalizeGatewayUrl(parsed.url) || DEFAULT_LIS_GATEWAY_SETTINGS.url,
      token: typeof parsed.token === 'string' ? parsed.token : '',
    };
  } catch {
    return DEFAULT_LIS_GATEWAY_SETTINGS;
  }
}

async function gatewayFetch(settings: LisGatewaySettings, path: string, init: { method?: string; body?: unknown } = {}): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(settings.url + path, {
      method: init.method || 'GET',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        ...(settings.token ? { authorization: `Bearer ${settings.token}` } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) throw new Error('Token Gateway sai hoặc chưa nhập.');
      if (res.status === 409 || res.status === 404) throw new DecisionConflict(body.message || 'Không đối chiếu được bản tin Gateway.');
      throw new Error(body && body.message ? body.message : `HTTP ${res.status}`);
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

/** Hàng chờ `pending` của Gateway — nguồn duy nhất của bản ghi LIS. Đọc hết
 * các trang theo `nextCursor`: bản tin chưa ánh xạ vẫn ở trạng thái chờ, nếu
 * chỉ đọc trang đầu thì chúng chiếm chỗ và che mất bản tin hợp lệ mới hơn. */
async function fetchPending(settings: LisGatewaySettings): Promise<LisQueueRecord[]> {
  const items: LisQueueRecord[] = [];
  let after = '';
  for (let page = 0; page < QUEUE_MAX_PAGES; page++) {
    const body = await gatewayFetch(settings, `/api/v1/qc-results?status=pending&limit=${QUEUE_PAGE_SIZE}${after ? `&after=${encodeURIComponent(after)}` : ''}`);
    if (Array.isArray(body.items)) items.push(...body.items.filter((item: LisQueueRecord | null) => item && typeof item === 'object' && item.message && typeof item.message === 'object'));
    // Gateway giả lập cũ không trả `nextCursor`; khi đó chỉ có một trang.
    const next = typeof body.nextCursor === 'string' ? body.nextCursor : '';
    if (!next || next === after) break;
    after = next;
  }
  return items;
}

/** Chuỗi gửi sang Gateway: một dòng, không ký tự điều khiển, không quá `max`
 * (Gateway từ chối cả lô nếu sai, khiến điểm đã lưu không xác nhận được).
 * Người quyết định tối đa 200 ký tự như họ tên trong QC Lab. */
function gatewayText(value: unknown, max: number): string {
  let out = '';
  // Cắt theo ký tự Unicode để không tách đôi cặp surrogate; Gateway đo theo độ dài chuỗi JS.
  for (const ch of String(value || '').replace(/[\u0000-\u001f\u007f-\u009f]+/gu, ' ').replace(/\s+/gu, ' ').trim()) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out.trim();
}
const gatewayActorName = (name: string) => gatewayText(name, 200) || 'QC Lab';

export function createLisHandlers(db: Db) {
  const accepting = new Map<string, Promise<IpcResult<ImportOutcome>>>();
  const rejecting = new Set<string>();
  const reconciling = new Set<string>();
  const owner = () => (db.prepare('SELECT value FROM app_meta WHERE key=?').get(OWNER_KEY) as { value: string } | undefined)?.value;
  const initializeOwner = writeCommand(db, 'initializeLisOwner', 'write', (w): IpcResult<string> => {
    const id = crypto.randomUUID();
    w.commit(tx => {
      db.prepare('INSERT INTO app_meta(key,value) VALUES (?,?)').run(OWNER_KEY, id);
      tx.audit('Khởi tạo mã máy nhận LIS', 'Dùng để tiếp tục xử lý bản tin sau khi mất kết nối.');
      tx.changed(['app_meta']);
    });
    return { ok: true, data: id };
  });
  function destination(record: LisQueueRecord): LisQueueRecord['destination'] {
    if (!record.resolved?.qclabTestId) return;
    const row = db.prepare(`SELECT i.id AS instrument_id, i.name AS instrument_name, t.name AS test_name
      FROM tests t JOIN instruments i ON t.instrument_id=i.id WHERE t.id=?`).get(record.resolved.qclabTestId) as
      { instrument_id: string; instrument_name: string; test_name: string } | undefined;
    if (row) return { instrumentId: row.instrument_id, instrumentName: row.instrument_name, testName: row.test_name };
  }

  const busy = (): IpcResult<never> => ({ ok: false, error: { code: 'lis-busy', message: 'Bản tin này đang được xử lý. Hãy làm mới để đối chiếu.' } });
  async function hold(settings: LisGatewaySettings, record: LisQueueRecord, release: boolean): Promise<LisQueueRecord> {
    const result = await gatewayFetch(settings, '/api/v1/qc-results/' + (release ? 'release' : 'reserve'), { method: 'POST', body: {
      messageId: record.message.messageId, mappingVersion: record.resolved.mappingVersion, owner: owner(),
    } });
    const saved = result.record as LisQueueRecord | undefined;
    if (saved?.message?.messageId !== record.message.messageId || lisMessageFingerprint(saved) !== lisMessageFingerprint(record)
      || saved.status !== 'pending' || (!release && (!saved.reserved || lisTargetFingerprint(saved) !== lisTargetFingerprint(record)))) {
      throw new DecisionConflict('Gateway chưa xác nhận đúng bản tin và ánh xạ. Hãy làm mới để đối chiếu.');
    }
    return saved;
  }

  function receiptOf(settings: LisGatewaySettings, messageId: string): LisImportReceipt | undefined {
    return db.prepare('SELECT * FROM lis_imports WHERE gateway_origin=? AND message_id=?')
      .get(lisGatewayKey(settings.url), messageId) as LisImportReceipt | undefined;
  }

  function sameSource(receipt: LisImportReceipt, record: LisQueueRecord): boolean {
    try { return lisMessageFingerprint(JSON.parse(receipt.record_json)) === lisMessageFingerprint(record); }
    catch { return false; }
  }

  /** Dấu vết đã nhận cùng bản tin GỐC (nguồn + mã của LIS) dưới một mã Gateway
   * khác. Xảy ra khi Gateway được phục hồi từ bản sao lưu cũ rồi LIS gửi lại:
   * Gateway cấp UUID mới, chỉ chống trùng theo UUID sẽ tạo thêm điểm QC. */
  function receiptOfSource(settings: LisGatewaySettings, record: LisQueueRecord): LisImportReceipt | undefined {
    const sourceId = lisText(record.source?.sourceId), sourceMessageId = lisText(record.source?.messageId);
    if (!sourceId || !sourceMessageId) return undefined;
    return db.prepare(`SELECT * FROM lis_imports WHERE gateway_origin=? AND message_id<>?
      AND CASE WHEN json_valid(record_json) THEN json_extract(record_json,'$.source.sourceId') END=?
      AND CASE WHEN json_valid(record_json) THEN json_extract(record_json,'$.source.messageId') END=? LIMIT 1`)
      .get(lisGatewayKey(settings.url), lisText(record.message.messageId), sourceId, sourceMessageId) as LisImportReceipt | undefined;
  }
  const duplicateSourceReason = (record: LisQueueRecord) => `Bản tin gốc ${record.source?.messageId} của nguồn ${record.source?.sourceId} đã được nhận thành điểm QC dưới mã Gateway khác (thường do phục hồi Gateway từ bản sao lưu). Không nhận lại; đối chiếu rồi Bỏ bản tin này.`;

  function prepareRecord(record: LisQueueRecord): IpcResult<LisPointInput> {
    const point = resultToPointInput(record);
    if (!point) return { ok: false, error: { code: 'invalid-record', message: 'Bản tin LIS thiếu hoặc sai giá trị đo, lô đã ánh xạ, đơn vị, mức QC hoặc thời điểm đo. Không tự điền giá trị 0 hay chọn lô thay thế.' } };
    const test = db.prepare('SELECT unit FROM tests WHERE id=?').get(point.testId) as { unit: string } | undefined;
    if (!test) return { ok: false, error: { code: 'missing-test', message: 'Không còn xét nghiệm được ánh xạ từ LIS.' } };
    if (!lisText(test.unit) || lisText(test.unit) !== point.unit) {
      return { ok: false, error: { code: 'lis-unit-mismatch', message: `Đơn vị LIS (${point.unit}) không khớp đơn vị xét nghiệm (${test.unit || 'chưa khai'}). Kiểm tra ánh xạ; phần mềm không tự quy đổi giá trị.` } };
    }
    const current = db.prepare(`SELECT q.lot_no,l.qc_lot_id,l.mean_sd_history_json FROM test_levels l JOIN qc_lots q ON q.id=l.qc_lot_id
      WHERE l.test_id=? AND l.level=?`).get(point.testId, point.level) as { lot_no: string; qc_lot_id: string; mean_sd_history_json: string } | undefined;
    if (current?.lot_no !== point.lotNo && !listParallelColumns(db, point.testId).some((column) => column.level === point.level && column.lot === point.lotNo)) {
      const replaced = replacedLotOnDate(current?.mean_sd_history_json, current?.qc_lot_id || '', point.date);
      const wasUsed = replaced && (db.prepare('SELECT lot_no FROM qc_lots WHERE id=?').get(replaced.lotId) as { lot_no: string } | undefined)?.lot_no === point.lotNo;
      return { ok: false, error: { code: 'lis-lot-mismatch', message: `Lô LIS (${point.lotNo}) không phải lô đang dùng hoặc lô song song hợp lệ của mức QC này. ${wasUsed
        ? `Lô này còn dùng vào ngày ${viDate(point.date)}: nhập kết quả ở thẻ Nhập QC đúng ngày đó, chọn lô ${point.lotNo}, rồi Bỏ bản tin này.` : 'Kiểm tra ánh xạ lô trước khi nhận.'}` } };
    }
    return { ok: true, data: point };
  }

  const confirmReceipt = writeCommand(db, 'confirmLisReceipt', 'write', (w, receipt: LisImportReceipt): IpcResult<ImportOutcome> => {
    const current = db.prepare('SELECT acknowledged_at FROM lis_imports WHERE id=?').get(receipt.id) as { acknowledged_at: string } | undefined;
    if (!current) return { ok: false, error: { code: 'missing-receipt', message: 'Không còn dấu vết bản tin LIS đã nhận.' } };
    if (current.acknowledged_at) return w.noChange({ pointId: receipt.point_id });
    w.commit((tx) => {
      db.prepare('UPDATE lis_imports SET acknowledged_at=? WHERE id=?').run(nowIso(), receipt.id);
      tx.audit('Xác nhận nhận QC với LIS', `Bản tin ${receipt.message_id}`, receipt.point_id);
      tx.changed(['lis_imports']);
    });
    return { ok: true, data: { pointId: receipt.point_id } };
  });

  function pendingAcknowledgement(receipt: LisImportReceipt, error: unknown): IpcResult<ImportOutcome> {
    if (error instanceof DecisionConflict) return { ok: true, data: { pointId: receipt.point_id,
      gatewayWarning: `Điểm QC đã lưu. Cần đối chiếu bản tin ${receipt.message_id} với Gateway. ${error.message} Nếu cần loại điểm, hãy dùng Huỷ QC.` } };
    return { ok: true, data: { pointId: receipt.point_id,
      gatewayWarning: `Điểm QC đã được lưu, chưa xác nhận được với Gateway (${error instanceof Error ? error.message : 'lỗi kết nối'}). Mã bản tin đã được giữ; nhận lại hoặc làm mới hàng chờ sẽ thử xác nhận lại và không tạo thêm điểm QC.` } };
  }

  async function acknowledge(settings: LisGatewaySettings, receipt: LisImportReceipt, actor: Actor): Promise<IpcResult<ImportOutcome>> {
    try {
      const record = JSON.parse(receipt.record_json) as LisQueueRecord;
      const mappingVersion = record.resolved?.mappingVersion;
      const result = await gatewayFetch(settings, '/api/v1/qc-results/decide', { method: 'POST', body: {
        messageId: receipt.message_id, status: 'imported', by: gatewayActorName(receipt.imported_by),
        ...(mappingVersion ? { mappingVersion, owner: owner(), sourceId: record.source?.sourceId, sourceMessageId: record.source?.messageId } : {}),
      } });
      if (mappingVersion && (result.record?.status !== 'imported' || result.record?.message?.messageId !== receipt.message_id
        || !sameSource(receipt, result.record) || lisTargetFingerprint(result.record) !== lisTargetFingerprint(record))) {
        throw new DecisionConflict('Nguồn, đích hoặc quyết định của Gateway không khớp biên nhận.');
      }
      const confirmed = confirmReceipt(receipt, actor);
      return confirmed.ok ? confirmed : pendingAcknowledgement(receipt, new Error(confirmed.error.message));
    } catch (error) { return pendingAcknowledgement(receipt, error); }
  }

  /** Token Gateway là bí mật: chỉ quản trị viên (người cấu hình) nhận được.
   * Trước đây kênh này trả cả token mà không cần đăng nhập. */
  function getSettings(actor: Actor): LisGatewaySettings {
    const settings = readSettings(db);
    return actor.role === 'admin' ? settings : { ...settings, token: '' };
  }

  const adminOnly = (actor: Actor) => (actor.role === 'admin' ? null : { ok: false as const, error: { code: 'forbidden', message: 'Chỉ quản trị viên mới được cấu hình LIS Gateway.' } });
  const saveSettings = writeCommand(db, 'saveSettings', adminOnly, (w, input: { data: { enabled: boolean; url: string; token: string } }): IpcResult<LisGatewaySettings> => {
    const url = normalizeGatewayUrl(input.data.url);
    if (input.data.enabled && !url) {
      return { ok: false, error: { code: 'invalid-url', message: 'Địa chỉ Gateway không hợp lệ — chỉ chấp nhận http://127.0.0.1:8787 hoặc http://localhost:8787.' } };
    }
    const settings: LisGatewaySettings = { enabled: input.data.enabled === true, url: url || DEFAULT_LIS_GATEWAY_SETTINGS.url, token: String(input.data.token || '') };
    w.commit((tx) => {
      db.prepare("INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(APP_META_KEY, JSON.stringify(settings));
      db.prepare('INSERT OR IGNORE INTO app_meta(key,value) VALUES (?,?)').run(OWNER_KEY, crypto.randomUUID());
      tx.audit('Cấu hình LIS Gateway', settings.enabled ? `Bật, url=${settings.url}` : 'Tắt', '');
      // Trước đây thiếu lời báo này: trang đang mở không biết cấu hình LIS đã đổi.
      tx.changed(['app_meta']);
    });
    return { ok: true, data: settings };
  });

  let retryAfter = '';
  async function pullQueue(actor: Actor): Promise<IpcResult<LisQueue>> {
    const denied = requireWrite(actor);
    if (denied) return denied;
    const settings = readSettings(db);
    if (!settings.enabled) return { ok: false, error: { code: 'disabled', message: 'LIS Gateway chưa được bật.' } };
    try {
      await gatewayFetch(settings, '/health');
      const items = await fetchPending(settings);
      const completed = new Set<string>();
      const warnings: string[] = [];
      const records = new Map(items.map(record => [record.message.messageId, record]));
      // Bản đã được Gateway nhận nhưng mất phản hồi không còn ở hàng chờ.
      // Duyệt luân phiên để một bản lỗi kéo dài không chặn các bản còn lại.
      const retries = db.prepare(`SELECT * FROM lis_imports WHERE gateway_origin=? AND acknowledged_at=''
        ORDER BY (id<=?), id LIMIT ?`).all(lisGatewayKey(settings.url), retryAfter, ACK_RETRY_LIMIT) as unknown as LisImportReceipt[];
      retryAfter = retries.at(-1)?.id ?? '';
      await Promise.all(retries.map(async receipt => {
        const id = receipt.message_id, record = records.get(id);
        if ((record && !sameSource(receipt, record)) || accepting.has(id) || reconciling.has(id)) return;
        reconciling.add(id);
        try {
          const result = await acknowledge(settings, receipt, actor);
          if (result.ok && !result.data.gatewayWarning) completed.add(id);
          else warnings.push(result.ok ? result.data.gatewayWarning! : result.error.message);
        } finally { reconciling.delete(id); }
      }));
      const pending: LisQueueRecord[] = [], unresolved: LisQueueRecord[] = [];
      let releases = ACK_RETRY_LIMIT;
      for (let record of items) {
        if (completed.has(record.message.messageId)) continue;
        const id = lisText(record.message.messageId);
        const receipt = receiptOf(settings, id);
        if (!receipt && record.reserved) {
          if (accepting.has(id) || reconciling.has(id)) continue;
          if (!owner() || releases-- <= 0) {
            warnings.push(`Bản tin ${id} đang được giữ tại Gateway. Hãy đối chiếu và làm mới.`);
            continue;
          }
          // Máy dừng trước khi ghi điểm. Chỉ đúng máy đã giữ bản tin mới
          // trả lại được cho hàng chờ, rồi phải xem lại ánh xạ mới nhất.
          reconciling.add(id);
          try { record = await hold(settings, record, true); }
          catch (error) { warnings.push(`${id} · ${error instanceof Error ? error.message : 'Chưa trả lại được bản tin.'}`); continue; }
          finally { reconciling.delete(id); }
        }
        const measured = Date.parse(record.message.measuredAt);
        record = { ...record, destination: destination(record), measuredLocal: Number.isFinite(measured) ? measurementTime.format(measured) : '' };
        if (!receipt && receiptOfSource(settings, record)) {
          unresolved.push({ ...record, resolved: { ...record.resolved, ok: false, reason: duplicateSourceReason(record), code: 'DUPLICATE_SOURCE' } });
          continue;
        }
        if (!receipt && record.resolved?.ok !== true) { unresolved.push(record); continue; }
        const prepared = receipt ? null : prepareRecord(record);
        const reason = receipt && !sameSource(receipt, record) ? 'Mã bản tin LIS đã nhận nhưng nội dung nguồn đã thay đổi. Cần đối chiếu tại Gateway.'
          : prepared && !prepared.ok ? prepared.error.message : '';
        if (reason) unresolved.push({ ...record, resolved: { ...record.resolved, ok: false, reason, code: 'INVALID_IMPORT' } });
        else (record.resolved?.ok || receipt ? pending : unresolved).push(record);
      }
      return { ok: true, data: { pending, unresolved, ...(warnings.length ? { warnings } : {}) } };
    } catch (e) {
      return { ok: false, error: { code: 'gateway-error', message: e instanceof Error ? e.message : 'Không kết nối được LIS Gateway.' } };
    }
  }

  /** Điểm QC và dấu vết nguồn cùng commit; mọi lượt nhận lại chỉ gửi xác nhận. */
  async function importResult(input: { data: { record: LisQueueRecord } & LisImportAnswers }, actor: Actor): Promise<IpcResult<ImportOutcome>> {
    const denied = requireWrite(actor);
    if (denied) return denied;
    // Bản người dùng xem chỉ dùng để đối chiếu. Mọi giá trị ghi vào điểm
    // đều đọc lại từ Gateway, không lấy từ dữ liệu máy trạm gửi lên.
    const messageId = lisText(input?.data?.record?.message?.messageId);
    if (!messageId || messageId.length > 200) return { ok: false, error: { code: 'invalid-record', message: 'Mã bản tin LIS phải có từ 1 đến 200 ký tự.' } };
    if (rejecting.has(messageId) || reconciling.has(messageId)) return busy();
    const running = accepting.get(messageId);
    if (running) return running;
    const operation = acceptRecord(input.data.record, messageId, actor, input.data);
    accepting.set(messageId, operation);
    try { return await operation; } finally { accepting.delete(messageId); }
  }

  async function acceptRecord(seen: LisQueueRecord, messageId: string, actor: Actor, answers: LisImportAnswers): Promise<IpcResult<ImportOutcome>> {
    const settings = readSettings(db);
    if (!settings.enabled) return { ok: false, error: { code: 'disabled', message: 'LIS Gateway chưa được bật.' } };
    let receipt = receiptOf(settings, messageId);
    if (receipt?.acknowledged_at) return { ok: true, data: { pointId: receipt.point_id } };
    let record: LisQueueRecord | undefined;
    try {
      record = (await fetchPending(settings)).find((item) => item?.message?.messageId === messageId);
    } catch (e) {
      if (receipt) return pendingAcknowledgement(receipt, e);
      return { ok: false, error: { code: 'gateway-error', message: e instanceof Error ? e.message : 'Không kết nối được LIS Gateway.' } };
    }
    // Yêu cầu khác có thể đã nhận cùng bản tin trong lúc chờ mạng.
    receipt = receiptOf(settings, messageId);
    if (receipt) {
      if (record && !sameSource(receipt, record)) return { ok: false, error: { code: 'lis-message-conflict', message: 'Mã bản tin LIS đã được dùng cho nội dung đo khác. Điểm đã nhận được giữ nguyên; cần đối chiếu tại Gateway.' } };
      return acknowledge(settings, receipt, actor);
    }
    if (!record) return { ok: false, error: { code: 'not-pending', message: 'Kết quả này không còn trong hàng chờ của Gateway (có thể đã được nhận hoặc bỏ ở máy khác). Tải lại hàng chờ.' } };
    if (receiptOfSource(settings, record)) return { ok: false, error: { code: 'lis-duplicate-source', message: duplicateSourceReason(record) } };
    const stale = (): IpcResult<never> => ({ ok: false, error: { code: 'lis-target-changed',
      message: 'Ánh xạ, máy đích hoặc bản tin đã thay đổi. Hãy làm mới và đối chiếu lại trước khi nhận.' } });
    if (record.resolved?.ok && (lisTargetFingerprint(seen) !== lisTargetFingerprint(record)
      || ((seen.destination || record.resolved.mappingVersion) && lisMessageFingerprint(seen) !== lisMessageFingerprint(record)))) return stale();
    const initial = prepareRecord(record);
    if (!initial.ok) return initial;
    const locked = !!record.resolved.mappingVersion;
    if (locked) {
      if (!owner()) {
        const initialized = initializeOwner(actor);
        if (!initialized.ok) return initialized;
      }
      try { record = await hold(settings, record, false); }
      catch (error) { return gatewayError(error); }
    }
    let committed = false;
    try {
      const current = readSettings(db);
      if (!current.enabled || current.url !== settings.url || current.token !== settings.token) return stale();
      const target = destination(record);
      if ((locked || seen.destination) && (!target || target.instrumentId !== seen.destination?.instrumentId
        || target.instrumentName !== seen.destination.instrumentName || target.testName !== seen.destination.testName)) return stale();
      if (receiptOfSource(settings, record)) return { ok: false, error: { code: 'lis-duplicate-source', message: duplicateSourceReason(record) } };
      const prepared = prepareRecord(record);
      if (!prepared.ok) return prepared;
      const pointInput = { ...prepared.data, runId: lisRunId(db, prepared.data, record.message.measuredAt) };
      const moved = !!prepared.data.runId && prepared.data.runId !== pointInput.runId;
      const sourceRecord = { ...record, destination: target };
      const entry = createEntryHandlers(db, { onPointAdded(pointId, tx) {
        db.prepare(`INSERT INTO lis_imports(id,gateway_origin,message_id,point_id,record_json,imported_at,imported_by)
          VALUES (?,?,?,?,?,?,?)`).run(uid(), lisGatewayKey(settings.url), messageId, pointId, JSON.stringify(sourceRecord), nowIso(), actor.name);
        tx.audit('Nhận QC từ LIS', `Bản tin ${messageId} · lô ${pointInput.lotNo} · đơn vị ${pointInput.unit}${moved ? ` · lần chạy ${prepared.data.runId} lưu là ${pointInput.runId} theo giờ đo` : ''}`, pointId);
        tx.changed(['lis_imports'], [pointInput.testId]);
      }, beforePointAdded({ val, mean, sd }) {
        const deviation = extremeQcPointDeviation(val, mean, sd);
        return deviation == null || deviation === answers.confirmedDeviation ? null
          : { code: 'extreme-value', message: 'Giá trị QC vượt ngưỡng ±5 SD. Kiểm tra lại rồi xác nhận trước khi nhận.', deviation };
      } });
      const saved = entry.addPoint({ data: { ...pointInput, retroReason: answers.retroReason } }, actor);
      if (!saved.ok) return { ok: false, error: saved.error };
      committed = true;
      const acknowledged = await acknowledge(settings, receiptOf(settings, messageId)!, actor);
      return acknowledged.ok ? { ok: true, data: { ...acknowledged.data, point: saved.data } } : acknowledged;
    } finally {
      if (locked && !committed && !receiptOf(settings, messageId)) {
        try { await hold(settings, record, true); }
        catch { /* Lần làm mới sau sẽ trả lại bản tin nếu vẫn chưa có biên nhận. */ }
      }
    }
  }

  // Bỏ một kết quả là quyết định về dữ liệu QC: cùng mức quyền với nhận kết
  // quả. Trước đây vai trò chỉ-xem cũng bỏ được.
  const rejectResult = writeCommandAsync(db, 'rejectResult', 'write', async (w, input: { data: { messageId: string; note?: string } }): Promise<IpcResult<{ messageId: string }>> => {
    const actor = w.actor;
    const settings = readSettings(db);
    if (!settings.enabled) return { ok: false, error: { code: 'disabled', message: 'LIS Gateway chưa được bật.' } };
    const messageId = lisText(input?.data?.messageId);
    if (!messageId || messageId.length > 200) return { ok: false, error: { code: 'invalid-record', message: 'Mã bản tin LIS phải có từ 1 đến 200 ký tự.' } };
    if (receiptOf(settings, messageId)) return { ok: false, error: { code: 'already-imported', message: 'Bản tin này đã được ghi thành điểm QC. Dùng Nhận hoặc Làm mới để gửi lại xác nhận. Không bỏ bản tin đã nhận.' } };
    if (accepting.has(messageId) || rejecting.has(messageId) || reconciling.has(messageId)) return busy();
    rejecting.add(messageId);
    const note = gatewayText(input.data.note, 1000);
    let source: LisQueueRecord['source'];
    try {
      const result = await gatewayFetch(settings, '/api/v1/qc-results/decide', { method: 'POST', body: { messageId, status: 'rejected', by: gatewayActorName(actor.name), note } });
      source = result.record?.source;
    } catch (e) {
      return gatewayError(e);
    } finally { rejecting.delete(messageId); }
    // Dữ liệu QC không đổi (kết quả bị bỏ nằm ở Gateway); chỉ nhật ký ghi lại quyết định.
    w.commit((tx) => {
      const origin = source ? ` · Nguồn ${source.sourceId} · Mã gốc ${source.messageId}` : '';
      tx.audit('Bỏ kết quả QC từ LIS', `Bản tin ${messageId}${origin}${note ? ' · ' + note : ''}`, messageId);
      tx.changed(['activity']);
    });
    return { ok: true, data: { messageId: input.data.messageId } };
  });

  return { getSettings, saveSettings, pullQueue, importResult, rejectResult };
}

export type LisHandlers = ReturnType<typeof createLisHandlers>;


