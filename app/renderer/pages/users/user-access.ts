import type { UserCapability } from '../../../main/domain/capabilities';
import type { PublicUser } from '../../../shared/qc-api';
import { PAGE_DEFS, userPageIds, type Role } from '../../lib/permissions';

/** Dùng chung tên và thứ tự quyền trong biểu mẫu và danh sách tài khoản. */
export const CAPABILITY_OPTIONS = Object.entries({
  'qc.config': 'Cấu hình tiêu chí QC (lập dải Mean/SD, TEa)',
  'nce.release': 'Cho phép hoạt động trở lại sau sự cố',
  'nce.approve': 'Duyệt đóng hồ sơ NCE',
} satisfies Record<UserCapability, string>);

export function userAccessSummary(user: PublicUser) {
  const allowed = new Set(userPageIds(user));
  const pages = PAGE_DEFS.filter(page => allowed.has(page.id));
  const capabilities = user.role === 'admin' ? [] : CAPABILITY_OPTIONS.filter(([id]) => user.capabilities.includes(id));
  return {
    pages: pages.length === PAGE_DEFS.length ? 'Toàn bộ thẻ' : pages.map(page => page.label).join(', ') || '—',
    capabilities: capabilities.map(([, label]) => label).join(' · '),
  };
}

function selectionChanged(original: string[], selected: Set<string>) {
  return original.length !== selected.size || original.some(id => !selected.has(id));
}

/** Khi chỉ sửa họ tên, bỏ qua các quyền không đổi để tránh ghi đè quyền đã cấp ở máy khác. */
export function userAccessChanges(user: PublicUser | undefined, role: Role, pages: Set<string>, capabilities: Set<string>) {
  const pagesChanged = !user || role !== user.role || selectionChanged(userPageIds(user), pages);
  const capsChanged = role === 'technician' && (!user || selectionChanged(user.capabilities, capabilities));
  return {
    ...(pagesChanged ? { pagePerms: [...pages] } : {}),
    ...(capsChanged ? { capabilities: [...capabilities] } : {}),
  };
}
