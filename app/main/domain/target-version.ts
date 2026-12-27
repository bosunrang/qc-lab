import { sha256Hex } from './sha256';
import type { PlannedTarget, Test, TestLevel } from '../../shared/qc-api';

/** Một bản vá EFLM phải dựa trên đúng nguồn và thông tin xét nghiệm đã đọc. */
export function teaConfigVersion(t: Test): string {
  return sha256Hex(JSON.stringify([t.id, t.name, t.unit, t.tea_ref_key, t.tea_source, t.operational_tea_source,
    t.tea, t.eflm_tea, t.eflm_analyte, t.eflm_aps, t.eflm_lookup_date, t.eflm_ref]));
}

/** Chỉ lấy các trường lưu trong SQLite. Trạng thái vận hành tính khi đọc
 * không phải là một lần sửa dải. Giá trị null biểu thị dòng chưa tồn tại. */
export function targetVersion(row: TestLevel | PlannedTarget | undefined): string | null {
  if (!row) return null;
  const values = [row.test_id, row.level, row.qc_lot_id, row.mean, row.sd, row.low, row.high];
  return sha256Hex(JSON.stringify('saved_at' in row
    ? [...values, row.saved_at, row.saved_by]
    : [...values, row.range_k, row.applied, row.mfg_mean, row.mfg_sd, row.mean_sd_effective_from, row.mean_sd_history_json]));
}
