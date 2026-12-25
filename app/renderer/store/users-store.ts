import { create } from 'zustand';
import type { PublicUser, IpcResult, QcApi } from '../../shared/qc-api';

interface UsersState {
  users: PublicUser[];
  loadState: 'loading' | 'ready' | 'error';
  loadError: string;
  load: () => Promise<void>;
  create: (input: Parameters<QcApi['createUser']>[0]['data']) => Promise<IpcResult<PublicUser>>;
  update: (id: string, input: Parameters<QcApi['updateUser']>[0]['data'], expectedVersion: string) => Promise<IpcResult<PublicUser>>;
  remove: (id: string, expectedVersion: string) => Promise<IpcResult<{ id: string }>>;
  resetPassword: (id: string, newPassword: string) => Promise<IpcResult<{ id: string }>>;
}

let requestId = 0;
export const useUsersStore = create<UsersState>((set, get) => ({
  users: [], loadState: 'loading', loadError: '',

  load: async () => {
    const request = ++requestId;
    try {
      const result = await window.qcApi.listUsers();
      if (request !== requestId) return;
      // Máy chủ từ chối (vd vừa bị thu quyền) thì không giữ danh sách cũ.
      if (!result.ok) { set({ users: [], loadState: 'error', loadError: result.error.message }); return; }
      set({ users: result.data, loadState: 'ready', loadError: '' });
    } catch (error) {
      if (request !== requestId) return;
      // Mất kết nối khi đã có danh sách: chỉ báo lỗi, giữ biểu mẫu đang nhập.
      set({ loadState: get().loadState === 'ready' ? 'ready' : 'error', loadError: error instanceof Error ? error.message : 'Không thể kết nối tới máy chủ.' });
    }
  },
  // Trang Người dùng nạp lại danh sách qua useStoreInvalidation sau khi ghi thành công.
  create: data => window.qcApi.createUser({ data }),
  update: (id, data, expectedVersion) => window.qcApi.updateUser({ id, data, expectedVersion }),
  remove: (id, expectedVersion) => window.qcApi.deleteUser({ id, expectedVersion }),
  resetPassword: (id, newPassword) => window.qcApi.resetUserPassword({ id, data: { newPassword } }),
}));


