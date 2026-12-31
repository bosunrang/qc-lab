import type { Db } from '../db/sqlite-like';
// Hình dạng trang nhật ký lấy từ hợp đồng dùng chung (đã có `total`).
import type { ActivityArchivePreview, ActivityEntry, ActivityPage, ActivityQuery } from '../../shared/qc-api';
import { rowToAuditEntry, setActivityAnchor, type Actor, type IpcResult, requireAdmin } from './shared';
import { writeCommand } from './write-command';
import { activityPageWindow, activitySearchText, type ActivityPageWindow, type ActivitySearchFields } from '../domain/audit-filter';
import { latestRead } from './latest-read';
import { uid, textKey } from '../domain/text-utils';
import { localDayStartIso, validLocalDate } from '../domain/local-date';
import { auditInventoryTarget, auditRoleLabel, formatAuditDateTimeVN, formatAuditDetailVN } from '../domain/audit-format';

type ActivityRow = ActivityEntry;
import { verifyAuditChain, type ChainVerifyResult } from '../domain/audit-chain';
import { auditCheckpointProblem } from '../db/transaction';

type AuditQueryInput = { [K in keyof ActivityQuery]?: unknown };
export interface AuditArchiveInput { data?: { months?: unknown; previewId?: unknown } }
const INVALID_ARCHIVE_MONTHS = 'Chỉ chấp nhận 12, 24 hoặc 36 tháng.';

// Dùng mã tài khoản để giữ đúng người khi đổi tên. Các bản ghi cũ có thể thiếu mã.
const actorKeySql = `CASE WHEN user_id <> '' THEN 'id:' || user_id
  WHEN username <> '' THEN 'login:' || username ELSE 'name:' || user END`;

// Chỉ tra mã theo đúng loại thao tác. Khi huỷ điểm, hai thao tác NCE của
// màn nhập QC đã ghi tên xét nghiệm, kể cả khi tên ấy trùng một mã khác.
// Những dòng chỉ lưu mã dùng tên hiện tại, không ghi đè dữ liệu đã ký.
const targetReferenceSql = `CASE
  WHEN type = 'Tạo hồ sơ NCE' AND detail LIKE '% từ huỷ điểm QC' THEN NULL
  WHEN type = 'Gắn lần chạy vào NCE' AND detail LIKE 'Gắn lần QC %' THEN NULL
  WHEN type GLOB '* NCE' OR type IN (
    'Đính chính lần QC nhập nhầm', 'Gắn xét nghiệm cho ngoại kiểm', 'Gắn xét nghiệm bị ảnh hưởng',
    'Lưu nháp xác minh kỹ thuật IQC', 'Xác minh kỹ thuật IQC', 'Tạm dừng lại sau xác minh kỹ thuật IQC',
    'Xác nhận lại phạm vi QC', 'Thiết lập dải QC mới', 'Hoàn dải QC'
  ) THEN (SELECT name FROM tests WHERE id = activity.target)
  WHEN type IN ('Nhận QC từ LIS','Xác nhận nhận QC với LIS') THEN
    (SELECT t.name FROM qc_points p JOIN tests t ON t.id = p.test_id WHERE p.id = activity.target)
  -- Tên trên dòng phiếu là ảnh chụp lúc ghi, kể cả khi đã đổi tên mặt hàng.
  WHEN type IN ('inventory.in','inventory.out','inventory.dispose','inventory.opening','inventory.count') THEN
    (SELECT group_concat(item_name, ', ') FROM inventory_lines WHERE voucher_id = activity.target)
  WHEN type IN ('inventory.editMovement','inventory.deleteMovement','inventory.request','inventory.resolveRequest','inventory.reverse','inventory.cancelDispose') THEN
    (SELECT number FROM inventory_vouchers WHERE id = activity.target)
  WHEN type = 'inventory.usage' THEN
    (SELECT l.item_name FROM inventory_usages u JOIN inventory_lines l ON l.id = u.line_id WHERE u.id = activity.target)
  END AS target_reference`;

