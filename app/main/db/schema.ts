// Schema SQLite cho QC Lab app mới. Xem kế hoạch kiến trúc (Kế hoạch: Viết
// lại QC Lab thành app mới) mục "Schema SQLite" cho lý do tách bảng vs giữ
// cột JSON. Nguyên tắc: tách bảng quan hệ thật khi có truy vấn
// WHERE/JOIN/sort thật cần (đặc biệt `qc_points`); giữ cột *_json khi cấu
// trúc luôn đọc/ghi nguyên khối theo cha, không filter xuyên hàng.
import type { SqliteLike } from './sqlite-like';
import { GLOBAL_RULE_SCOPE, recordRuleConfigChange } from './rule-config-history';
import { NOT_RETROACTIVE_NOTE, RULE_ACTION_LABEL, isRuleAction, parseRuleActions } from '../domain/rule-config';
import { defaultRuleAction } from '../domain/westgard-rules';
import { insertAudit } from './audit-row';
import { withTransaction } from './transaction';
import { cleanId, uid } from '../domain/text-utils';
import { DEFAULT_REAGENT_NAME, prepareReagentRows } from '../domain/reagent-validation';
import { quoteIdent } from './sql-ident';
import { mapLegacyAction, type LegacyActionRow } from '../domain/nce/legacy';
import { eqaRoundNumber } from '../domain/eqa/evaluation';
import { eqaNceSourceKey, type EqaSourceKeyInput } from '../domain/eqa/source-key';

/** Phiên bản schema hiện tại = `version` của bước cuối trong `MIGRATIONS`. */
export const SCHEMA_VERSION = 34;

const LIS_IMPORTS_SQL = `
CREATE TABLE IF NOT EXISTS lis_imports (
  id TEXT PRIMARY KEY,
  gateway_origin TEXT NOT NULL,
  message_id TEXT NOT NULL,
  point_id TEXT NOT NULL REFERENCES qc_points(id) ON DELETE CASCADE,
  record_json TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  imported_by TEXT NOT NULL,
  acknowledged_at TEXT NOT NULL DEFAULT '',
  UNIQUE(gateway_origin, message_id)
);
`;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lab (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT '',
  dept TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  brand_title TEXT NOT NULL DEFAULT 'QC Lab',
  brand_sub TEXT NOT NULL DEFAULT 'Nội kiểm xét nghiệm',
  logo_text TEXT NOT NULL DEFAULT 'QC',
  logo_data TEXT NOT NULL DEFAULT ''
);

-- Chỉ giữ cấu trúc để sao lưu và phục hồi nguyên vẹn hồ sơ từ các phiên bản cũ.
CREATE TABLE IF NOT EXISTS method_studies (
  id TEXT PRIMARY KEY,
  study_code TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  previous_id TEXT NOT NULL DEFAULT '',
  test_id TEXT NOT NULL,
  test_name TEXT NOT NULL,
  instrument_id TEXT NOT NULL,
  instrument_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  principle TEXT NOT NULL,
  reagent TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','collecting','review','signed','cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  valid_runs INTEGER NOT NULL DEFAULT 0,
  row_version INTEGER NOT NULL DEFAULT 1,
  plan_json TEXT NOT NULL,
  runs_json TEXT NOT NULL,
  review_calc_json TEXT,
  signed_json TEXT,
  release_json TEXT,
  UNIQUE (study_code, revision)
);

CREATE TABLE IF NOT EXISTS method_study_events (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL REFERENCES method_studies(id),
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  actor_id TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  note TEXT NOT NULL,
  previous_runs_json TEXT,
  source_name TEXT,
  source_hash TEXT,
  source_content TEXT,
  UNIQUE (study_id, seq)
);

CREATE TABLE IF NOT EXISTS instruments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  manufacturer TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  serial TEXT NOT NULL DEFAULT '',
  section TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS assay_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS assay_group_tests (
  group_id TEXT NOT NULL REFERENCES assay_groups(id) ON DELETE CASCADE,
  test_id TEXT NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, test_id)
);

CREATE TABLE IF NOT EXISTS qc_panels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  note TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS qc_panel_tests (
  panel_id TEXT NOT NULL REFERENCES qc_panels(id) ON DELETE CASCADE,
  test_id TEXT NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  -- Thứ tự xét nghiệm TRONG panel là dữ liệu nghiệp vụ, không phải chi tiết
  -- trình bày: người dùng tick Na/K/Cl đúng thứ tự trả kết quả của bảng điện
  -- giải. Trước 2026-09-13 không có cột này, và câu đọc không ORDER BY nên
  -- SQLite trả theo index khoá chính, tức SẮP THEO test_id — một chuỗi
  -- ngẫu nhiên 7 ký tự. Hai panel cùng 3 xét nghiệm hiện ra hai thứ tự khác
  -- nhau, không thứ tự nào là của người dùng.
  -- Để NULL được (không NOT NULL) là có chủ đích: restoreAllTables() bind
  -- null cho field vắng mặt, nên backup xuất TRƯỚC khi có cột này vẫn phục
  -- hồi được; mọi câu đọc tie-break bằng rowid cho đúng các dòng đó.
  position INTEGER,
  PRIMARY KEY (panel_id, test_id)
);

