// Đồng bộ Firebase cho app — CHỈ để sao lưu (kế hoạch kiến trúc B): một máy
// đẩy toàn bộ CSDL lên. Dữ liệu SQLite luôn được đóng thành backup có checksum
// trước khi rời máy; Firebase chỉ lưu một "vỏ" RTDB (_ts/_client) quanh backup
// đó. Không gửi mật khẩu hay token qua renderer hoặc lưu xuống DB.
//
// Từ 2026-09-26: đẩy tự động theo chu kỳ 15 phút khi có thay đổi và khi đóng
// app (trước đây 1 giây sau MỖI thao tác ghi); dựng gói ở tiến trình phụ khi
// chạy bằng tệp CSDL (`sync/firebase-push-worker.ts`); đo cỡ trước khi gửi.
import type { Db } from '../db/sqlite-like';
import { SCHEMA_VERSION } from '../db/schema';
import { chainWarningNote, listTableNames, recordsLostByRestore, replaceAllTables, withRestoreSource, type RestoreSource } from '../db/table-io';
import { writeSafetySnapshot } from '../db/sqlite-backup';
import { validateBackupEnvelope } from '../domain/backup';
import { protectionOf } from '../db/data-protection';
import { buildFirebasePayload, encodeFirebasePayload, decodeFirebasePayload, formatMb, sizeVerdict, FIREBASE_MAX_WRITE_BYTES, type FirebasePayload } from '../sync/firebase-payload';
import { randomUUID } from 'node:crypto';
import type { PushResponse, PushRunner } from '../sync/firebase-payload';
import type { FirebaseSecretStore } from '../sync/firebase-secret-store';
import { openDatabase } from '../db/open-database';
import { cleanFirebaseEmail, cleanLabCode, parseFirebaseConfig, type FirebaseConfig } from '../domain/firebase-validation';
import { createFirebaseClient, FirebaseSessionExpiredError, type FirebaseSession } from '../domain/firebase-client';
import { MACHINE_LOCAL_META_KEYS, mergeUsersForPull } from '../domain/cloud-backup';
import { type IpcResult } from './shared';
import { writeCommand, writeCommandAsync, type WriteSteps } from './write-command';
import { quoteIdent } from '../db/sql-ident';
import { keepOperationMode, operationModeRestoreMessage, readOperationMode } from '../db/operation-mode';
import type { FirebaseConnectResult, FirebaseSettings, FirebaseSyncResult } from '../../shared/qc-api';

const CONFIG_KEY = 'firebaseConfig';
const EMAIL_KEY = 'firebaseEmail';
const LAB_CODE_KEY = 'firebaseLabCode';
const STATUS_KEY = 'firebaseLastStatus';
const CONFLICT_KEY = 'firebaseConflictPending';
const REVISION_KEY = 'firebasePendingRevision';
const MERGE_KEY = 'firebasePendingMerge';
/** Mốc `_ts` của bản đám mây mà máy này đã gửi hoặc đã khớp. Lúc đang gửi có
 * thêm mốc của gói đó, vì máy chủ có thể nhận rồi mà máy này mất phản hồi. */
const KNOWN_KEY = 'firebaseKnownVersions';
const CONFLICT_STATUS = 'Cần chọn hướng đồng bộ';
const TOO_LARGE_PREFIX = 'Không đẩy lên';

type FirebaseClient = ReturnType<typeof createFirebaseClient>;

/** Chu kỳ đẩy tự động khi có thay đổi (người dùng chốt 2026-09-26). */
export const FIREBASE_PUSH_PERIOD_MS = 15 * 60 * 1000;


export interface FirebaseHandlerOptions {
  /** Đường dẫn tệp CSDL + bộ chạy tiến trình phụ. Thiếu một trong hai (test,
   * CSDL trong bộ nhớ, bản xem trước) thì dựng và gửi ngay trên luồng này. */
  dbPath?: string;
  pushRunner?: PushRunner;
  periodMs?: number;
  /** Nơi giữ refresh token ngoài CSDL, để sao lưu tự động chạy tiếp sau khi
   * mở lại app mà không lưu mật khẩu. Không có (test, bản xem trước) thì phiên
   * chỉ sống trong RAM như trước. */
  secretStore?: FirebaseSecretStore;
  now?: () => number;
}

