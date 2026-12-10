import type { Db } from './sqlite-like';
import { parseReportTemplates } from '../domain/report-template-validation';
import type { ReportTemplateSettings } from '../../shared/qc-api';

export const REPORT_TEMPLATE_META_KEY = 'reportTemplateSettings';

/** Đọc cùng cấu hình cho trang biểu mẫu, bản xem trước và thời điểm ký EP15. */
export function readReportTemplateSettings(db: Db): ReportTemplateSettings {
  const row = db.prepare('SELECT value FROM app_meta WHERE key=?').get(REPORT_TEMPLATE_META_KEY) as { value?: unknown } | undefined;
  try {
    return parseReportTemplates(JSON.parse(String(row?.value || '')));
  } catch {
    return parseReportTemplates(null);
  }
}
