import type { ReactNode } from 'react';
import { useAuthStore } from '../store/auth-store';
import { isAdmin } from '../lib/permissions';
import { isLanStation } from '../lib/runtime';

/** Cấu hình chung và Cài đặt chỉ sửa được bằng tài khoản quản trị trên máy
 * chính; main từ chối các lời gọi này từ mạng nội bộ (`lan: false`). */
export function useCanManage(): boolean {
  return useAuthStore(s => isAdmin(s.user?.role)) && !isLanStation();
}

/** Bọc nhóm ô nhập và nút ghi: ở máy trạm chúng vẫn hiện nhưng bị khoá, không
 * để người dùng nhập xong mới bị từ chối. */
export function HostOnly({ children }: { children: ReactNode }) {
  return useCanManage() ? children : <fieldset className="host-only" disabled>{children}</fieldset>;
}