CREATE TABLE IF NOT EXISTS lot_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  manufacturer TEXT NOT NULL DEFAULT '',
  material TEXT NOT NULL DEFAULT '',
  catalog TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  -- '' = KHÔNG có trạng thái tự đặt (mặc định) — "Đang hoạt động"/"Chưa
  -- dùng" được SUY từ việc lô của nhóm có đang gán vào xét nghiệm nào không
  -- (inUse, tính ở listLotGroups()), không phải giá trị lưu cứng. '' nghĩa
  -- là "hoạt động bình thường"; không có literal 'active' nào được lưu.
  status TEXT NOT NULL DEFAULT '',
  stopped_at TEXT NOT NULL DEFAULT '',
  -- Ảnh chụp thành viên NGUYÊN VẸN tại thời điểm lưu trữ (JSON mảng id lô,
  -- '' = không có ảnh chụp — mọi nhóm ĐANG hoạt động dùng giá trị này,
  -- listLotGroups() suy lotIds SỐNG từ qc_lots.group_id như bình thường).
  -- Chỉ nhóm "Đã lưu trữ" (do CHẤP NHẬN chuyển tiếp lô tạo ra) mới có giá
  -- trữ giữ NGUYÊN mọi lô cũ (kể cả lô KHÔNG chuyển tiếp, vd lô B khi A→C)
  -- làm thành viên, dù lô đó (B) đã thật sự chuyển sang thuộc nhóm ĐANG
  -- hoạt động qua group_id (1 lô chỉ có 1 group_id tại 1 thời điểm nên
  -- không thể thuộc CẢ HAI nhóm cùng lúc). Không có cột này thì card "Đã
  -- lưu trữ" chỉ hiện đúng lô đã chuyển tiếp, thiếu hẳn lô B dù tên nhóm
  -- "A/B" vẫn ngụ ý đủ 2.
  archived_lot_ids_json TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS qc_lots (
  id TEXT PRIMARY KEY,
  group_id TEXT REFERENCES lot_groups(id),
  lot_no TEXT NOT NULL,
  level INTEGER NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  supplier TEXT NOT NULL DEFAULT '',
  program TEXT NOT NULL DEFAULT '',
  exp TEXT NOT NULL DEFAULT '',
  opened TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  depleted INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_qc_lots_group_level ON qc_lots(group_id, level);

CREATE TABLE IF NOT EXISTS lot_transitions (
  id TEXT PRIMARY KEY,
  panel_id TEXT NOT NULL REFERENCES qc_panels(id),
  from_lot_id TEXT NOT NULL REFERENCES qc_lots(id),
  to_lot_id TEXT NOT NULL REFERENCES qc_lots(id),
  start_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned',
  criteria_json TEXT NOT NULL DEFAULT '{}',
  conclusion TEXT NOT NULL DEFAULT '',
  approved_at TEXT NOT NULL DEFAULT '',
  approved_by TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS tests (
  id TEXT PRIMARY KEY,
  analyte_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  standard_name TEXT NOT NULL DEFAULT '',
  abbreviation TEXT NOT NULL DEFAULT '',
  aliases_json TEXT NOT NULL DEFAULT '[]',
  matrix TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '',
  decimal_places INTEGER NOT NULL DEFAULT 2,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  section TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL DEFAULT '',
  reagent TEXT NOT NULL DEFAULT '',
  tea REAL NOT NULL DEFAULT 0,
  tea_source TEXT NOT NULL DEFAULT '',
  operational_tea_source TEXT NOT NULL DEFAULT '',
  tea_ref_key TEXT NOT NULL DEFAULT '',
  eflm_analyte TEXT NOT NULL DEFAULT '',
  eflm_aps TEXT NOT NULL DEFAULT 'desirable',
  eflm_lookup_date TEXT NOT NULL DEFAULT '',
  eflm_ref TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  rule_actions_json TEXT NOT NULL DEFAULT '{}',
  rule_scopes_json TEXT NOT NULL DEFAULT '{}',
  cusum_on INTEGER NOT NULL DEFAULT 0,
  cusum_k REAL NOT NULL DEFAULT 0.5,
  cusum_h REAL NOT NULL DEFAULT 4
);

CREATE TABLE IF NOT EXISTS test_levels (
  id TEXT PRIMARY KEY, -- '<testId>:<level>'
  test_id TEXT NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  level INTEGER NOT NULL,
  qc_lot_id TEXT REFERENCES qc_lots(id),
  mean REAL, sd REAL, low REAL, high REAL, range_k REAL NOT NULL DEFAULT 2,
  mfg_mean REAL, mfg_sd REAL,
  applied TEXT NOT NULL DEFAULT 'mfg',
  mean_sd_history_json TEXT NOT NULL DEFAULT '[]',
  -- Ngày cấu hình Mean/SD ĐANG HOẠT ĐỘNG bắt đầu có hiệu lực (ghi khi lưu
  -- Bảng Mean/SD và ở applyLotGroupActivation()): mọi lần lưu qua Bảng
  -- Mean/SD đều đóng dấu NGÀY LƯU, không chỉ khi giá trị đổi. '' = chưa
  -- từng lưu qua các luồng này (vd Mức 1 tự tạo lúc thêm xét nghiệm, chưa
  -- ai gán Mean/SD).
  mean_sd_effective_from TEXT NOT NULL DEFAULT '',
  UNIQUE (test_id, level)
);

-- Mean/SD "Dự kiến": số đã nhập sẵn cho lô của một nhóm lô CHƯA dùng đến,
-- chờ tới khi bấm "Kích hoạt nhóm lô" mới áp vào test_levels. Bảng RIÊNG,
-- KHÔNG nhét cờ planned vào mean_sd_history_json: lịch sử là
-- những giai đoạn ĐÃ có hiệu lực (trang Lịch sử dữ liệu, cảnh báo điểm QC và
-- lotTargetSnapshot() đều đọc nó), trộn số chưa từng áp vào đó là mời gọi
-- đúng lớp lỗi "áp nhầm số chưa duyệt". Xoá lô/xét nghiệm thì hàng dự kiến
-- theo nó biến mất luôn (ON DELETE CASCADE) — số dự kiến cho một lô không
-- còn tồn tại thì vô nghĩa.
CREATE TABLE IF NOT EXISTS planned_targets (
  id TEXT PRIMARY KEY, -- '<testId>:<level>:<lotId>'
  test_id TEXT NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  level INTEGER NOT NULL,
  qc_lot_id TEXT NOT NULL REFERENCES qc_lots(id) ON DELETE CASCADE,
  mean REAL, sd REAL, low REAL, high REAL,
  saved_at TEXT NOT NULL DEFAULT '',
  saved_by TEXT NOT NULL DEFAULT '',
  UNIQUE (test_id, level, qc_lot_id)
);

-- Bảng nóng nhất của toàn hệ thống: mọi Levey-Jennings/Westgard/Sigma/CUSUM
-- đều truy vấn theo (test_id, level, date). KHÔNG có "xoá thật" — chỉ có
-- voided (soft-delete), khớp chính sách sản phẩm "không xoá dữ liệu QC".
CREATE TABLE IF NOT EXISTS qc_points (
  id TEXT PRIMARY KEY,
  test_id TEXT NOT NULL REFERENCES tests(id),
  level INTEGER NOT NULL,
  date TEXT NOT NULL, -- YYYY-MM-DD
  run_id TEXT NOT NULL DEFAULT '',
  lot TEXT NOT NULL DEFAULT '',
  val REAL NOT NULL,
  value_decimals INTEGER NOT NULL DEFAULT 2,
  qc_mean REAL, qc_sd REAL,
  tea_snapshot_json TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  operator_id TEXT NOT NULL DEFAULT '',
  operator_username TEXT NOT NULL DEFAULT '',
  operator_name TEXT NOT NULL DEFAULT '',
  operator_code TEXT NOT NULL DEFAULT '',
  voided INTEGER NOT NULL DEFAULT 0,
  void_reason TEXT NOT NULL DEFAULT '',
  void_kind TEXT NOT NULL DEFAULT '',
  void_requires_rerun INTEGER NOT NULL DEFAULT 0,
  voided_at TEXT NOT NULL DEFAULT '',
  voided_by TEXT NOT NULL DEFAULT '',
  entry_seq INTEGER NOT NULL DEFAULT 0, -- thứ tự nhập, xem POST_MIGRATION_SQL
  run_context TEXT NOT NULL DEFAULT '',
  run_level_count INTEGER NOT NULL DEFAULT 0,
  -- Lần chạy của điểm bị loại lúc huỷ: JSON {rules, rejectedLevels}; rỗng nếu
  -- không. Giữ bằng chứng run bị loại sau khi huỷ/nhập lại (N4, migration 9).
  void_rejection_json TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_qc_points_test_level_date ON qc_points(test_id, level, date);
CREATE INDEX IF NOT EXISTS idx_qc_points_test_run ON qc_points(test_id, run_id);
CREATE INDEX IF NOT EXISTS idx_qc_points_active ON qc_points(test_id, level, date) WHERE voided = 0;
-- Chuỗi điểm của MỘT lô (lô đang vận hành, lô cũ, lô song song) lọc theo
-- (test_id, level, lot). Thiếu cột lot, SQLite phải đọc mọi điểm của mức qua
-- nhiều năm rồi mới lọc: bài đo 60 xét nghiệm × 5 năm (2026-09-26) mở Tổng
-- quan mất 3,2 s, có chỉ mục này còn 0,6 s.
CREATE INDEX IF NOT EXISTS idx_qc_points_lot_active ON qc_points(test_id, level, lot, date) WHERE voided = 0;
-- Danh sách điểm đã huỷ của một xét nghiệm (Nhập QC nạp lại sau mỗi lần ghi):
-- thiếu chỉ mục này phải đọc mọi điểm của xét nghiệm rồi sắp lại, ~20 ms trên
-- bộ 5 năm (2026-11-03).
CREATE INDEX IF NOT EXISTS idx_qc_points_voided ON qc_points(test_id, date, run_id) WHERE voided = 1;

${LIS_IMPORTS_SQL}

CREATE TABLE IF NOT EXISTS sigma_data (
  id TEXT PRIMARY KEY,
  test_id TEXT NOT NULL REFERENCES tests(id),
  period TEXT NOT NULL, -- YYYY-MM
  tea REAL, tea_source TEXT NOT NULL DEFAULT '', tea_label TEXT NOT NULL DEFAULT '',
  tea_reference TEXT NOT NULL DEFAULT '', tea_captured_at TEXT NOT NULL DEFAULT '',
  lv_json TEXT NOT NULL DEFAULT '{}',
  UNIQUE (test_id, period)
);

-- NCE / hành động khắc phục — cột thật cho các trường được lọc/hiển thị ở
-- Dashboard/Report/danh sách NCE; detail_json gom phần văn bản tự do + FMEA
-- chi tiết (không có truy vấn WHERE nào chạy trên các trường đó).
CREATE TABLE IF NOT EXISTS actions (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL DEFAULT '',
  created_by_username TEXT NOT NULL DEFAULT '',
  -- CỐ Ý KHÔNG khoá ngoại tới tests(id) — cùng nguyên tắc activity.user_id/
  -- username (chuỗi phẳng, không FK tới users): xoá xét nghiệm ở
  -- config-handlers.ts's removeTest() là xoá THẬT (không soft-delete),
  -- không đụng state.actions). Có FK ở đây sẽ khiến DELETE FROM tests
  -- ném lỗi FOREIGN KEY constraint (schema bật PRAGMA foreign_keys=ON)
  -- ngay khi xét nghiệm đó còn hồ sơ NCE — đúng trường hợp cần giữ lại,
  -- không phải trường hợp cần chặn.
  test_id TEXT,
  level INTEGER,
  lot TEXT NOT NULL DEFAULT '',
  -- CỐ Ý KHÔNG khoá ngoại tới qc_points(id) — cùng lý do như test_id ở trên:
  -- xoá xét nghiệm cũng xoá THẬT mọi qc_points của nó, nhưng hồ sơ NCE vẫn
  -- phải giữ nguyên point_id (dangling) làm bằng chứng lịch sử.
  point_id TEXT,
  rule TEXT NOT NULL DEFAULT '',
  error_type TEXT NOT NULL DEFAULT '',
  qc_verdict TEXT NOT NULL DEFAULT '',
  nce_id TEXT NOT NULL DEFAULT '',
  parent_nce_id TEXT NOT NULL DEFAULT '',
  follow_up_nce_id TEXT NOT NULL DEFAULT '',
  protocol_version INTEGER NOT NULL DEFAULT 3,
  approval_status TEXT NOT NULL DEFAULT 'pending',
  effectiveness_status TEXT NOT NULL DEFAULT 'pending',
  record_status TEXT NOT NULL DEFAULT 'active',
  risk_level TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  action_completed_date TEXT NOT NULL DEFAULT '',
  detail_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_actions_test ON actions(test_id);
CREATE INDEX IF NOT EXISTS idx_actions_approval ON actions(approval_status);
CREATE INDEX IF NOT EXISTS idx_actions_due ON actions(due_date);

-- Hồ sơ NCE protocol 4 (docs/Nghiệp vụ/NCE-REDESIGN-2026-10-12.md mục 6). Bảng
-- actions ở trên giữ nguyên để migration đọc và để phục hồi được backup cũ;
-- mã nghiệp vụ không đọc/ghi nó nữa. test_id cố ý không khoá ngoại, cùng lý
-- do với actions.test_id: xoá xét nghiệm không được xoá hồ sơ NCE.
CREATE TABLE IF NOT EXISTS nce_records (
  eqa_result_id TEXT REFERENCES eqa_results(id),
  eqa_source_key TEXT NOT NULL DEFAULT '',
  eqa_snapshot_json TEXT NOT NULL DEFAULT '',
  instrument_scope_json TEXT NOT NULL DEFAULT '',
  id TEXT PRIMARY KEY,
  nce_id TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'other',
  phase TEXT NOT NULL DEFAULT 'exam',
  test_id TEXT,
  detected_at TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  correction TEXT NOT NULL DEFAULT '',
  -- NULL = chưa xác định (hồ sơ tự mở khi hủy điểm).
  hold_results INTEGER,
  containment_note TEXT NOT NULL DEFAULT '',
  occurred_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  tier TEXT NOT NULL DEFAULT '',
  tier_reason TEXT NOT NULL DEFAULT '',
  risk_severity INTEGER NOT NULL DEFAULT 0,
  risk_probability INTEGER NOT NULL DEFAULT 0,
  risk_level TEXT NOT NULL DEFAULT '',
  risk_basis TEXT NOT NULL DEFAULT '',
  checklist_json TEXT NOT NULL DEFAULT '{}',
  cause_status TEXT NOT NULL DEFAULT '',
  cause_category TEXT NOT NULL DEFAULT '',
  cause_text TEXT NOT NULL DEFAULT '',
  cause_check_plan TEXT NOT NULL DEFAULT '',
  effectiveness_criteria TEXT NOT NULL DEFAULT '',
  effectiveness_review_due TEXT NOT NULL DEFAULT '',
  owner_user_id TEXT NOT NULL DEFAULT '',
  owner_name_snapshot TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  reported_by_user_id TEXT NOT NULL DEFAULT '',
  reported_by_name TEXT NOT NULL DEFAULT '',
  -- SE/RE của lần chạy khởi đầu: dùng cho phát hiện tái diễn và cổng đổi dải.
  error_class TEXT NOT NULL DEFAULT '',
  -- 1 = điểm bị loại của hồ sơ đã được xử lý trọn vẹn (Sigma, D-11). Hồ sơ mới
  -- đặt khi duyệt đóng; hồ sơ cũ chỉ khi đã duyệt VÀ hiệu quả, giữ đúng cách
  -- tính trước khi đổi.
  qc_resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  -- Khoá lạc quan: mọi lệnh sửa gửi kèm phiên bản đang xem.
  row_version INTEGER NOT NULL DEFAULT 1,
  protocol_version INTEGER NOT NULL DEFAULT 4,
  legacy_action_id TEXT,
  legacy_json TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_nce_records_test ON nce_records(test_id);
CREATE INDEX IF NOT EXISTS idx_nce_records_status ON nce_records(status);
CREATE INDEX IF NOT EXISTS idx_nce_records_nce_id ON nce_records(nce_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_nce_records_legacy ON nce_records(legacy_action_id) WHERE legacy_action_id IS NOT NULL;

-- Lần chạy gắn với hồ sơ: khởi đầu, bị loại thêm, rerun. Snapshot chụp giá
-- trị, Mean/SD, z, luật và kết luận của mọi mức tại lúc gắn.
CREATE TABLE IF NOT EXISTS nce_runs (
  id TEXT PRIMARY KEY,
  nce_record_id TEXT NOT NULL REFERENCES nce_records(id),
  test_id TEXT NOT NULL,
  date TEXT NOT NULL,
  run_id TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,
  snapshot_json TEXT NOT NULL DEFAULT '{}',
  attached_at TEXT NOT NULL DEFAULT '',
  attached_by_user_id TEXT NOT NULL DEFAULT '',
  attached_by_name TEXT NOT NULL DEFAULT '',
  UNIQUE (nce_record_id, test_id, date, run_id)
);
CREATE INDEX IF NOT EXISTS idx_nce_runs_run ON nce_runs(test_id, date, run_id);

CREATE TABLE IF NOT EXISTS nce_actions (
  id TEXT PRIMARY KEY,
  nce_record_id TEXT NOT NULL REFERENCES nce_records(id),
  kind TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_user_id TEXT NOT NULL DEFAULT '',
  owner_name_snapshot TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  done_at TEXT NOT NULL DEFAULT '',
  done_by_user_id TEXT NOT NULL DEFAULT '',
  done_by_name TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '',
  cancel_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_nce_actions_record ON nce_actions(nce_record_id);

-- Quyết định append-only: cho chạy lại, ảnh hưởng bệnh nhân, hiệu lực, nộp,
-- duyệt, trả lại, hủy. Không sửa, không xoá.
CREATE TABLE IF NOT EXISTS nce_decisions (
  id TEXT PRIMARY KEY,
  nce_record_id TEXT NOT NULL REFERENCES nce_records(id),
  type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  actor_user_id TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  decided_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_nce_decisions_record ON nce_decisions(nce_record_id);

-- Lịch sử sửa nội dung, append-only: changes_json = { trường: [trước, sau] }.
CREATE TABLE IF NOT EXISTS nce_revisions (
  id TEXT PRIMARY KEY,
  nce_record_id TEXT NOT NULL REFERENCES nce_records(id),
  actor_user_id TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT '',
  changes_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_nce_revisions_record ON nce_revisions(nce_record_id);

-- Mốc bắt đầu lại chuỗi Westgard/CUSUM (domain/qc-cuts.ts). run_id NULL là
-- mốc theo ngày của hồ sơ cũ (giai đoạn mới từ ngày sau date).
CREATE TABLE IF NOT EXISTS nce_cuts (
  id TEXT PRIMARY KEY,
  nce_record_id TEXT NOT NULL REFERENCES nce_records(id),
  test_id TEXT NOT NULL,
  date TEXT NOT NULL,
  run_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_nce_cuts_test ON nce_cuts(test_id);

-- Ngoại kiểm (docs/Nghiệp vụ/EQA-PLAN-2026-10-28.md). Chương trình của một đơn vị tổ chức;
-- ánh xạ mã thông số × tên máy của chương trình sang xét nghiệm trong danh
-- mục, dùng lại cho các kỳ sau.
CREATE TABLE IF NOT EXISTS eqa_programs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT '',
  program_code TEXT NOT NULL DEFAULT '',
  unit_code TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT '',
  sample_type TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS eqa_test_map (
  id TEXT PRIMARY KEY,
  program_id TEXT NOT NULL REFERENCES eqa_programs(id),
  pair_key TEXT NOT NULL,
  code TEXT NOT NULL,
  instrument_label TEXT NOT NULL,
  test_id TEXT NOT NULL REFERENCES tests(id),
  UNIQUE(program_id, pair_key)
);
-- Một kỳ (đợt) của chương trình. Nhập lại tăng version; kết quả các phiên
-- bản cũ vẫn giữ trong eqa_results. Không xoá cứng: huỷ có lý do.
CREATE TABLE IF NOT EXISTS eqa_rounds (
  id TEXT PRIMARY KEY,
  program_id TEXT NOT NULL REFERENCES eqa_programs(id),
  year INTEGER NOT NULL,
  round TEXT NOT NULL,
  round_no INTEGER NOT NULL DEFAULT 0,
  report_code TEXT NOT NULL DEFAULT '',
  -- received_date, entered_by: cột của luồng nhập Excel đã bỏ; báo cáo PDF
  -- không ghi nên bản ghi mới để trống, app không đọc.
  received_date TEXT NOT NULL DEFAULT '',
  report_date TEXT NOT NULL DEFAULT '',
  assigned_level TEXT NOT NULL DEFAULT '',
  entered_by TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'pdf',
  source_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  version INTEGER NOT NULL DEFAULT 1,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  UNIQUE(program_id, year, round)
);
CREATE TABLE IF NOT EXISTS eqa_results (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL REFERENCES eqa_rounds(id),
  version INTEGER NOT NULL,
  test_id TEXT NOT NULL REFERENCES tests(id),
  code TEXT NOT NULL,
  instrument_label TEXT NOT NULL,
  level_label TEXT NOT NULL DEFAULT '',
  sample TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '',
  result REAL NOT NULL,
  assigned REAL NOT NULL,
  sigma_p REAL NOT NULL,
  z REAL NOT NULL,
  z_provider REAL,
  z_official REAL NOT NULL,
  pct REAL,
  class TEXT NOT NULL,
  provider_check TEXT NOT NULL DEFAULT 'none',
  -- swapped, tolerance_pct, within_tolerance, run_date, reagent_lot, operator,
  -- iqc_note, level_label: cột của luồng nhập Excel đã bỏ; báo cáo PDF không
  -- có các thông tin này nên bản ghi mới để mặc định, app không đọc.
  swapped INTEGER NOT NULL DEFAULT 0,
  tolerance_pct REAL,
  within_tolerance INTEGER,
  run_date TEXT NOT NULL DEFAULT '',
  reagent_lot TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL DEFAULT '',
  operator TEXT NOT NULL DEFAULT '',
  iqc_note TEXT NOT NULL DEFAULT '',
  peer_group TEXT NOT NULL DEFAULT '',
  peer_json TEXT NOT NULL DEFAULT '{}',
  warnings_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_eqa_results_round ON eqa_results(round_id, version);
CREATE INDEX IF NOT EXISTS idx_eqa_results_test ON eqa_results(test_id);
-- Lịch đợt ngoại kiểm: ngày nhận mẫu, ngày chạy, hạn nộp kết quả cho trung tâm.
-- Gắn với đợt có báo cáo (eqa_rounds) theo chương trình + năm + số đợt. Nộp trễ
-- hạn thì đợt bị tính không đạt, nên app nhắc trước hạn.
CREATE TABLE IF NOT EXISTS eqa_schedule (
  id TEXT PRIMARY KEY,
  program_id TEXT NOT NULL REFERENCES eqa_programs(id),
  year INTEGER NOT NULL,
  round TEXT NOT NULL,
  round_no INTEGER NOT NULL,
  sample_type TEXT NOT NULL DEFAULT '',
  receive_date TEXT NOT NULL DEFAULT '',
  run_date TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL,
  assignee TEXT NOT NULL DEFAULT '',
  assignee_id TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL DEFAULT '',
  submitted_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_eqa_schedule_due ON eqa_schedule(due_date);
CREATE INDEX IF NOT EXISTS idx_eqa_schedule_scope ON eqa_schedule(program_id, year, round_no);
-- Máy chạy mẫu của một đợt trong lịch. Mỗi máy nộp phiếu kết quả riêng (mã đơn
-- vị riêng), nên "đã nộp" ghi theo từng máy; đợt chỉ tính đã nộp khi đủ máy.
CREATE TABLE IF NOT EXISTS eqa_schedule_instruments (
  schedule_id TEXT NOT NULL REFERENCES eqa_schedule(id),
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  submitted_at TEXT NOT NULL DEFAULT '',
  submitted_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(schedule_id, instrument_id)
);
-- Quyết định append-only của kỳ: nhập, bổ sung máy, nhập lại, huỷ.
CREATE TABLE IF NOT EXISTS eqa_decisions (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL REFERENCES eqa_rounds(id),
  type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  actor_user_id TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  decided_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_eqa_decisions_round ON eqa_decisions(round_id);

-- Nhật ký audit — append-only, chuỗi hash tamper-evident. Xem
-- app/main/domain/audit-chain.ts cho thuật toán hash.
CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  ts TEXT NOT NULL,
  user TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '',
  client_id TEXT NOT NULL DEFAULT '',
  prev_hash TEXT NOT NULL DEFAULT '',
  hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_activity_seq ON activity(seq);
CREATE INDEX IF NOT EXISTS idx_activity_ts ON activity(ts);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  initials TEXT NOT NULL DEFAULT '',
  external_code TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'technician',
  page_perms_json TEXT,
  pass_hash TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  avatar TEXT NOT NULL DEFAULT '',
  -- Quyền nghiệp vụ NCE cấp riêng cho KTV (nce.release, nce.approve); quản
  -- trị viên mặc nhiên có cả hai (domain/nce/permissions.ts).
  capabilities_json TEXT NOT NULL DEFAULT '[]'
);

-- Kho chung. Số lượng tính bằng một phần nghìn đơn vị cơ sở.
CREATE TABLE IF NOT EXISTS inventory_items (
  id TEXT PRIMARY KEY, code TEXT NOT NULL COLLATE NOCASE UNIQUE, name TEXT NOT NULL UNIQUE,
  source_code TEXT NOT NULL, category TEXT NOT NULL, unit TEXT NOT NULL, supplier TEXT NOT NULL DEFAULT '',
  track_lot INTEGER NOT NULL,
  track_expiry INTEGER NOT NULL, decimals INTEGER NOT NULL, active INTEGER NOT NULL, row_version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS inventory_aliases (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES inventory_items(id), name TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS inventory_lots (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES inventory_items(id), lot TEXT NOT NULL, expiry TEXT NOT NULL,
  comparison_not_required INTEGER NOT NULL DEFAULT 0 CHECK(comparison_not_required IN (0,1)),
  legacy_issue INTEGER NOT NULL DEFAULT 0 CHECK(legacy_issue IN (0,1)),
  UNIQUE(item_id, lot)
);
CREATE TABLE IF NOT EXISTS inventory_vouchers (
  id TEXT PRIMARY KEY, seq INTEGER NOT NULL UNIQUE, number TEXT NOT NULL COLLATE NOCASE UNIQUE,
  day TEXT NOT NULL, kind TEXT NOT NULL, recipient TEXT NOT NULL, note TEXT NOT NULL, actor TEXT NOT NULL,
  created_at TEXT NOT NULL, reverse_of TEXT UNIQUE REFERENCES inventory_vouchers(id), correction TEXT NOT NULL DEFAULT '',
  correction_result TEXT NOT NULL DEFAULT '',
  replaces_id TEXT REFERENCES inventory_vouchers(id),
  row_version INTEGER NOT NULL DEFAULT 1, source_id TEXT UNIQUE, source_row INTEGER NOT NULL DEFAULT 0,
  batch_id TEXT NOT NULL DEFAULT '', source_name TEXT NOT NULL DEFAULT '', source_json TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS inventory_lines (
  id TEXT PRIMARY KEY, voucher_id TEXT NOT NULL REFERENCES inventory_vouchers(id), position INTEGER NOT NULL,
  lot_id TEXT NOT NULL REFERENCES inventory_lots(id), item_name TEXT NOT NULL, delta INTEGER NOT NULL,
  expiry_snapshot TEXT,
  UNIQUE(voucher_id,position)
);
CREATE INDEX IF NOT EXISTS inventory_line_lot ON inventory_lines(lot_id);
CREATE INDEX IF NOT EXISTS inventory_day_seq ON inventory_vouchers(day DESC,seq DESC);
CREATE TABLE IF NOT EXISTS inventory_usages (
  id TEXT PRIMARY KEY, line_id TEXT NOT NULL REFERENCES inventory_lines(id), amount INTEGER NOT NULL CHECK(amount>0),
  opened TEXT NOT NULL, ended TEXT NOT NULL, operator TEXT NOT NULL, result TEXT NOT NULL,
  evidence TEXT NOT NULL, note TEXT NOT NULL, row_version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS inventory_commands (
  id TEXT PRIMARY KEY, seq INTEGER NOT NULL UNIQUE, actor_id TEXT NOT NULL, content TEXT NOT NULL, result TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS inventory_batches (
  id TEXT PRIMARY KEY, actor TEXT NOT NULL, created_at TEXT NOT NULL, decisions TEXT NOT NULL, summary TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS inventory_counts (
  id TEXT PRIMARY KEY, day TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  updated_by TEXT NOT NULL, updated_at TEXT NOT NULL, lines_json TEXT NOT NULL,
  cancelled_by TEXT NOT NULL DEFAULT '', cancelled_at TEXT NOT NULL DEFAULT '', cancel_reason TEXT NOT NULL DEFAULT '',
  voucher_id TEXT UNIQUE REFERENCES inventory_vouchers(id), row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS reagent_tests (
  id TEXT PRIMARY KEY,
  reagent TEXT NOT NULL DEFAULT '',
  lot_old TEXT NOT NULL DEFAULT '',
  lot_new TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL DEFAULT '',
  operator TEXT NOT NULL DEFAULT '',
  sample_type TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '',
  bias_target REAL,
  alpha REAL,
  coverage_confirmed INTEGER NOT NULL DEFAULT 0,
  extra_json TEXT NOT NULL DEFAULT '{}',
  rows_json TEXT NOT NULL DEFAULT '[]',
  inventory_lot_id TEXT NOT NULL DEFAULT ''
);

-- Biên bản xem xét dữ liệu QC theo tháng (GV4 mục 2, ISO 15189:2022 7.3.7.2).
-- Mỗi lần ký một dòng; dòng mới nhất của tháng là kết luận hiện hành. summary_json
-- là ảnh chụp số liệu lúc ký, vì dữ liệu tháng còn đổi được khi kỳ chưa khoá.
CREATE TABLE IF NOT EXISTS qc_month_reviews (
  id TEXT PRIMARY KEY,
  ym TEXT NOT NULL,
  conclusion TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  reviewer_user_id TEXT NOT NULL DEFAULT '',
  reviewer_username TEXT NOT NULL DEFAULT '',
  reviewer_name TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT NOT NULL DEFAULT '',
  summary_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_qc_month_reviews_ym ON qc_month_reviews(ym);

-- Sổ sự kiện máy. tests_json là [{id,name}] tại lúc ghi, rỗng nghĩa là toàn
-- máy. after_run: 0 là trước lần chạy QC đầu tiên trong ngày, n là sau lần thứ
-- n (điểm QC không lưu giờ đo). Sự kiện ghi nhầm được huỷ, không xoá.
CREATE TABLE IF NOT EXISTS instrument_events (
  id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  kind TEXT NOT NULL CHECK(kind IN ('calibration','reagent_lot','maintenance','repair')),
  event_date TEXT NOT NULL,
  after_run INTEGER NOT NULL DEFAULT 0,
  tests_json TEXT NOT NULL DEFAULT '[]',
  lot_old TEXT NOT NULL DEFAULT '',
  lot_new TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  performed_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL DEFAULT '',
  created_by_name TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  row_version INTEGER NOT NULL DEFAULT 1,
  voided INTEGER NOT NULL DEFAULT 0,
  void_reason TEXT NOT NULL DEFAULT '',
  voided_at TEXT NOT NULL DEFAULT '',
  voided_by_name TEXT NOT NULL DEFAULT '',
  inventory_lot_id TEXT NOT NULL DEFAULT '',
  comparison_id TEXT NOT NULL DEFAULT '',
  exemption_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_instrument_events_machine ON instrument_events(instrument_id, event_date);

CREATE TABLE IF NOT EXISTS period_locks (
  id TEXT PRIMARY KEY,
  ym TEXT NOT NULL UNIQUE,
  locked_at TEXT NOT NULL DEFAULT '',
  locked_by TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS tea_refs (
  id TEXT PRIMARY KEY,
  analyte_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  standard_name TEXT NOT NULL DEFAULT '',
  abbreviation TEXT NOT NULL DEFAULT '',
  aliases_json TEXT NOT NULL DEFAULT '[]',
  matrix TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '',
  section TEXT NOT NULL DEFAULT '',
  clia REAL, ricos REAL, lab REAL,
  lab_source TEXT NOT NULL DEFAULT '',
  lab_prepared_by TEXT NOT NULL DEFAULT '',
  lab_next_review_date TEXT NOT NULL DEFAULT '',
  clia_rule TEXT NOT NULL DEFAULT '',
  clia_absolute REAL,
  clia_absolute_unit TEXT NOT NULL DEFAULT '',
  sources_json TEXT NOT NULL DEFAULT '{}'
);

-- TEa theo SỐ MỨC QC của analyte, không phụ thuộc xét nghiệm đã được gán
-- máy hay chưa. Đây là cấu hình người dùng quản lý trực tiếp trong hồ sơ TEa.
CREATE TABLE IF NOT EXISTS tea_ref_level_defaults (
  tea_ref_id TEXT NOT NULL REFERENCES tea_refs(id) ON DELETE CASCADE,
  level INTEGER NOT NULL CHECK (level > 0),
  tea REAL NOT NULL CHECK (tea > 0),
  PRIMARY KEY (tea_ref_id, level)
);

-- Phiên bản hồ sơ TEa của PXN (N8, ISO 15189:2022 8.3): mỗi lần lưu hoặc xoá
-- giữ nguyên ảnh chụp, vì TEa PXN là căn cứ của cổng lập dải và ngoại kiểm.
-- action: 'baseline' (hồ sơ có từ trước khi lưu phiên bản), 'save', 'remove'.
-- Không khoá ngoại tới tea_refs: xoá hồ sơ không được xoá lịch sử của nó;
-- analyte_id/name giữ để nối lại khi hồ sơ được lập lại.
CREATE TABLE IF NOT EXISTS tea_ref_versions (
  id TEXT PRIMARY KEY,
  tea_ref_id TEXT NOT NULL,
  analyte_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL DEFAULT 'save',
  saved_at TEXT NOT NULL DEFAULT '',
  saved_by TEXT NOT NULL DEFAULT '',
  lab REAL,
  levels_json TEXT NOT NULL DEFAULT '[]',
  lab_source TEXT NOT NULL DEFAULT '',
  lab_prepared_by TEXT NOT NULL DEFAULT '',
  lab_next_review_date TEXT NOT NULL DEFAULT '',
  sources_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_tea_ref_versions_ref ON tea_ref_versions(tea_ref_id);

-- Lịch sử cấu hình luật Westgard (GV2): mỗi lần đổi ghi một phiên bản, để
-- kết luận của các lần chạy đã có không đổi theo cấu hình mới. scope =
-- 'global' (cấu hình chung) hoặc id xét nghiệm. boundary_entry_seq: số thứ tự
-- nhập lớn nhất của qc_points lúc đổi; NULL là dòng gốc (cấu hình trước lần
-- đổi đầu tiên, áp từ đầu). Xem db/rule-config-history.ts.
CREATE TABLE IF NOT EXISTS rule_config_history (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  scope TEXT NOT NULL,
  rules_json TEXT NOT NULL DEFAULT '{}',
  scopes_json TEXT NOT NULL DEFAULT '{}',
  boundary_entry_seq INTEGER,
  changed_at TEXT NOT NULL DEFAULT '',
  changed_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_rule_config_history_scope ON rule_config_history(scope, seq);

-- Lịch sử ngưỡng k, h của CUSUM theo xét nghiệm. boundary_entry_seq có cùng
-- nghĩa với rule_config_history. Xem db/cusum-config-history.ts.
CREATE TABLE IF NOT EXISTS cusum_config_history (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  test_id TEXT NOT NULL,
  cusum_k REAL NOT NULL,
  cusum_h REAL NOT NULL,
  boundary_entry_seq INTEGER,
  changed_at TEXT NOT NULL DEFAULT '',
  changed_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_cusum_config_history_test ON cusum_config_history(test_id, seq);
`;

/** Chạy SAU mọi bước migration (cột `qc_points.entry_seq` có từ bước 8), mỗi
 * lần mở và sau mỗi lần phục hồi. `entry_seq` là thứ tự nhập điểm QC trong
 * toàn CSDL — DB không có giờ nhập, mà ngày của điểm có thể là ngày lùi.
 * Trigger tự đánh số cho mọi đường chèn (nhập QC, LIS, phục hồi backup cũ
 * thiếu cột này); dòng chèn kèm sẵn số (phục hồi backup mới) giữ nguyên. */
const POST_MIGRATION_SQL = `
CREATE INDEX IF NOT EXISTS idx_qc_points_entry_seq ON qc_points(entry_seq);
-- Kiểm tra điểm của cùng luồng nằm ngoài các mức hiển thị.
CREATE INDEX IF NOT EXISTS idx_qc_points_context ON qc_points(test_id, run_context, date) WHERE voided=0;
-- Thứ tự nhập theo lần chạy (\`runEntrySnapshots\`). Cố ý để
-- entry_seq đứng trước date: chỉ mục bắt đầu bằng (test_id, date) làm SQLite
-- bỏ \`idx_qc_points_lot_active\` cho câu đọc theo lô có ORDER BY date
-- (test \`qc-points-index\`).
CREATE INDEX IF NOT EXISTS idx_qc_points_test_run_seq ON qc_points(test_id, entry_seq, date, run_id);
CREATE TRIGGER IF NOT EXISTS qc_points_entry_seq AFTER INSERT ON qc_points WHEN NEW.entry_seq = 0
BEGIN
  UPDATE qc_points SET entry_seq = (SELECT COALESCE(MAX(entry_seq), 0) FROM qc_points) + 1 WHERE rowid = NEW.rowid;
END;
`;

function hasColumn(db: SqliteLike, table: string, column: string): boolean {
  return (db.prepare(`PRAGMA table_info(${quoteIdent(table)})`).all() as { name: string }[]).some((c) => c.name === column);
}
function addColumnIfMissing(db: SqliteLike, table: string, column: string, definition: string): void {
  if (!hasColumn(db, table, column)) db.exec(`ALTER TABLE ${quoteIdent(table)} ADD COLUMN ${quoteIdent(column)} ${definition};`);
}

interface Migration { version: number; name: string; up(db: SqliteLike): void }

/** Các bước nâng schema, theo thứ tự. Mỗi bước chạy trong một transaction và
 * ghi số phiên bản ngay trong transaction đó, nên hoặc xong trọn bước, hoặc
 * chưa hề chạy. `CREATE TABLE IF NOT EXISTS` KHÔNG tự thêm cột vào bảng đã có
 * trên đĩa, nên mọi cột thêm sau phải có một bước ở đây.
 *
 * Mỗi bước phải chạy lại được (kiểm tra trước khi ALTER): CSDL tạo trước
 * 2026-09-25 đều ghi `schemaVersion = 1` dù đã chạy một phần các lệnh ALTER
 * của bước 2 — hồi đó chúng chạy ở mỗi lần mở mà không tăng số phiên bản.
 *
 * Thêm thay đổi schema mới: thêm một bước với `version` kế tiếp và tăng
 * `SCHEMA_VERSION`. Không sửa bước đã phát hành. */
const MIGRATIONS: Migration[] = [
  { version: 1, name: 'Schema gốc', up: () => { /* các bảng tạo bởi SCHEMA_SQL */ } },
  {
    version: 2,
    name: 'Cột bổ sung tháng 9/2026 và chuẩn hoá mã loại sai số',
    up(db) {
      addColumnIfMissing(db, 'tests', 'active', 'INTEGER NOT NULL DEFAULT 1');
      addColumnIfMissing(db, 'tests', 'analyte_id', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'tests', 'eflm_analyte', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'tests', 'eflm_aps', "TEXT NOT NULL DEFAULT 'desirable'");
      addColumnIfMissing(db, 'tests', 'eflm_lookup_date', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'tests', 'eflm_ref', "TEXT NOT NULL DEFAULT ''");
      // Không đoán EFLM từ `tea`: cột cũ có thể đã bị nguồn CLIA/Ricos ghi đè.
      // Giữ nguyên giá trị cũ để truy xuất; yêu cầu xác nhận lại EFLM một lần.
      addColumnIfMissing(db, 'tests', 'eflm_tea', 'REAL');
      addColumnIfMissing(db, 'lot_groups', 'archived_lot_ids_json', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'users', 'avatar', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'test_levels', 'mean_sd_effective_from', "TEXT NOT NULL DEFAULT ''");
      if (!hasColumn(db, 'qc_panel_tests', 'position')) {
        db.exec('ALTER TABLE qc_panel_tests ADD COLUMN position INTEGER;');
        // Lấp lại từ `rowid`: handler LUÔN chèn theo đúng thứ tự người dùng
        // tick (`for (const testId of validTestIds)`), nên thứ tự đó vẫn nằm
        // nguyên trong DB — chỉ là chưa ai đọc theo nó. Nhờ vậy panel đã tạo
        // trước bản này lấy lại đúng thứ tự cũ, người dùng không phải tick lại.
        db.exec(`UPDATE qc_panel_tests SET position = (
          SELECT COUNT(*) FROM qc_panel_tests older
          WHERE older.panel_id = qc_panel_tests.panel_id AND older.rowid < qc_panel_tests.rowid
        );`);
      }
      normalizeErrorTypes(db);
    },
  },
  {
    version: 3,
    name: 'Hồ sơ NCE protocol 4: bảng nce_*, quyền NCE, chuyển hồ sơ cũ',
    up(db) {
      addColumnIfMissing(db, 'users', 'capabilities_json', "TEXT NOT NULL DEFAULT '[]'");
      migrateLegacyNce(db);
    },
  },
  {
    version: 4,
    name: 'NCE: phạm vi kiểm soát, thông báo và diễn biến thời gian',
    up(db) {
      addColumnIfMissing(db, 'nce_records', 'containment_note', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'nce_records', 'occurred_note', "TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    version: 5,
    // Các bảng eqa_* do SCHEMA_SQL tạo (CREATE TABLE IF NOT EXISTS); bước này
    // chỉ đánh dấu phiên bản để bản cũ hơn từ chối mở CSDL có dữ liệu ngoại kiểm.
    name: 'Ngoại kiểm: bảng eqa_*',
    up() { /* bảng đã tạo trong SCHEMA_SQL */ },
  },
  {
    version: 6,
    // `tea_ref_level_defaults` do SCHEMA_SQL tạo; bước này đánh dấu phiên bản
    // để bản cũ hơn từ chối mở CSDL đã có TEa theo mức QC.
    name: 'TEa chuẩn hóa theo số mức QC của analyte',
    up() { /* bảng đã tạo trong SCHEMA_SQL */ },
  },
  {
    version: 7,
    // Bản phát triển từng có bảng `tea_ref_levels` (TEa theo cặp xét
    // nghiệm–máy) nhưng chưa phát hành. Bỏ hẳn để chỉ còn một mô hình; CSDL
    // xem trước đã lên số 7 vẫn mở được vì không hạ số phiên bản.
    name: 'Bỏ bảng TEa theo xét nghiệm–máy của bản phát triển',
    up(db) { db.exec('DROP TABLE IF EXISTS tea_ref_levels;'); },
  },
  {
    version: 8,
    // `rule_config_history` do SCHEMA_SQL tạo. Không nạp sẵn dòng gốc: lần
    // đổi luật đầu tiên tự ghi cấu hình trước đó làm dòng gốc
    // (`recordRuleConfigChange`). Điểm đã có lấy thứ tự theo rowid — thứ tự
    // đúng giữa chúng không quan trọng vì mọi điểm này có trước mọi lần đổi.
    // Bản cũ hơn — vốn tính lại mọi kết luận theo cấu hình hiện hành — từ chối
    // mở CSDL từ bước này.
    name: 'Lịch sử cấu hình luật Westgard (không hồi tố)',
    up(db) {
      addColumnIfMissing(db, 'qc_points', 'entry_seq', 'INTEGER NOT NULL DEFAULT 0');
      db.exec('UPDATE qc_points SET entry_seq = rowid WHERE entry_seq = 0;');
    },
  },
  {
    version: 9,
    // Điểm huỷ trước bước này để rỗng: không tính lại kết luận lúc huỷ được,
    // vì điểm đã ra khỏi chuỗi đánh giá.
    name: 'Điểm huỷ giữ bằng chứng lần chạy bị loại',
    up(db) { addColumnIfMissing(db, 'qc_points', 'void_rejection_json', "TEXT NOT NULL DEFAULT ''"); },
  },
  {
    version: 10,
    name: 'Loại mẫu của chương trình ngoại kiểm',
    up(db) { addColumnIfMissing(db, 'eqa_programs', 'sample_type', "TEXT NOT NULL DEFAULT ''"); },
  },
  {
    version: 11,
    // Bản trước lấy "CYCLE 23" làm kỳ của RIQAS, nên sample sau ghi đè sample
    // trước của cùng máy. Từ bước này mỗi sample là một đợt (N-16). Kỳ cũ chỉ
    // từng có MỘT sample (mọi phiên bản) thì đổi tên đúng như bộ đọc mới đặt;
    // kỳ đã lẫn nhiều sample giữ nguyên để không đoán lại lịch sử phiên bản.
    name: 'Ngoại kiểm RIQAS: mỗi sample là một đợt',
    up(db) { splitRiqasCycleRounds(db); },
  },
  {
    version: 12,
    name: 'Nguồn TEa vận hành được chọn riêng cho xét nghiệm',
    up(db) { addColumnIfMissing(db, 'tests', 'operational_tea_source', "TEXT NOT NULL DEFAULT ''"); },
  },
  {
    version: 13,
    name: 'Dấu vết nhận bản tin LIS và trạng thái xác nhận Gateway',
    up(db) { db.exec(LIS_IMPORTS_SQL); },
  },
  {
    version: 14,
    name: 'Lịch ngoại kiểm riêng theo nhóm máy và loại mẫu',
    up(db) {
      if (hasColumn(db, 'eqa_schedule', 'sample_type')) {
        // Phục hồi backup cũ vào bảng mới: cột chưa có trong backup nhận mặc
        // định rỗng; chụp lại loại mẫu chương trình của chính bản sao lưu.
        db.exec(`UPDATE eqa_schedule SET sample_type=COALESCE((SELECT p.sample_type FROM eqa_programs p WHERE p.id=eqa_schedule.program_id),'') WHERE sample_type=''`);
        return;
      }
      // Dựng lại cả bảng cha và bảng con trong cùng transaction, giữ khoá
      // ngoại bật và toàn bộ mã lịch, dấu nộp, ngày giờ, người thực hiện.
      db.exec(`
        CREATE TABLE eqa_schedule_v14 (
          id TEXT PRIMARY KEY, program_id TEXT NOT NULL REFERENCES eqa_programs(id),
          year INTEGER NOT NULL, round TEXT NOT NULL, round_no INTEGER NOT NULL,
          sample_type TEXT NOT NULL DEFAULT '', receive_date TEXT NOT NULL DEFAULT '',
          run_date TEXT NOT NULL DEFAULT '', due_date TEXT NOT NULL,
          assignee TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
          submitted_at TEXT NOT NULL DEFAULT '', submitted_by TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
        );
        INSERT INTO eqa_schedule_v14
          (id,program_id,year,round,round_no,sample_type,receive_date,run_date,due_date,assignee,note,submitted_at,submitted_by,created_at,updated_at)
          SELECT s.id,s.program_id,s.year,s.round,s.round_no,COALESCE(p.sample_type,''),s.receive_date,s.run_date,s.due_date,s.assignee,s.note,s.submitted_at,s.submitted_by,s.created_at,s.updated_at
          FROM eqa_schedule s LEFT JOIN eqa_programs p ON p.id=s.program_id;
        CREATE TABLE eqa_schedule_instruments_v14 (
          schedule_id TEXT NOT NULL REFERENCES eqa_schedule_v14(id),
          instrument_id TEXT NOT NULL REFERENCES instruments(id),
          submitted_at TEXT NOT NULL DEFAULT '', submitted_by TEXT NOT NULL DEFAULT '',
          PRIMARY KEY(schedule_id,instrument_id)
        );
        INSERT INTO eqa_schedule_instruments_v14 SELECT schedule_id,instrument_id,submitted_at,submitted_by FROM eqa_schedule_instruments;
        DROP TABLE eqa_schedule_instruments;
        DROP TABLE eqa_schedule;
        ALTER TABLE eqa_schedule_v14 RENAME TO eqa_schedule;
        ALTER TABLE eqa_schedule_instruments_v14 RENAME TO eqa_schedule_instruments;
        CREATE INDEX idx_eqa_schedule_due ON eqa_schedule(due_date);
        CREATE INDEX idx_eqa_schedule_scope ON eqa_schedule(program_id,year,round_no);
      `);
    },
  },
  {
    version: 15,
    name: 'Liên kết hồ sơ khắc phục với kết quả ngoại kiểm và căn cứ đã chụp',
    up(db) {
      addColumnIfMissing(db, 'nce_records', 'eqa_result_id', 'TEXT REFERENCES eqa_results(id)');
      addColumnIfMissing(db, 'nce_records', 'eqa_source_key', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'nce_records', 'eqa_snapshot_json', "TEXT NOT NULL DEFAULT ''");
      db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_nce_eqa_source ON nce_records(eqa_source_key) WHERE eqa_source_key<>'' AND status<>'cancelled'");
    },
  },
  {
    version: 16,
    name: 'Khoá nguồn hồ sơ ngoại kiểm không phụ thuộc tín hiệu chuỗi',
    up(db) { rekeyEqaNceSources(db); },
  },
  {
    version: 17,
    name: 'Luật Westgard bật sẵn theo số mức QC, chốt mặc định cũ cho lần chạy đã có',
    up(db) { freezeLegacyWestgardDefaults(db); },
  },
  {
    version: 18,
    name: 'Hồ sơ xác minh phương pháp và lịch sử EP15',
    up() { /* Các bảng EP15 được tạo trong SCHEMA_SQL. */ },
  },
  {
    version: 19,
    name: 'Định danh người thao tác trong lịch sử EP15',
    up(db) {
      // Bản xem trước schema 18 có thể đã lưu lịch sử khi bảng chỉ chứa tên.
      addColumnIfMissing(db, 'method_study_events', 'actor_id', "TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    version: 20,
    name: 'Kho vật tư và hoá chất dùng chung',
    up(db) {
      // Giữ phạm vi cũ của tài khoản ngoài quản trị đang dùng quyền mặc định.
      const viewer = ['dash','entry','westgard','sigma','reagent','eqa','report'];
      const grant = db.prepare("UPDATE users SET page_perms_json=? WHERE role=? AND (page_perms_json IS NULL OR page_perms_json='')");
      grant.run(JSON.stringify(viewer), 'viewer');
      grant.run(JSON.stringify([...viewer, 'actions']), 'technician');
    },
  },
  {
    version: 21,
    name: 'Đơn vị cung cấp trong danh mục mặt hàng',
    up(db) {
      addColumnIfMissing(db, 'inventory_items', 'supplier', "TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    version: 22,
    name: 'Liên kết phiếu nhập xuất thay thế với phiếu gốc',
    up(db) {
      addColumnIfMissing(db, 'inventory_vouchers', 'replaces_id', 'TEXT REFERENCES inventory_vouchers(id)');
    },
  },
  {
    version: 23,
    name: 'Gắn người phụ trách lịch ngoại kiểm với tài khoản nhận nhắc hạn',
    up(db) {
      addColumnIfMissing(db, 'eqa_schedule', 'assignee_id', "TEXT NOT NULL DEFAULT ''");
      // Không suy đoán khi trùng tên, kể cả với tài khoản đã ngừng hoạt động.
      db.exec(`UPDATE eqa_schedule SET assignee_id=COALESCE((
        SELECT CASE WHEN COUNT(*)=1 AND MAX(active)=1 THEN MAX(id) END FROM users
        WHERE COALESCE(NULLIF(name,''),username)=eqa_schedule.assignee
      ),'') WHERE assignee<>'' AND assignee_id=''`);
    },
  },
  {
    version: 24,
    name: 'Phiếu kiểm kê theo lô và mốc chốt cuối ngày',
    up(db) {
      db.exec("CREATE INDEX IF NOT EXISTS inventory_count_days ON inventory_vouchers(day) WHERE kind='count'");
    },
  },
  {
    version: 25,
    name: 'Giữ nhóm lô và số mức của lần chạy QC',
    up(db) {
      addColumnIfMissing(db, 'qc_points', 'run_context', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'qc_points', 'run_level_count', 'INTEGER NOT NULL DEFAULT 0');
      // Giữ cách đánh giá trước nâng cấp nếu các điểm chỉ thuộc các lô
      // đang gán và luồng song song hiện mở. Không suy đoán các đợt đã kết thúc.
      const tests = db.prepare("SELECT DISTINCT test_id FROM qc_points WHERE run_context=''").all() as { test_id: string }[];
      if (!tests.length) return;
      const levels = db.prepare(`SELECT tl.level, l.id, l.lot_no FROM test_levels tl
        JOIN qc_lots l ON l.id=tl.qc_lot_id JOIN lot_groups lg ON lg.id=l.group_id
        WHERE tl.test_id=? AND lg.active<>0 AND lg.status NOT IN ('stopped','planned') ORDER BY tl.level`);
      const parallel = db.prepare(`SELECT DISTINCT l.id,l.lot_no,l.level FROM lot_transitions tr
        JOIN qc_panel_tests pt ON pt.panel_id=tr.panel_id AND pt.test_id=?
        JOIN test_levels tl ON tl.test_id=pt.test_id AND tl.qc_lot_id=tr.from_lot_id
        JOIN qc_lots l ON l.id=tr.to_lot_id AND l.level=tl.level
        JOIN json_each(CASE WHEN json_valid(tr.criteria_json) THEN tr.criteria_json END) c
        WHERE tr.status='active' AND c.type='object' AND json_extract(c.value,'$.testId')=pt.test_id
          AND json_extract(c.value,'$.level')=tl.level AND json_extract(c.value,'$.sd')>0`);
      const lots = db.prepare(`SELECT p.level, p.lot,
          EXISTS (SELECT 1 FROM lot_transitions tr JOIN qc_lots l ON tr.to_lot_id=l.id
            WHERE l.lot_no=p.lot AND l.level=p.level AND tr.status='accepted') AS transitioned
        FROM (SELECT DISTINCT level,lot FROM qc_points WHERE test_id=?) p`);
      const freeze = db.prepare(`UPDATE qc_points SET run_context=?,run_level_count=? WHERE test_id=? AND level=? AND lot=?
        AND run_context='' AND run_level_count=0`);
      for (const { test_id } of tests) {
        const active = levels.all(test_id) as { level: number; id: string; lot_no: string }[];
        const candidates = parallel.all(test_id) as typeof active;
        if (!active.length || candidates.length !== new Set(candidates.map(l => l.level)).size) continue;
        const all = [...active, ...candidates];
        if (lots.all(test_id).some(p => p.transitioned || all.filter(l => l.level === p.level && l.lot_no === p.lot).length !== 1)) continue;
        const mainKey = JSON.stringify(['main', ...active.map(l => l.id)]);
        const parallelKey = JSON.stringify(['parallel', ...candidates.map(l => l.id).sort()]);
        for (const lot of all) freeze.run(active.includes(lot) ? mainKey : parallelKey, active.length, test_id, lot.level, lot.lot_no);
      }
    },
  },
  {
    version: 26,
    name: 'Giữ tên người nhận hồ sơ và hành động NCE khi bàn giao',
    up(db) {
      // Dữ liệu cũ chỉ có mã tài khoản. Lấy tên còn tra được đúng theo
      // mã đó, tuyệt đối không nối bằng tên đăng nhập có thể đã cấp lại.
      addColumnIfMissing(db, 'nce_records', 'owner_name_snapshot', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'nce_actions', 'owner_name_snapshot', "TEXT NOT NULL DEFAULT ''");
      db.exec(`UPDATE nce_records SET owner_name_snapshot=COALESCE((
        SELECT COALESCE(NULLIF(name,''),username) FROM users WHERE users.id=nce_records.owner_user_id
      ),'') WHERE owner_user_id<>'' AND owner_name_snapshot=''`);
      db.exec(`UPDATE nce_actions SET owner_name_snapshot=COALESCE((
        SELECT COALESCE(NULLIF(name,''),username) FROM users WHERE users.id=nce_actions.owner_user_id
      ),'') WHERE owner_user_id<>'' AND owner_name_snapshot=''`);
    },
  },
  {
    version: 27,
    name: 'Lưu hạn dùng khi sửa lô, huỷ nháp kiểm kê và kết quả xử lý đề nghị sửa phiếu',
    up(db) {
      addColumnIfMissing(db, 'inventory_lines', 'expiry_snapshot', 'TEXT');
      addColumnIfMissing(db, 'inventory_vouchers', 'correction_result', "TEXT NOT NULL DEFAULT ''");
      for (const column of ['cancelled_by', 'cancelled_at', 'cancel_reason']) {
        addColumnIfMissing(db, 'inventory_counts', column, "TEXT NOT NULL DEFAULT ''");
      }
    },
  },
  {
    version: 28,
    name: 'Giữ TEa lúc nhập QC và phạm vi xét nghiệm của sự cố thiết bị',
    up(db) {
      // Không suy ngược tiêu chuẩn hoặc phạm vi đã áp dụng từ danh mục hiện tại.
      addColumnIfMissing(db, 'qc_points', 'tea_snapshot_json', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'nce_records', 'instrument_scope_json', "TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    version: 29,
    name: 'Sổ sự kiện máy',
    up() { /* Bảng instrument_events được tạo trong SCHEMA_SQL. */ },
  },
  {
    version: 30,
    name: 'Liên kết lô kho với hồ sơ so sánh và sự kiện đổi lô',
    up(db) {
      // Số lô có thể trùng giữa nhiều mặt hàng. Không tự ghép các hồ sơ cũ theo tên hay số lô.
      addColumnIfMissing(db, 'reagent_tests', 'inventory_lot_id', "TEXT NOT NULL DEFAULT ''");
      for (const field of ['inventory_lot_id', 'comparison_id', 'exemption_reason']) {
        addColumnIfMissing(db, 'instrument_events', field, "TEXT NOT NULL DEFAULT ''");
      }
    },
  },
  {
    version: 31,
    name: 'Ghi nhận lô không yêu cầu so sánh khi xuất lần đầu',
    up(db) {
      addColumnIfMissing(db, 'inventory_lots', 'comparison_not_required',
        'INTEGER NOT NULL DEFAULT 0 CHECK(comparison_not_required IN (0,1))');
    },
  },
  {
    version: 32,
    name: 'Đánh dấu lô đã xuất trước nâng cấp để quản trị viên rà soát',
    up(db) {
      addColumnIfMissing(db, 'inventory_lots', 'legacy_issue',
        'INTEGER NOT NULL DEFAULT 0 CHECK(legacy_issue IN (0,1))');
      // Chỉ đánh dấu một lần. Phiếu xuất nhập bù sau nâng cấp vẫn theo quy trình mới.
      db.exec(`UPDATE inventory_lots SET legacy_issue=1
        WHERE lot<>'' AND comparison_not_required=0 AND id IN (
          SELECT l.lot_id FROM inventory_lines l JOIN inventory_vouchers v ON v.id=l.voucher_id
          WHERE v.kind='out' AND NOT EXISTS (SELECT 1 FROM inventory_vouchers r WHERE r.reverse_of=v.id)
        )`);
    },
  },
  {
    version: 33,
    name: 'Trở về bộ luật Westgard mặc định theo số mức QC, giữ thiết lập riêng từng xét nghiệm',
    up(db) {
      const row = db.prepare("SELECT value FROM app_meta WHERE key='westgardRules'").get() as { value: string } | undefined;
      if (!row) return;
      // Chốt mốc theo thứ tự nhập để lần chạy cũ vẫn dùng đúng luật tại thời điểm nhập.
      const rules = parseRuleActions(row.value);
      if (Object.keys(rules).length) {
        recordRuleConfigChange(db, GLOBAL_RULE_SCOPE, { rules, scopes: {} }, { rules: {}, scopes: {} }, 'QC Lab · nâng cấp 33');
        const before = Object.entries(rules).map(([id, value]) => `${id} ${RULE_ACTION_LABEL[isRuleAction(value) ? value : defaultRuleAction(id, value)]}`);
        insertAudit(db, { userId: '', username: 'upgrade', name: 'Nâng cấp phần mềm', role: '', clientId: 'app-desktop' }, 'Sửa cấu hình luật Westgard',
          `Bỏ cấu hình luật dùng chung. Trước đó đặt: ${before.join(', ')}. Lần chạy mới dùng luật riêng của xét nghiệm và mặc định theo số mức QC. ${NOT_RETROACTIVE_NOTE}`, 'Westgard');
      }
      db.prepare("DELETE FROM app_meta WHERE key='westgardRules'").run();
    },
  },
  {
    version: 34,
    // `cusum_config_history` do SCHEMA_SQL tạo. Lần đổi ngưỡng đầu tiên tự ghi
    // ngưỡng trước đó làm dòng gốc. Bản cũ hơn, vốn tính lại cả chuỗi theo
    // ngưỡng hiện hành, từ chối mở CSDL từ bước này.
    name: 'Lịch sử ngưỡng CUSUM (không hồi tố)',
    up() { /* bảng đã tạo trong SCHEMA_SQL */ },
  },
];

/** Bộ luật bật sẵn TRƯỚC WG-26, giống nhau ở mọi số mức. Ghi nguyên văn, không
 * dẫn xuất từ registry: bước này phải cho cùng kết quả dù registry đổi tiếp. */
const LEGACY_WG_RULE_IDS = ['1-2s', '1-3s', '2-2s', 'R4s', '3-1s', '4-1s', '6x', '8x', '9x', '10x', '12x', '7T', '2of3-2s'];
const LEGACY_WG_DEFAULT_ON = new Set(['1-2s', '1-3s', '2-2s', 'R4s', '4-1s', '6x', '10x']);

/** Hành động của một luật theo cách phân giải cũ: giá trị đã lưu, hoặc mặc định cũ. */
function legacyWgAction(ruleId: string, value: unknown): string {
  if (value === 'inactive' || value === 'alert' || value === 'reject') return value;
  const on = typeof value === 'boolean' ? value : LEGACY_WG_DEFAULT_ON.has(ruleId);
  return !on ? 'inactive' : ruleId === '1-2s' ? 'alert' : 'reject';
}

function parseWgRuleMap(json: string | null | undefined): Record<string, unknown> {
  try {
    const value = JSON.parse(json || '{}') as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return {}; }
}

/** WG-26: mặc định của luật Westgard đổi theo số mức QC (bỏ 6x). Lần chạy đã
 * nhập giữ kết luận cũ (GV2): mọi phiên bản cấu hình chung đã có được ghi đầy
 * đủ theo mặc định cũ, và thêm một phiên bản mới có hiệu lực cho lần chạy nhập
 * sau thời điểm nâng cấp. Mục cấu hình chung chỉ trùng mặc định cũ (ví dụ sau
 * "Khôi phục") được bỏ, để xét nghiệm dùng mặc định mới theo số mức; mục đã
 * đặt khác mặc định cũ được giữ nguyên. */
function freezeLegacyWestgardDefaults(db: SqliteLike): void {
  const full = (map: Record<string, unknown>) => JSON.stringify(Object.fromEntries(LEGACY_WG_RULE_IDS.map((id) => [id, legacyWgAction(id, map[id])])));
  const history = db.prepare("SELECT id, rules_json FROM rule_config_history WHERE scope='global'").all() as { id: string; rules_json: string }[];
  for (const row of history) db.prepare('UPDATE rule_config_history SET rules_json=? WHERE id=?').run(full(parseWgRuleMap(row.rules_json)), row.id);

  const metaRow = db.prepare("SELECT value FROM app_meta WHERE key='westgardRules'").get() as { value: string } | undefined;
  const current = parseWgRuleMap(metaRow?.value);
  const customized = Object.fromEntries(Object.entries(current)
    .filter(([id, value]) => LEGACY_WG_RULE_IDS.includes(id) && legacyWgAction(id, value) !== legacyWgAction(id, undefined)));

  const boundary = Number((db.prepare('SELECT COALESCE(MAX(entry_seq),0) AS n FROM qc_points').get() as { n: number }).n);
  if (boundary > 0) {
    const nextSeq = () => Number((db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM rule_config_history').get() as { n: number }).n) + 1;
    const insert = db.prepare(`INSERT INTO rule_config_history(id,seq,scope,rules_json,scopes_json,boundary_entry_seq,changed_at,changed_by)
      VALUES (?,?,'global',?,'{}',?,?,?)`);
    // Chưa có lịch sử cấu hình chung: dòng gốc là cấu hình cũ, áp từ đầu.
    if (!history.length) insert.run(uid(), nextSeq(), full(current), null, '', '');
    insert.run(uid(), nextSeq(), JSON.stringify(customized), boundary, new Date().toISOString(), 'Nâng cấp phần mềm (WG-26)');
  }
  if (metaRow || Object.keys(customized).length) {
    db.prepare("INSERT INTO app_meta(key,value) VALUES('westgardRules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(customized));
  }
}

/** Tính lại khoá nguồn từ ảnh chụp đã lưu. Hai hồ sơ trùng khoá mới (đã bị tạo
 * trùng trước khi sửa) thì giữ khoá cũ cho hồ sơ sau, không tự huỷ hồ sơ nào. */
function rekeyEqaNceSources(db: SqliteLike): void {
  const rows = db.prepare("SELECT id, status, eqa_snapshot_json FROM nce_records WHERE eqa_source_key<>'' ORDER BY created_at, id").all() as { id: string; status: string; eqa_snapshot_json: string }[];
  const taken = new Set<string>();
  for (const row of rows) {
    let snapshot: EqaSourceKeyInput;
    try { snapshot = JSON.parse(row.eqa_snapshot_json) as EqaSourceKeyInput; } catch { continue; }
    if (!snapshot?.round?.id || !snapshot.result?.test_id) continue;
    const key = eqaNceSourceKey(snapshot);
    if (row.status !== 'cancelled') { if (taken.has(key)) continue; taken.add(key); }
    db.prepare('UPDATE nce_records SET eqa_source_key=? WHERE id=?').run(key, row.id);
  }
}

function splitRiqasCycleRounds(db: SqliteLike): void {
  const rounds = db.prepare(`SELECT r.id, r.program_id, r.year, r.round FROM eqa_rounds r JOIN eqa_programs p ON p.id=r.program_id
    WHERE p.provider LIKE 'RIQAS%'`).all() as { id: string; program_id: string; year: number; round: string }[];
  for (const round of rounds) {
    const cycle = round.round.trim().match(/^CYCLE\s+(\d+)$/i)?.[1];
    if (!cycle) continue;
    const samples = db.prepare('SELECT DISTINCT sample FROM eqa_results WHERE round_id=?').all(round.id) as { sample: string }[];
    const sample = samples.length === 1 ? samples[0].sample.trim() : '';
    if (!/^\d+$/.test(sample)) continue;
    const name = `CYCLE ${cycle} SAMPLE ${sample}`;
    if (db.prepare('SELECT 1 FROM eqa_rounds WHERE program_id=? AND year=? AND round=?').get(round.program_id, round.year, name)) continue;
    const roundNo = Number(cycle) * 100 + Number(sample);
    db.prepare('UPDATE eqa_rounds SET round=?, round_no=? WHERE id=?').run(name, roundNo, round.id);
    db.prepare("UPDATE eqa_results SET sample='' WHERE round_id=?").run(round.id);
    // Lịch nối với đợt theo (chương trình, năm, số đợt): dòng lịch đang trỏ vào
    // kỳ cũ ("CYCLE 23" → 23) đi theo đợt vừa đổi số. Dòng lịch ghi sẵn
    // "CYCLE x SAMPLE y" thì để vòng dưới tính theo chính tên của nó.
    const schedule = db.prepare('SELECT id, round FROM eqa_schedule WHERE program_id=? AND year=? AND round_no=?')
      .get(round.program_id, round.year, Number(cycle)) as { id: string; round: string } | undefined;
    if (schedule && !RIQAS_SAMPLE_ROUND.test(schedule.round)
      && !db.prepare('SELECT 1 FROM eqa_schedule WHERE program_id=? AND year=? AND round_no=?').get(round.program_id, round.year, roundNo)) {
      db.prepare('UPDATE eqa_schedule SET round=?, round_no=? WHERE id=?').run(name, roundNo, schedule.id);
    }
  }
  // Số đợt của lịch được tính khi lưu bằng `eqaRoundNumber` bản cũ, nên
  // "CYCLE 23 SAMPLE 7" từng thành 23; tính lại theo cách đánh số mới. Trùng
  // với một dòng lịch khác thì giữ nguyên để không vỡ ràng buộc duy nhất.
  const scheduleRows = db.prepare('SELECT id, program_id, year, round, round_no FROM eqa_schedule').all() as
    { id: string; program_id: string; year: number; round: string; round_no: number }[];
  for (const row of scheduleRows) {
    if (!RIQAS_SAMPLE_ROUND.test(row.round)) continue;
    const roundNo = eqaRoundNumber(row.round);
    if (roundNo === row.round_no) continue;
    if (db.prepare('SELECT 1 FROM eqa_schedule WHERE program_id=? AND year=? AND round_no=?').get(row.program_id, row.year, roundNo)) continue;
    db.prepare('UPDATE eqa_schedule SET round_no=? WHERE id=?').run(roundNo, row.id);
  }
}

const RIQAS_SAMPLE_ROUND = /CYCLE\s*\d+\D+?SAMPLE\s*\d+/i;

/** Chuyển các dòng `actions` sang mô hình NCE mới (kế hoạch mục 6.1). Chạy lại
 * được: dòng đã chuyển (theo `legacy_action_id`) bị bỏ qua, và lần chạy/mốc
 * cắt chỉ ghi cho hồ sơ vừa được chèn. Hồ sơ đổi dải QC không chuyển (D-12). */
function migrateLegacyNce(db: SqliteLike): void {
  const users = db.prepare("SELECT id, name FROM users WHERE name<>''").all() as { id: string; name: string }[];
  const counts = new Map<string, number>();
  for (const user of users) counts.set(user.name.trim(), (counts.get(user.name.trim()) ?? 0) + 1);
  // Chỉ nhận tên khớp đúng MỘT tài khoản; trùng tên thì không đoán.
  const ownerIdByName = new Map(users.filter((user) => counts.get(user.name.trim()) === 1).map((user) => [user.name.trim(), user.id]));
  const rows = db.prepare('SELECT * FROM actions ORDER BY created_at, id').all() as unknown as LegacyActionRow[];
  for (const row of rows) {
    const mapped = mapLegacyAction(row, ownerIdByName);
    if (mapped.skip) continue;
    const cols = Object.keys(mapped.record);
    const inserted = db.prepare(`INSERT OR IGNORE INTO nce_records(${cols.map(quoteIdent).join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
      .run(...cols.map((col) => mapped.record[col]));
    if (Number(inserted.changes) !== 1) continue;
    const point = row.point_id
      ? db.prepare('SELECT test_id, date, run_id FROM qc_points WHERE id=?').get(row.point_id) as { test_id: string; date: string; run_id: string } | undefined
      : undefined;
    if (point) {
      const points = db.prepare('SELECT id, level, lot, val, voided, qc_mean, qc_sd FROM qc_points WHERE test_id=? AND date=? AND run_id=? ORDER BY level')
        .all(point.test_id, point.date, point.run_id) as { id: string; level: number; lot: string; val: number; voided: number; qc_mean: number | null; qc_sd: number | null }[];
      // Migration không chạy lại engine: chỉ điểm của hồ sơ mang kết luận đã
      // lưu; các mức khác ghi "chưa đánh giá".
      const verdict = row.qc_verdict === 'rej' || row.qc_verdict === 'warn' ? row.qc_verdict : 'none';
      const snapshot = {
        legacy: true, testId: point.test_id, date: point.date, runId: point.run_id,
        points: points.map((p) => ({
          pointId: p.id, level: p.level, lot: p.lot, voided: !!p.voided, val: p.val, mean: p.qc_mean, sd: p.qc_sd, z: null,
          verdict: p.id === row.point_id ? verdict : 'none',
          rules: p.id === row.point_id && row.rule ? row.rule.split(',').map((r) => r.trim()).filter(Boolean) : [],
        })),
      };
      db.prepare(`INSERT OR IGNORE INTO nce_runs(id,nce_record_id,test_id,date,run_id,role,snapshot_json,attached_at,attached_by_user_id,attached_by_name)
        VALUES (?,?,?,?,?,'trigger',?,?,?,?)`).run(uid(), row.id, point.test_id, point.date, point.run_id, JSON.stringify(snapshot), row.created_at || '', row.created_by_user_id || '', row.created_by_username || '');
    }
    if (mapped.cutDate && row.test_id) {
      db.prepare('INSERT INTO nce_cuts(id,nce_record_id,test_id,date,run_id) VALUES (?,?,?,?,NULL)').run(uid(), row.id, row.test_id, mapped.cutDate);
    }
  }
}

/** `actions.error_type` chỉ được chứa MÃ `SE`/`RE`/`''`. Ba nguồn ghi từng
 * dùng ba bộ từ vựng khác nhau — form NCE ghi `SE`, huỷ điểm ghi
 * "SE — Sai số hệ thống", luồng quản lý dải ghi "Quản lý dải kiểm soát" —
 * nên `ActionsPage` so `=== 'SE'` hiện NGƯỢC thành "Sai số ngẫu nhiên" cho
 * hai nguồn sau. Mọi cổng ghi đã chuyển sang `normalizeErrorClass()`; bước
 * này dọn nốt dữ liệu đã lưu (kể cả dữ liệu vừa phục hồi từ backup cũ).
 * Phép ánh xạ phải khớp `normalizeErrorClass()`.
 * KHÔNG dùng `UPPER()`: nó chỉ gấp chữ ASCII nên "số"/"hệ" giữ nguyên và
 * mẫu so sánh viết hoa sẽ trượt. `LIKE` mặc định của SQLite đã không phân
 * biệt hoa/thường cho phần ASCII, còn ký tự có dấu thì so khớp nguyên văn. */
function normalizeErrorTypes(db: SqliteLike): void {
  db.exec(`UPDATE actions SET error_type = CASE
    WHEN TRIM(error_type) LIKE 'SE %' OR TRIM(error_type) LIKE '%sai số hệ thống%' THEN 'SE'
    WHEN TRIM(error_type) LIKE 'RE %' OR TRIM(error_type) LIKE '%sai số ngẫu nhiên%' THEN 'RE'
    ELSE '' END
    WHERE error_type NOT IN ('SE', 'RE', '');`);
}

/** Phiên bản schema đang ghi trong CSDL; 0 khi CSDL còn rỗng. */
export function readSchemaVersion(db: SqliteLike): number {
  const row = db.prepare("SELECT value FROM app_meta WHERE key='schemaVersion'").get() as { value: string } | undefined;
  const version = Number(row?.value ?? 0);
  return Number.isInteger(version) && version > 0 ? version : 0;
}

/** Tạo bảng còn thiếu rồi chạy các bước migration chưa chạy. Gọi khi mở CSDL
 * và ngay sau khi phục hồi dữ liệu (backup/Firebase) để dữ liệu cũ được nâng
 * cấp mà không phải khởi động lại app. Từ chối CSDL tạo bởi phiên bản mới hơn:
 * chạy tiếp trên schema mà app không hiểu dễ làm hỏng dữ liệu. */
export function applySchema(db: SqliteLike): void {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);
  const current = readSchemaVersion(db);
  if (current > SCHEMA_VERSION) {
    throw new Error(`Dữ liệu được tạo bởi phiên bản QC Lab mới hơn (schema ${current}, bản này hỗ trợ tới ${SCHEMA_VERSION}). Hãy cập nhật QC Lab.`);
  }
  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue;
    withTransaction(db, () => {
      migration.up(db);
      db.prepare("INSERT INTO app_meta(key,value) VALUES('schemaVersion',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .run(String(migration.version));
    });
  }
  db.exec(POST_MIGRATION_SQL);
}

/** Chèn các dòng khởi tạo bắt buộc: dòng `lab` id=1 (hồ sơ phòng xét nghiệm,
 * mọi trang Cài đặt đều đọc/ghi đúng dòng này) và một phép so sánh hoá chất
 * trống (trang So sánh hoá chất luôn giữ ít nhất một phép so sánh, xem
 * `removeComparison()`). Còn số phiên bản schema thì do bước migration trong
 * `applySchema()` ghi. Gọi khi mở CSDL và sau mỗi lần thay toàn bộ dữ liệu
 * (phục hồi, xoá sạch), vì đó là lúc các bảng này có thể trở về rỗng.
 * Trước 2026-09-26 dòng so sánh trống do `listComparisons()` chèn ngay trong
 * một lệnh đọc.
 *
 * Tách ra khỏi `openDatabase()` (2026-09-09) vì bản xem trước qua trình duyệt
 * mở SQLite bằng sql.js/WASM chứ không qua `node:sqlite`, nên không gọi được
 * `openDatabase()` — mà nếu nó tự chèn lại dòng này thì đó lại đúng là kiểu
 * nhân bản logic mà cả đợt này đang đi gỡ. Idempotent.
 */
export function seedInitialRows(db: SqliteLike): void {
  db.prepare('INSERT OR IGNORE INTO lab(id) VALUES (1)').run();
  if (!db.prepare('SELECT 1 FROM reagent_tests LIMIT 1').get()) {
    db.prepare(`INSERT INTO reagent_tests(id,reagent,lot_old,lot_new,date,operator,sample_type,unit,bias_target,alpha,coverage_confirmed,rows_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,0,?)`)
      .run(cleanId(uid()), DEFAULT_REAGENT_NAME, '', '', '', '', 'Mẫu bệnh nhân', '', 6, 0.05, JSON.stringify(prepareReagentRows(null)));
  }
}