/** idToken được làm mới khi còn dưới mức này trước hạn. */
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;
const SESSION_EXPIRED_STATUS = 'Phiên đám mây đã hết hạn — cần kết nối lại bằng mật khẩu Firebase';

const busyResult = (): IpcResult<never> => ({ ok: false, error: { code: 'firebase-busy', message: 'Firebase đang xử lý thao tác khác. Hãy thử lại khi hoàn tất.' } });
function remoteTime(payload: FirebasePayload): string {
  const date = new Date(payload._ts);
  return Number.isFinite(date.getTime()) ? date.toISOString() : '';
}

export function createFirebaseHandlers(db: Db, userDataDir: string, client: FirebaseClient = createFirebaseClient(), options: FirebaseHandlerOptions = {}) {
  let session: FirebaseSession | null = null;
  let config: FirebaseConfig | null = null;
  let labCode = '';
  let syncing = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Thời điểm có thay đổi đầu tiên chưa đẩy; `null` = đã đẩy hết. Hẹn giờ
   * tính từ mốc này chứ không dời theo mỗi thay đổi mới, nên phòng xét nghiệm
   * nhập liên tục vẫn được đẩy đều 15 phút một lần. */
  let dirtySince: number | null = null;
  let nextPushAt: number | null = null;
  /** Lần thử đẩy gần nhất (thành công hay không), để lần thử lại sau một lần
   * hỏng cách đủ một chu kỳ. */
  let lastAttemptAt: number | null = null;
  const periodMs = options.periodMs ?? FIREBASE_PUSH_PERIOD_MS;
  const now = options.now ?? Date.now;

  const meta = (key: string) => (db.prepare('SELECT value FROM app_meta WHERE key=?').get(key) as { value: string } | undefined)?.value || '';
  const setMeta = (key: string, value: string) => db.prepare('INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
  function pendingMerge(): { path: string; checksum: string; ts: number; etag?: string } | null {
    try { return JSON.parse(meta(MERGE_KEY) || 'null'); } catch { return null; }
  }
  function conflictPending(): boolean {
    const saved = meta(CONFLICT_KEY);
    // Bản cũ chỉ lưu dòng trạng thái. Vẫn chặn ngay khi mở dữ liệu cũ.
    return saved === '1' || (!saved && meta(STATUS_KEY) === CONFLICT_STATUS);
  }
  const setStatus = (value: string) => {
    if (!meta(CONFLICT_KEY) && conflictPending()) setMeta(CONFLICT_KEY, '1');
    setMeta(STATUS_KEY, value);
  };
  /** Trạng thái lỗi chung, trừ khi `pushNow()` vừa ghi lý do cụ thể (gói quá cỡ). */
  const setFailureStatus = (value: string) => { const current = meta(STATUS_KEY); if (!current.startsWith(TOO_LARGE_PREFIX) && current !== SESSION_EXPIRED_STATUS && current !== CONFLICT_STATUS) setStatus(value); };

  function storedConfig(): FirebaseConfig | null {
    try { return meta(CONFIG_KEY) ? parseFirebaseConfig(meta(CONFIG_KEY)) : null; } catch { return null; }
  }
  function settings(): FirebaseSettings {
    const savedConfig = config || storedConfig();
    const code = labCode || meta(LAB_CODE_KEY);
    return {
      labCode: code, email: meta(EMAIL_KEY), config: savedConfig ? JSON.stringify(savedConfig, null, 2) : '',
      connected: !!session && !!config, conflictPending: conflictPending(), status: (meta(STATUS_KEY) || 'Chưa kết nối') + pendingNote(),
      pendingMergePath: pendingMerge()?.path,
      dataPath: code ? `qclab-shared/${code}` : 'qclab-shared/{mã-phòng}',
    };
  }
  function pendingNote(): string {
    if (dirtySince == null || !session || !config || conflictPending()) return '';
    const at = nextPushAt ? ` · tự đẩy lúc ${new Date(nextPushAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : '';
    return ` · Có thay đổi chưa đẩy${at}`;
  }
  /** Lưu refresh token ra ngoài CSDL (null = xoá). */
  function rememberSession(value: FirebaseSession | null): void {
    options.secretStore?.write(value?.refreshToken ? JSON.stringify({ refreshToken: value.refreshToken, uid: value.uid }) : null);
  }
  function forgetSession(): void {
    session = null;
    rememberSession(null);
    clearPushTimer();
  }

  function clearPushTimer(): void {
    if (timer) { clearTimeout(timer); timer = null; }
    nextPushAt = null;
  }

  async function refreshIfNeeded(target: FirebaseConfig, current: FirebaseSession): Promise<FirebaseSession> {
    if (current.idToken && current.expiresAt - TOKEN_REFRESH_MARGIN_MS > now()) return current;
    if (!current.refreshToken) throw new FirebaseSessionExpiredError(SESSION_EXPIRED_STATUS);
    return client.refresh(target, current.refreshToken);
  }

  /** idToken còn hạn; sắp hết thì đổi bằng refresh token (GV6). Trước đây token
   * không được làm mới nên sao lưu tự động hỏng sau khoảng 1 giờ. Phiên không
   * làm mới được nữa thì quên phiên và báo cần kết nối lại. */
  async function token(): Promise<string> {
    if (!session || !config) throw new Error('Chưa kết nối Firebase.');
    try {
      const current = session;
      session = await refreshIfNeeded(config, current);
      if (session !== current) rememberSession(session);
    } catch (error) {
      if (error instanceof FirebaseSessionExpiredError) {
        forgetSession();
        setStatus(SESSION_EXPIRED_STATUS);
        throw new FirebaseSessionExpiredError(SESSION_EXPIRED_STATUS);
      }
      throw error;
    }
    return session.idToken;
  }

  /** Dựng gói, đo cỡ và gửi (hoặc chỉ dựng để lấy checksum khi `upload = false`). */
  async function runPush(upload: boolean, ifMatch?: string): Promise<PushResponse> {
    const target = config, code = labCode;
    const uploadToken = upload ? await token() : null;
    if (upload && (!target || !code || !uploadToken)) throw new Error('Chưa kết nối Firebase.');
    const key = protectionOf(db);
    // Cả tự đẩy sau khi mở lại cũng phải từ chối gói không đọc được.
    // Bản cục bộ chưa mã hoá không được ghi đè bản v3 của máy khác.
    const ts = Date.now();
    if (target && uploadToken) {
      const known = meta(KNOWN_KEY).split(',').filter(Boolean);
      if (!ifMatch) {
        const remote = await client.read(target, code, uploadToken, etag => { ifMatch = etag; });
        const parsed = remote == null ? null : parsePayload(remote);
        if ((key && !ifMatch) || (parsed && !parsed.ok)) {
          throw new Error('Không xác minh được phiên bản hoặc khoá của bản sao Firebase. Đã dừng ghi.');
        }
        // Máy khác đã ghi sau lần gửi của máy này: không đè lên. Máy nâng cấp từ
        // bản chưa nhớ mốc thì nhận bản đang có một lần rồi nhớ từ lần gửi này.
        if (parsed?.ok && known.length && !known.includes(String(parsed.data._ts)) && !conflictPending()) {
          setMeta(CONFLICT_KEY, '1');
          setStatus(CONFLICT_STATUS);
          throw new Error('Máy khác đã đưa bản mới lên Firebase. Hãy chọn hướng đồng bộ.');
        }
        known.splice(0, known.length, ...(parsed?.ok ? [String(parsed.data._ts)] : []));
      }
      setMeta(KNOWN_KEY, [...known, ts].join(','));
    }
    if (options.dbPath && options.pushRunner) {
      return options.pushRunner({ dbPath: options.dbPath, protectionKey: key, uploadUrl: target && uploadToken ? client.uploadUrl(target, code, uploadToken) : null, ifMatch, ts });
    }
    const payload = buildFirebasePayload(db, new Date(ts));
    const json = key ? encodeFirebasePayload(payload, key) : client.encode?.(payload) ?? JSON.stringify(payload);
    const size = sizeVerdict(Buffer.byteLength(json));
    if (size.kind === 'too-large') return { ok: false, code: 'too-large', message: 'Gói đồng bộ vượt giới hạn một lần ghi của Firebase.', bytes: size.bytes, ratio: size.ratio };
    if (target && uploadToken) await client.writeJson(target, code, uploadToken, json, ifMatch);
    return { ok: true, bytes: size.bytes, ts: payload._ts, checksum: payload.backup.checksum, ratio: size.ratio };
  }
  function parsePayload(value: unknown): { ok: true; data: FirebasePayload } | { ok: false; message: string } {
    if (!value) return { ok: false, message: 'empty' };
    const row = decodeFirebasePayload(value, protectionOf(db)) as Partial<FirebasePayload>;
    if ((value as { _version?: unknown })._version === 3 && !row.backup) {
      return { ok: false, message: 'Không mở được bản sao Firebase đã mã hoá. Kiểm tra khoá khôi phục của đơn vị.' };
    }
    if (row._format !== 'qclab-firebase' || !row.backup) {
      return { ok: false, message: 'Dữ liệu Firebase này không đúng định dạng sao lưu được hỗ trợ.' };
    }
    const checked = validateBackupEnvelope(row.backup, SCHEMA_VERSION);
    return checked.ok ? { ok: true, data: row as FirebasePayload } : { ok: false, message: checked.message };
  }
  function localHasOperationalData(): boolean {
    // So với đúng dữ liệu khởi tạo của phiên bản này. Chỉ bỏ qua tài khoản,
    // nhật ký và các khoá máy vì các phần đó luôn được giữ hoặc gộp lại.
    const empty = openDatabase(':memory:');
    try {
      const expected = new Set(listTableNames(empty));
      for (const table of listTableNames(db)) {
        if (!expected.delete(table)) return true;
        if (table === 'users' || table === 'activity') continue;
        const read = (from: Db, limit?: number) => {
          const local = table === 'app_meta' ? MACHINE_LOCAL_META_KEYS : [];
          const filter = local.length ? ` WHERE key NOT IN (${local.map(() => '?').join(',')}) ORDER BY key` : '';
          const rows = from.prepare(`SELECT * FROM ${quoteIdent(table)}${filter}${limit ? ' LIMIT ?' : ''}`)
            .all(...local, ...(limit ? [limit] : [])) as Record<string, unknown>[];
          // Mã phép so sánh hoá chất trống được sinh ngẫu nhiên ở mỗi máy.
          if (table === 'reagent_tests') for (const row of rows) delete row.id;
          return rows;
        };
        const seed = read(empty);
        if (JSON.stringify(read(db, seed.length + 1)) !== JSON.stringify(seed)) return true;
      }
      return expected.size > 0;
    } catch { return true; }
    finally { empty.close(); }
  }
  /** Chỉ xoá dấu chờ sau khi gửi thành công đúng phiên bản. Mọi ghi mới
   * trong lúc dựng hoặc đẩy gói vẫn phải đợi lần sao lưu tiếp theo. */
  async function pushNow(explicitResolution = false, ifMatch?: string): Promise<{ ts: number; bytes: number }> {
    if (conflictPending() && !explicitResolution) throw new Error(CONFLICT_STATUS);
    if (dirtySince === null) onDataChanged();
    const revision = meta(REVISION_KEY);
    const hadPending = dirtySince;
    dirtySince = null;
    lastAttemptAt = Date.now();
    clearPushTimer();
    let result: PushResponse;
    try {
      result = await runPush(true, ifMatch);
    } catch (error) {
      result = { ok: false, code: 'upload-failed', message: error instanceof Error ? error.message : String(error) };
    }
    if (!result.ok) {
      // Lần đẩy hỏng: giữ lại mốc thay đổi cũ để chu kỳ sau thử lại.
      if (hadPending != null && dirtySince == null) dirtySince = hadPending;
      if (dirtySince != null) schedule();
      if (result.code === 'too-large') {
        const text = `${TOO_LARGE_PREFIX}: gói đồng bộ ${formatMb(result.bytes ?? 0)} vượt giới hạn ${formatMb(FIREBASE_MAX_WRITE_BYTES)} mỗi lần ghi của Firebase. Dữ liệu vẫn lưu cục bộ; hãy dùng Xuất bản sao lưu (.sqlite).`;
        setStatus(text);
        throw new Error(text);
      }
      throw new Error(result.message);
    }
    setMeta(KNOWN_KEY, String(result.ts));
    db.prepare('DELETE FROM app_meta WHERE key=? AND value=?').run(REVISION_KEY, revision);
    if (meta(REVISION_KEY) && dirtySince == null) dirtySince = Date.now();
    const warn = sizeVerdict(result.bytes).kind === 'warn'
      ? ` · Cảnh báo: đã dùng ${Math.round(result.ratio * 100)}% giới hạn ${formatMb(FIREBASE_MAX_WRITE_BYTES)} mỗi lần ghi của Firebase — nên chuyển sang sao lưu bằng tệp .sqlite`
      : '';
    setStatus(`Đã đồng bộ ${new Date(result.ts).toLocaleString('vi-VN')} · ${formatMb(result.bytes)}${warn}`);
    return { ts: result.ts, bytes: result.bytes };
  }
  type Connection = { config: string; email: string; code: string };
  const savedConnection = (): Connection => ({ config: meta(CONFIG_KEY), email: meta(EMAIL_KEY), code: meta(LAB_CODE_KEY) });
  const writeConnection = (c: Connection) => { setMeta(CONFIG_KEY, c.config); setMeta(EMAIL_KEY, c.email); setMeta(LAB_CODE_KEY, c.code); };

  function activateConnection(target: FirebaseConfig, code: string, nextSession: FirebaseSession): void {
    config = target; labCode = code; session = nextSession;
    dirtySince = null; lastAttemptAt = null;
    rememberSession(nextSession);
    onDataChanged();
  }

  /** Tải dữ liệu đám mây về, trong lần ghi `w` của thao tác gọi nó. Cấu hình
   * kết nối `keep` không bị remote cũ ghi đè; luôn tạo đường lùi vật lý trước
   * khi RESTORE toàn bộ bảng. Nhật ký của máy được gộp, không bị thay — xem
   * hàm `replaceAllTables()`. */
  function restoreFromCloud(w: WriteSteps, remote: FirebasePayload, keep: Connection, etag?: string): string {
    // GV6: tài khoản của máy giữ nguyên, tài khoản chỉ có trên đám mây vào ở
    // trạng thái khoá (`mergeUsersForPull`); khoá riêng của máy (LIS, kết nối
    // Firebase) không bị bản đám mây ghi đè.
    const localUsers = db.prepare('SELECT * FROM users').all() as Record<string, unknown>[];
    const { users, addedLocked } = mergeUsersForPull(localUsers, remote.backup.data.users ?? []);
    const source: RestoreSource = { kind: 'json', data: { ...remote.backup.data, users } };
    // Chế độ vận hành: bản đám mây cũ hơn máy này không được xoá cứng điểm QC
    // hay hồ sơ (NCE, kỳ khoá, biên bản tháng, EQA…).
    if (readOperationMode(db)) {
      const losses = recordsLostByRestore(db, source);
      if (losses.length) throw new Error(operationModeRestoreMessage(losses));
    }
    const snapshot = writeSafetySnapshot(db, userDataDir, 'pre-firebase-pull');
    // Thay dữ liệu, giữ cờ chế độ vận hành, lưu kết nối và ghi nhật ký là MỘT
    // đơn vị; khoá ngoại phải tắt ngoài transaction nên `withRestoreSource` bọc ngoài.
    withRestoreSource(db, source, () => w.commit((tx) => {
      const outcome = keepOperationMode(db, () => replaceAllTables(db, source, {
        keepMetaKeys: MACHINE_LOCAL_META_KEYS, originalUsers: remote.backup.data.users ?? [],
      }));
      writeConnection(keep);
      setMeta(CONFLICT_KEY, '1');
      setMeta(MERGE_KEY, JSON.stringify({ path: snapshot, checksum: remote.backup.checksum, ts: remote._ts, etag }));
      const usersNote = localUsers.length
        ? `; giữ nguyên ${localUsers.length} tài khoản của máy${addedLocked.length ? `, thêm ${addedLocked.length} tài khoản từ đám mây ở trạng thái khoá (${addedLocked.join(', ')})` : ''}`
        : '';
      const keptNote = outcome.keptActivity ? `; giữ ${outcome.keptActivity} dòng nhật ký của máy chưa có trên đám mây` : '';
      tx.audit('Tải dữ liệu từ Firebase', `Phục hồi dữ liệu đám mây${usersNote}${keptNote}; bản an toàn trước đó tại ${snapshot}${chainWarningNote(outcome)}`, '');
      tx.changed(listTableNames(db));
    }));
    return snapshot;
  }

  function finishResolution() {
    setMeta(MERGE_KEY, '');
    setMeta(CONFLICT_KEY, '0');
  }

  async function sendAfterRestore(preRestoreSnapshotPath: string, etag?: string, activate?: () => void) {
    try {
      // CSDL đã được thay. Cả lỗi lưu phiên sau bước này cũng phải trả về
      // đường dẫn bản an toàn và cho phép thử lại riêng việc đẩy bản gộp.
      activate?.();
      await pushNow(true, etag);
      finishResolution();
      return { preRestoreSnapshotPath };
    } catch (error) {
      const warning = 'Đã phục hồi trên máy. Chưa đẩy được bản gộp lên Firebase. ' + (error instanceof Error ? error.message : '');
      setStatus(warning);
      return { preRestoreSnapshotPath, warning };
    }
  }

  // Cấu hình kết nối được lưu CÙNG transaction với dòng nhật ký, ở đúng nhánh
  // kết nối thành công. Trước đây nó được lưu trước khi đọc dữ liệu đám mây,
  // nên nhánh "cần chọn hướng" và "không tương thích" để lại cấu hình mà
  // không có dòng nhật ký nào.
  const connect = writeCommandAsync(db, 'connect', 'admin', async (w, input: { data: { labCode?: unknown; email?: unknown; password?: unknown; config?: unknown } }): Promise<IpcResult<FirebaseConnectResult>> => {
    if (syncing) return busyResult();
    syncing = true;
    clearPushTimer();
    try {
      const nextConfig = parseFirebaseConfig(input.data.config);
      const nextCode = cleanLabCode(input.data.labCode);
      const email = cleanFirebaseEmail(input.data.email);
      const password = String(input.data.password || '');
      if (!password) return { ok: false, error: { code: 'missing-password', message: 'Nhập mật khẩu Firebase Authentication để kết nối an toàn.' } };
      const nextSession = await refreshIfNeeded(nextConfig, await client.signIn(nextConfig, email, password));
      const connection: Connection = { config: JSON.stringify(nextConfig), email, code: nextCode };
      const sameTarget = nextCode === meta(LAB_CODE_KEY) && nextConfig.databaseURL === storedConfig()?.databaseURL;
      const keepConflict = sameTarget && conflictPending();
      const commitConnection = (detail: string, status: string, pending = false) => {
        w.commit((tx) => {
          writeConnection(connection);
          if (!keepConflict) setMeta(MERGE_KEY, '');
          setMeta(CONFLICT_KEY, pending ? '1' : '0');
          setStatus(status);
          tx.audit('Kết nối Firebase', detail, nextCode);
          tx.changed(['app_meta']);
        });
        activateConnection(nextConfig, nextCode, nextSession);
      };
      // Không dùng phiên mới để sao lưu cho tới khi đã đọc và phân loại bản đám mây.
      let etag: string | undefined;
      const raw = await client.read(nextConfig, nextCode, nextSession.idToken, version => { etag = version; });
      const parsed = parsePayload(raw);
      if (!parsed.ok && raw != null) {
        if (sameTarget) {
          w.commit((tx) => {
            setMeta(CONFLICT_KEY, '1');
            setStatus('Dữ liệu đám mây không tương thích');
            tx.audit('Tạm dừng Firebase', 'Dữ liệu đám mây không tương thích, cần chọn hướng đồng bộ', nextCode);
            tx.changed(['app_meta']);
          });
        } else setStatus('Dữ liệu đám mây không tương thích');
        return { ok: false, error: { code: 'invalid-remote', message: parsed.message } };
      }
      if (keepConflict) {
        commitConnection(`Kết nối lại ${nextCode}; vẫn chờ chọn hướng đồng bộ`, CONFLICT_STATUS, true);
        return { ok: true, data: { state: 'conflict', remoteUpdatedAt: parsed.ok ? remoteTime(parsed.data) : '' } };
      }
      if (!parsed.ok) {
        // Chưa cho tự đẩy đến khi lần ghi có điều kiện đầu tiên thành công.
        // Nếu máy khác vừa tạo bản sao hoặc kết nối bị ngắt, lần tự đẩy sau
        // khi mở lại không được bỏ qua điều kiện phiên bản này.
        commitConnection(`Kết nối ${nextCode} với UID ${nextSession.uid}`, 'Đang tạo bản sao đầu tiên', true);
        const sent = await pushNow(true, etag);
        finishResolution();
        return { ok: true, data: { state: 'pushed', remoteUpdatedAt: new Date(sent.ts).toISOString() } };
      }
      const local = await runPush(false);
      if (local.ok && local.checksum === parsed.data.backup.checksum) {
        commitConnection(`Kết nối ${nextCode}; dữ liệu đã khớp`, 'Đã kết nối · dữ liệu đã đồng bộ');
        setMeta(KNOWN_KEY, String(parsed.data._ts));
        return { ok: true, data: { state: 'in-sync', remoteUpdatedAt: remoteTime(parsed.data) } };
      }
      if (localHasOperationalData()) {
        commitConnection(`Kết nối ${nextCode}; dữ liệu cục bộ và đám mây khác nhau, chờ chọn hướng đồng bộ`, CONFLICT_STATUS, true);
        return { ok: true, data: { state: 'conflict', remoteUpdatedAt: remoteTime(parsed.data) } };
      }
      const snapshot = restoreFromCloud(w, parsed.data, connection, etag);
      const sent = await sendAfterRestore(snapshot, etag, () => activateConnection(nextConfig, nextCode, nextSession));
      return { ok: true, data: { ...sent, state: sent.warning ? 'pulled-pending' : 'in-sync', remoteUpdatedAt: remoteTime(parsed.data) } };
    } catch (error) {
      setStatus('Lỗi kết nối Firebase');
      return { ok: false, error: { code: 'connection-failed', message: error instanceof Error ? error.message : 'Không thể kết nối Firebase.' } };
    } finally { syncing = false; schedule(); }
  });

  const sync = writeCommandAsync(db, 'sync', 'admin', async (w, input: { data: { direction: 'push' | 'pull' | 'retry' } }): Promise<IpcResult<FirebaseSyncResult>> => {
    if (syncing) return busyResult();
    if (!session || !config || !labCode) return { ok: false, error: { code: 'not-connected', message: 'Hãy kết nối Firebase trước khi đồng bộ.' } };
    const direction = input?.data?.direction;
    if (direction !== 'push' && direction !== 'pull' && direction !== 'retry') return { ok: false, error: { code: 'invalid-direction', message: 'Hãy chọn hướng đồng bộ Firebase.' } };
    syncing = true;
    clearPushTimer();
    try {
      let etag: string | undefined;
      if (direction === 'retry') {
        const merge = pendingMerge();
        if (!merge) return { ok: false, error: { code: 'no-merge', message: 'Không còn bản gộp đang chờ đẩy.' } };
        const remote = parsePayload(await client.read(config, labCode, await token(), version => { etag = version; }));
        if (!remote.ok || merge.checksum !== remote.data.backup.checksum || merge.ts !== remote.data._ts || merge.etag !== etag) {
          return { ok: false, error: { code: 'remote-changed', message: 'Bản trên Firebase đã thay đổi. Hãy đối chiếu rồi chọn lại hướng đồng bộ.' } };
        }
      }
      if (direction === 'push' || direction === 'retry') {
        // Dữ liệu cục bộ không đổi; dòng nhật ký ghi trước để nằm trong gói đẩy lên.
        const code = labCode;
        w.commit((tx) => {
          tx.audit('Đẩy dữ liệu lên Firebase', `Đồng bộ lên ${code}`, code);
          tx.changed(['activity']);
        });
        const sent = await pushNow(true, etag);
        finishResolution();
        return { ok: true, data: { state: 'pushed', remoteUpdatedAt: new Date(sent.ts).toISOString() } };
      }
      const parsed = parsePayload(await client.read(config, labCode, await token(), version => { etag = version; }));
      if (!parsed.ok) return { ok: false, error: { code: 'invalid-remote', message: parsed.message === 'empty' ? 'Chưa có dữ liệu trên Firebase để tải về.' : parsed.message } };
      const snapshot = restoreFromCloud(w, parsed.data, savedConnection(), etag);
      // Tải về đã được xác nhận. Ghi bản đã gộp nhật ký sau khi phục hồi xong.
      const sent = await sendAfterRestore(snapshot, etag);
      return { ok: true, data: { ...sent, state: sent.warning ? 'pulled-pending' : 'pulled', remoteUpdatedAt: remoteTime(parsed.data) } };
    } catch (error) {
      setFailureStatus('Lỗi đồng bộ Firebase');
      return { ok: false, error: { code: 'sync-failed', message: error instanceof Error ? error.message : 'Đồng bộ Firebase thất bại.' } };
    } finally { syncing = false; schedule(); }
  });

  const disconnect = writeCommand(db, 'disconnect', 'admin', (w): IpcResult<null> => {
    if (syncing) return busyResult();
    // Xoá cấu hình, trạng thái và dòng nhật ký là MỘT đơn vị (kế hoạch B.4).
    w.commit((tx) => {
      writeConnection({ config: '', email: '', code: '' }); finishResolution(); setStatus('Đã ngắt kết nối');
      tx.audit('Ngắt Firebase', 'Ngắt đồng bộ đám mây; dữ liệu cục bộ được giữ nguyên', '');
      setMeta(REVISION_KEY, ''); setMeta(KNOWN_KEY, '');
      tx.changed(['app_meta']);
    });
    forgetSession(); config = null; labCode = '';
    dirtySince = null;
    return { ok: true, data: null };
  });

  function schedule(): void {
    if (timer || dirtySince == null || !canAutoPush()) return;
    // Tính từ mốc muộn hơn giữa thay đổi đầu tiên và lần thử gần nhất: sau một
    // lần đẩy hỏng (mạng, quá cỡ) thì chờ đủ một chu kỳ mới thử lại, không để
    // mỗi thao tác ghi mới kích hoạt một lần đẩy ngay.
    const base = Math.max(dirtySince, lastAttemptAt ?? 0);
    const delay = Math.max(0, base + periodMs - Date.now());
    nextPushAt = Date.now() + delay;
    timer = setTimeout(() => {
      timer = null;
      nextPushAt = null;
      void flushPending();
    }, delay);
    // Lịch sao lưu không giữ tiến trình sống: app Electron vốn đang chạy, còn
    // khi đóng app phần còn chờ đã được `flushPending()` đẩy nốt.
    timer.unref?.();
  }

  /** Mở lại app: dùng refresh token đã lưu để tiếp tục sao lưu tự động mà
   * không cần nhập lại mật khẩu (GV6). idToken được xin ở lần dùng đầu. */
  (function resumeSession() {
    let saved: { refreshToken?: unknown; uid?: unknown } | null = null;
    try { saved = JSON.parse(options.secretStore?.read() || 'null'); } catch { saved = null; }
    const storedCode = meta(LAB_CODE_KEY), stored = storedConfig();
    if (!saved || typeof saved.refreshToken !== 'string' || !saved.refreshToken || !stored || !storedCode) return;
    config = stored; labCode = storedCode;
    session = { idToken: '', refreshToken: saved.refreshToken, uid: String(saved.uid || ''), expiresAt: 0 };
    const revision = meta(REVISION_KEY);
    if (revision) {
      dirtySince = Math.min(Number(revision.split('/')[0]) || Date.now(), Date.now());
      schedule();
    }
  })();

  /** Được gọi tập trung từ writeAudit() sau mỗi thao tác ghi đã hoàn tất:
   * chỉ đánh dấu "có thay đổi" và hẹn lần đẩy sau 15 phút tính từ thay đổi
   * đầu tiên. Không tạo audit mới khi đẩy, tránh vòng lặp audit → sync →
   * audit. Lỗi chỉ cập nhật trạng thái, không làm hỏng thao tác cục bộ vốn đã
   * commit thành công. */
  function onDataChanged(): void {
    if (!session || !config) return;
    if (dirtySince == null) dirtySince = Date.now();
    setMeta(REVISION_KEY, `${dirtySince}/${randomUUID()}`);
    schedule();
  }

  function canAutoPush(): boolean {
    return !syncing && !!session && !!config && !conflictPending();
  }

  /** Chỉ đẩy lúc thoát nếu còn thay đổi và hướng đồng bộ đã được xác định. */
  function hasPendingPush(): boolean {
    return dirtySince != null && canAutoPush();
  }

  /** Đẩy ngay phần thay đổi còn chờ; dùng khi đóng app. Không ném. */
  async function flushPending(): Promise<void> {
    if (!hasPendingPush()) return;
    syncing = true;
    try {
      await pushNow();
    } catch {
      setFailureStatus('Lỗi đồng bộ tự động — dữ liệu vẫn được lưu cục bộ, sẽ thử lại ở chu kỳ sau');
    } finally { syncing = false; schedule(); }
  }

  return { settings, connect, sync, disconnect, onDataChanged, hasPendingPush, flushPending };
}

export type FirebaseHandlers = ReturnType<typeof createFirebaseHandlers>;