function targetLabel(row: Record<string, unknown>): string {
  const type = String(row.type);
  const reference = String(row.target_reference || '');
  return type.startsWith('inventory.')
    ? auditInventoryTarget(type, String(row.detail || ''), reference)
    : reference;
}

function getAnchor(db: Db): string {
  const row = db.prepare("SELECT value FROM app_meta WHERE key='activityAnchor'").get() as { value: string } | undefined;
  return row ? row.value : '';
}

// Phiên bản 3 thêm đúng một dấu nháy đơn trước ô có nguy cơ được
// diễn giải thành công thức hoặc đã bắt đầu bằng nháy đơn. Nhờ vậy
// khi đối chiếu có thể bỏ đúng một dấu và phục hồi văn bản gốc.
const spreadsheetPrefix = /^[\s\p{Cf}]*[=+@\-＝＋－＠'\t\r\n]/u;
function toCsvValue(value: unknown): string {
  const raw = String(value ?? '');
  const s = spreadsheetPrefix.test(raw) ? "'" + raw : raw;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Bản 2 giữ thứ tự các cột cũ và bổ sung mọi trường gốc chưa có hoặc đã
 * được chuyển thành nhãn. CSV toàn bộ và đoạn lưu trữ dùng chung định dạng. */
function toCsv(rows: ActivityRow[]): string {
  const header = ['Seq', 'Thời gian', 'Người dùng', 'Tên đăng nhập', 'Vai trò', 'Hành động', 'Đối tượng', 'Chi tiết', 'PrevHash', 'Hash',
    'format_version', 'id', 'ts', 'user_id', 'client_id', 'role', 'detail'];
  const lines = [header.join(',')];
  for (const r of rows) {
    const values = [r.seq, formatAuditDateTimeVN(r.ts), r.user, r.username, auditRoleLabel(r), r.type, r.target,
      formatAuditDetailVN(r.detail, r.type), r.prevHash, r.hash, 2, r.id, r.ts, r.userId, r.clientId, r.role, r.detail];
    if (values.some(value => spreadsheetPrefix.test(String(value ?? '')))) values[10] = 3;
    lines.push(values.map(toCsvValue).join(','));
  }
  return lines.join('\n');
}

function archiveWindow(rawMonths: unknown): { months: 12 | 24 | 36; cutoffIso: string } | null {
  const months = rawMonths;
  if (months !== 12 && months !== 24 && months !== 36) return null;
  const cutoff = new Date();
  const day = cutoff.getDate();
  cutoff.setDate(1);
  cutoff.setMonth(cutoff.getMonth() - months);
  cutoff.setDate(Math.min(day, new Date(cutoff.getFullYear(), cutoff.getMonth() + 1, 0).getDate()));
  return { months, cutoffIso: cutoff.toISOString() };
}

export function createAuditHandlers(db: Db) {
  // Chỉ giữ khoá tìm kiếm đã chuẩn hoá của bộ lọc gần nhất, không giữ các
  // bản ghi gốc. Giới hạn cả số dòng lẫn dung lượng khi có chi tiết dài.
  const searchRead = latestRead<{ id: string; label: string; text: string }[]>(db);
  function allChronological(): ActivityRow[] {
    const rows = db.prepare('SELECT * FROM activity ORDER BY seq ASC').all() as Record<string, unknown>[];
    return rows.map(rowToAuditEntry) as ActivityRow[];
  }

  function archiveSegment(all: ActivityRow[], cutoffIso: string): ActivityRow[] {
    // Chỉ cắt đoạn đầu liên tục theo thứ tự ghi, kể cả khi đồng hồ bị chỉnh lùi.
    const end = all.findIndex(activity => activity.ts >= cutoffIso);
    return end < 0 ? all : all.slice(0, end);
  }


  /** Lọc và phân trang bằng SQL, chỉ nạp đủ cột cho các dòng của trang đang
   * xem — trước đây mỗi lần lật trang nạp cả bảng (tới 50.000 dòng) rồi lọc
   * bằng JS. Kết quả phải trùng `filterActivity` + `paginateActivity` (test
   * đối chiếu):
   * - Lọc ngày theo ngày GIỜ ĐỊA PHƯƠNG, đúng ngày bảng hiển thị: ngày chọn
   *   đổi thành mốc 00:00 địa phương viết dạng ISO UTC rồi so thẳng với `ts`
   *   (dùng được chỉ mục `idx_activity_ts`). `ts` luôn là ISO UTC do `nowIso()`
   *   ghi trong `insertAudit` (nơi duy nhất ghi bảng này; phục hồi chỉ chép lại
   *   dòng của chính app, và `ts` nằm trong chuỗi hash), nên so chuỗi là so
   *   thời điểm.
   * - Tìm chữ bỏ dấu và khớp cả giờ hiển thị, SQL không làm được: đọc các cột
   *   cần so khớp của những dòng đã lọc ngày, so bằng `activitySearchText`,
   *   rồi mới nạp đủ cột cho đúng các dòng thuộc trang. */
  function query(input: AuditQueryInput, actor: Actor): IpcResult<ActivityPage> {
    const denied = requireAdmin(actor); if (denied) return denied;
    const text = textKey(String(input.query || ''));
    const from = validLocalDate(input.from), to = validLocalDate(input.to);
    const conditions: string[] = [];
    const params: string[] = [];
    if (from) { conditions.push('ts >= ?'); params.push(localDayStartIso(from)); }
    if (to) { conditions.push('ts < ?'); params.push(localDayStartIso(to, 1)); }
    if (typeof input.actorKey === 'string' && input.actorKey) {
      conditions.push(`(${actorKeySql}) = ?`);
      params.push(input.actorKey);
    }
    if (typeof input.type === 'string' && input.type) { conditions.push('type = ?'); params.push(input.type); }
    const bySeq = /^#\d+$/.test(text);
    const byLogin = text.startsWith('@') && text.length > 1;
    if (bySeq) {
      conditions.push('seq = ? AND CAST(seq AS TEXT) = ?');
      params.push(text.slice(1), text.slice(1));
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = Number(input.page) || 1, pageSize = Number(input.pageSize) || 25;

    let pageWindow: ActivityPageWindow;
    let rows: Record<string, unknown>[];
    let labels: string[][];
    if (!text || bySeq) {
      const count = Number((db.prepare(`SELECT COUNT(*) AS n FROM activity ${where}`).get(...params) as { n: number }).n);
      pageWindow = activityPageWindow(count, page, pageSize);
      rows = db.prepare(`SELECT *, ${targetReferenceSql} FROM activity ${where} ORDER BY seq DESC LIMIT ? OFFSET ?`).all(...params, pageWindow.size, pageWindow.offset) as Record<string, unknown>[];
      labels = rows.map(row => [String(row.id), targetLabel(row)]);
    } else {
      const candidates = searchRead(JSON.stringify([where, params, byLogin]), () => {
        const rows = db.prepare(`SELECT id, seq, ts, user, username, user_id AS userId, client_id AS clientId, role, type, target, detail, ${targetReferenceSql} FROM activity ${where} ORDER BY seq DESC`).all(...params) as (ActivitySearchFields & { id: string; target_reference: string | null })[];
        return rows.map(row => {
          const label = targetLabel(row);
          return { id: row.id, label, text: byLogin ? textKey(row.username) : activitySearchText(row, label) };
        });
      }, items => items.length <= 50_000 && items.reduce((n, item) => n + item.text.length + item.label.length, 0) <= 12_000_000);
      const needle = byLogin ? text.slice(1) : text;
      const matched = candidates.filter(item => byLogin ? item.text === needle : item.text.includes(needle));
      pageWindow = activityPageWindow(matched.length, page, pageSize);
      labels = matched.slice(pageWindow.offset, pageWindow.offset + pageWindow.size).map(item => [item.id, item.label]);
      const pageIds = labels.map(([id]) => id);
      rows = [];
      // Theo lô 500 id vì SQLite giới hạn số tham số của một câu lệnh.
      for (let start = 0; start < pageIds.length; start += 500) {
        const chunk = pageIds.slice(start, start + 500);
        rows.push(...db.prepare(`SELECT * FROM activity WHERE id IN (${chunk.map(() => '?').join(',')})`).all(...chunk) as Record<string, unknown>[]);
      }
      rows.sort((a, b) => Number(b.seq) - Number(a.seq));
    }
    // Ngưỡng kiểm tra chuỗi hash và lưu trữ luôn tính trên toàn bộ nhật ký.
    const total = Number((db.prepare('SELECT COUNT(*) AS n FROM activity').get() as { n: number }).n);
    const { page: shownPage, pageCount, offset, resultFrom, resultTo, filteredCount } = pageWindow;
    const data: ActivityPage = { page: shownPage, pageCount, offset, resultFrom, resultTo, filteredCount, rows: rows.map(rowToAuditEntry), total };
    labels = labels.filter(([, label]) => label);
    if (labels.length) data.targetLabels = Object.fromEntries(labels);
    if (input.includeOptions === true) {
      // SQLite lấy tên cùng dòng với MAX(seq), kể cả khi tài khoản đã ngừng hoạt động.
      data.actors = db.prepare(`SELECT actor_key, user, username FROM (
        SELECT ${actorKeySql} AS actor_key, user, username, MAX(seq) FROM activity GROUP BY actor_key
      ) ORDER BY user, username`).all() as ActivityPage['actors'];
      data.types = (db.prepare('SELECT DISTINCT type FROM activity ORDER BY type').all() as { type: string }[]).map(row => row.type);
    }
    return { ok: true, data };
  }

  /** Luôn xuất TOÀN BỘ nhật ký theo thứ tự ghi (cũ đến mới), không
   * phụ thuộc bộ lọc đang xem. Đây là bản lưu vết để đối chiếu, không phải
   * chức năng xuất kết quả tìm kiếm. Giữ `input` để không phá tương thích IPC
   * với preview/bản đã cài; cố ý không dùng các giá trị trong đó. */
  function exportCsv(_input: AuditQueryInput, actor: Actor): IpcResult<string> {
    const denied = requireAdmin(actor); if (denied) return denied;
    return { ok: true, data: toCsv(allChronological()) };
  }

  // Chỉ giữ một lần xem trước. Đổi tài khoản hoặc mở lần mới sẽ vô hiệu xác nhận cũ.
  let pending: { id: string; owner: string; months: number; cutoffIso: string; snapshot: string } | undefined;

  function previewArchive(input: AuditArchiveInput, actor: Actor): IpcResult<ActivityArchivePreview> {
    const denied = requireAdmin(actor); if (denied) return denied;
    const window = archiveWindow(input.data?.months);
    if (!window) return { ok: false, error: { code: 'invalid-months', message: INVALID_ARCHIVE_MONTHS } };
    const all = allChronological();
    const segment = archiveSegment(all, window.cutoffIso);
    const previewId = uid();
    pending = { ...window, id: previewId, owner: actor.userId, snapshot: JSON.stringify(segment) };
    return { ok: true, data: {
      ...window, previewId,
      removedCount: segment.length,
      retainedCount: all.length - segment.length,
      csv: toCsv(segment),
    } };
  }

  /** Đọc lại đúng anchor đã lưu (`app_meta.activityAnchor`, rỗng nếu log
   * chưa từng bị cắt) — không xác minh từ đầu chuỗi (seq=1) như thể log
   * chưa từng lưu trữ, sẽ báo sai "chuỗi bị phá" ngay sau khi lưu trữ hợp lệ. */
  /** Lưu ý hai tầng `ok`: `result.ok` là CỔNG QUYỀN (false = không phải
   * admin), `result.data.ok` mới là kết luận chuỗi hash còn nguyên vẹn hay
   * không. Đọc nhầm tầng sẽ báo "audit bị sửa" cho một lỗi phân quyền. */
  function verifyChainNow(actor: Actor): IpcResult<ChainVerifyResult> {
    const denied = requireAdmin(actor); if (denied) return denied;
    const data = verifyAuditChain(allChronological(), getAnchor(db));
    const reason = auditCheckpointProblem(db);
    return { ok: true, data: data.ok && reason ? { ...data, ok: false, reason } : data };
  }

  /** Lưu trữ nhật ký cũ hơn `months` tháng: xoá khỏi bảng sống, cập nhật
   * anchor bằng hash CUỐI CÙNG của phần bị cắt để chuỗi vẫn xác minh được
   * từ điểm cắt trở đi. CSV của chính đoạn cần gỡ được tạo ở `previewArchive`
   * trước bước xác nhận cuối; hàm này chỉ làm thay đổi dữ liệu. */
  const archive = writeCommand(db, 'archive', 'admin', (w, input: AuditArchiveInput): IpcResult<{ removedCount: number; retainedCount: number; cutoffIso: string }> => {
    if (!archiveWindow(input.data?.months)) return { ok: false, error: { code: 'invalid-months', message: INVALID_ARCHIVE_MONTHS } };
    const preview = pending;
    const stale = { ok: false as const, error: { code: 'stale', message: 'Bản xem trước đã thay đổi hoặc hết hiệu lực. Hãy xuất lại CSV và kiểm tra trước khi gỡ.' } };
    if (!preview || preview.id !== input.data?.previewId || preview.owner !== w.actor.userId || preview.months !== input.data.months) return stale;
    pending = undefined;
    const { cutoffIso, months } = preview;
    const unsafe = { ok: false as const, error: {
      code: 'audit-integrity', message: 'Không thể gỡ nhật ký khi chưa xác nhận được tính toàn vẹn.',
    } };
    if (auditCheckpointProblem(db)) return unsafe;
    if (preview.snapshot === '[]') return w.noChange({ removedCount: 0, retainedCount: allChronological().length, cutoffIso });
    const changed = new Error(stale.error.message);
    const broken = new Error(unsafe.error.message);
    try {
      const data = w.commit(tx => {
        const all = allChronological();
        const segment = archiveSegment(all, cutoffIso);
        if (JSON.stringify(segment) !== preview.snapshot) throw changed;
        if (auditCheckpointProblem(db) || !verifyAuditChain(all, getAnchor(db)).ok) throw broken;
        const retainedCount = all.length - segment.length;
        const lastRemovedHash = [...segment].reverse().find(a => a.hash)?.hash || getAnchor(db);
        const ids = segment.map(a => a.id);
        for (let start = 0; start < ids.length; start += 500) {
          const chunk = ids.slice(start, start + 500);
          db.prepare(`DELETE FROM activity WHERE id IN (${chunk.map(() => '?').join(',')})`).run(...chunk);
        }
        // Khi không còn dòng nào, nhật ký mới bắt đầu từ đầu chuỗi.
        setActivityAnchor(db, retainedCount ? lastRemovedHash : '');
        tx.audit('Lưu trữ nhật ký hoạt động',
          `Đã xuất CSV và gỡ ${ids.length} dòng cũ hơn ${months} tháng (mốc ${formatAuditDateTimeVN(cutoffIso)}), còn lại ${retainedCount} dòng. Hash đỉnh phần lưu trữ: ${lastRemovedHash || '—'}.`, 'Nhật ký');
        tx.changed(['activity']);
        return { removedCount: ids.length, retainedCount, cutoffIso };
      });
      return { ok: true, data };
    } catch (error) {
      if (error === changed) return stale;
      if (error === broken) return unsafe;
      throw error;
    }
  });

  return { query, exportCsv, previewArchive, verifyChainNow, archive };
}

export type AuditHandlers = ReturnType<typeof createAuditHandlers>;

