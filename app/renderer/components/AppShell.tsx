// Menu chỉ hiển thị các trang được phép. Router và tiến trình chính vẫn kiểm tra quyền độc lập.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import type { ConnectionInfo } from '../../shared/qc-api';
import { PageErrorBoundary } from './ErrorBoundary';
import { useAuthStore } from '../store/auth-store';
import { useSettingsStore } from '../store/settings-store';
import { clearToasts } from '../state/toast-store';
import { pageById, userPageIds } from '../lib/permissions';
import { DatePickerPopup } from './DatePickerPopup';
import { NavIcon } from './NavIcon';
import { SoftwareLicenseFooter } from './SoftwareLicenseExpiry';
import { BrandIdentity } from './BrandIdentity';
import { useQcSelectionState } from '../lib/useQcSelection';

// Chỉ khai báo nhóm và thứ tự. Nhãn và đường dẫn của từng trang lấy từ PAGE_DEFS.
const NAV_GROUPS = [
  { label: undefined, ids: ['dash'] },
  { label: 'Nội kiểm', ids: ['entry', 'westgard', 'sigma'] },
  { label: 'Kho & hoá chất', ids: ['inventory', 'reagent'] },
  { label: 'Chất lượng', ids: ['eqa', 'actions', 'report'] },
  { label: 'Hệ thống', ids: ['manage', 'users', 'audit', 'settings'] },
].map(({ label, ids }) => ({ label, pages: ids.map(pageById).filter(page => page !== undefined) }));

const COLLAPSE_KEY = 'qclab-nav-collapsed';

// Dành tối thiểu 900 px cho nội dung sau khi trừ menu 232 px và hai lề 24 px.
const NAV_ICON_ONLY_QUERY = '(max-width: 1179px)';

function subscribeNavIconOnly(onChange: () => void) {
  const query = window.matchMedia(NAV_ICON_ONLY_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function navIconOnlyByViewport(): boolean {
  return window.matchMedia(NAV_ICON_ONLY_QUERY).matches;
}

function PrimaryNavigation({ iconOnly }: { iconOnly: boolean }) {
  const user = useAuthStore(s => s.user);
  const allowed = new Set(userPageIds(user));
  return (
    <nav id="primary-navigation" aria-label="Điều hướng chính">
      {NAV_GROUPS.map(({ label, pages }) => {
        const items = pages.filter(page => allowed.has(page.id));
        if (!items.length) return null;
        return (
          <div key={label ?? 'dash'} role={label ? 'group' : undefined} aria-label={label}>
            {label && <div className="nav-group">{label}</div>}
            {items.map(item => (
              <NavLink key={item.id} to={item.path}
                title={iconOnly ? item.label : undefined} aria-label={iconOnly ? item.label : undefined}
                className={({ isActive }) => isActive ? 'active' : ''}>
                <span className="ic" aria-hidden="true"><NavIcon id={item.id} /></span>
                <span className="nav-label">{item.label}</span>
              </NavLink>
            ))}
          </div>
        );
      })}
    </nav>
  );
}

function RuntimeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8 9h.01M8 15h.01M12 9h4M12 15h4" />
    </svg>
  );
}

const CONNECTION_LABELS = { server: 'Máy chủ cục bộ', station: 'Máy trạm LAN', preview: 'Bản xem thử' };

function RuntimeFooter({ compact }: { compact: boolean }) {
  const [info, setInfo] = useState<ConnectionInfo | null>(null);
  useEffect(() => {
    let current = true;
    void window.qcApi.getConnectionInfo().then(value => {
      if (current) setInfo(value);
    }).catch(() => {
      // Không suy đoán cổng máy chủ từ URL của cửa sổ Electron khi IPC không trả lời.
      if (current) setInfo(null);
    });
    return () => { current = false; };
  }, []);

  const label = info ? CONNECTION_LABELS[info.mode] : 'Thông tin kết nối';
  const version = `V${import.meta.env.VITE_APP_VERSION}`;
  const detail = info?.port == null ? version : `Cổng ${info.port} · ${version}`;
  const host = info?.mode === 'station' ? window.location.hostname : '';
  const title = [label, host, detail].filter(Boolean).join(' · ');
  return (
    <div className="sidebar-footer" role="status" aria-live="polite" title={compact || host ? title : undefined}>
      <div className="sidebar-runtime">
        <span className="sidebar-runtime-icon"><RuntimeIcon /></span>
        <div className="sidebar-runtime-copy">
          <b>{label}</b>
          <span>{detail}</span>
        </div>
      </div>
      <SoftwareLicenseFooter compact={compact} />
    </div>
  );
}

function PageContent() {
  const { pathname } = useLocation();
  const selection = useQcSelectionState();
  // Chỉ đặt lại vùng cuộn và trạng thái lỗi khi đổi trang, giữ nguyên khi đổi bộ lọc.
  return (
    <main key={pathname} tabIndex={-1}>
      <PageErrorBoundary resetKey={pathname}>
        <Outlet context={selection} />
      </PageErrorBoundary>
    </main>
  );
}

function readCollapsed() {
  try { return localStorage.getItem(COLLAPSE_KEY) === '1'; }
  catch { return false; }
}

export function AppShell() {
  const { profile, load } = useSettingsStore(useShallow((s) => ({ profile: s.profile, load: s.load })));
  const [collapsed, setCollapsed] = useState(readCollapsed);

  // Tự thu gọn theo chiều rộng không ghi đè lựa chọn của người dùng.
  const narrow = useSyncExternalStore(subscribeNavIconOnly, navIconOnlyByViewport);
  const [expandedNarrow, setExpandedNarrow] = useState(false);
  const iconOnly = narrow ? !expandedNarrow : collapsed;

  useEffect(() => { load(); }, [load]);
  // Vùng thông báo vẫn tồn tại ở màn hình đăng nhập. Xoá nội dung của phiên vừa kết thúc.
  useEffect(() => clearToasts, []);

  function toggleCollapsed() {
    if (narrow) {
      setExpandedNarrow(value => !value);
      return;
    }
    const next = !collapsed;
    setCollapsed(next);
    try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); }
    catch { /* Vẫn đổi được trạng thái trong phiên khi trình duyệt chặn lưu cục bộ. */ }
  }

  const toggleLabel = iconOnly ? 'Mở thanh điều hướng' : 'Thu gọn thanh điều hướng';

  return (
    <div className={`app-shell${iconOnly ? ' nav-collapsed' : ''}`}>
      <aside aria-label="Điều hướng ứng dụng">
        <div className="brand-row">
          <div className="brand">
            <BrandIdentity
              title={profile?.brand_title}
              subtitle={profile?.brand_sub}
              logoText={profile?.logo_text}
              logoData={profile?.logo_data}
              showCopy={!iconOnly}
            />
            <button type="button" className="nav-toggle" title={toggleLabel} aria-label={toggleLabel}
              aria-expanded={!iconOnly} aria-controls="primary-navigation" onClick={toggleCollapsed}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
          </div>
        </div>
        <PrimaryNavigation iconOnly={iconOnly} />
        <RuntimeFooter compact={iconOnly} />
      </aside>
      <PageContent />
      <DatePickerPopup />
    </div>
  );
}


