// Chặn lỗi hiển thị trong từng trang. Trước đây một lỗi render (dữ liệu lạ,
// thiếu trường) làm React gỡ cả cây và cửa sổ app trắng trơn, phải tắt mở
// lại. Nay chỉ vùng nội dung của trang đó hiện thông báo; thanh bên vẫn dùng
// được để sang trang khác.
//
// `resetKey` đổi (chuyển trang) thì tự bỏ trạng thái lỗi, để trang mới không
// bị kẹt thông báo của trang cũ.
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { sendClientError } from '../lib/unhandled-errors';

interface Props {
  children: ReactNode;
  resetKey?: string;
}

interface State {
  error: Error | null;
}

export class PageErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Lỗi hiển thị trang', error, info.componentStack);
    const withComponents = new Error(`Lỗi hiển thị trang: ${error.message}`);
    withComponents.stack = `${error.stack || ''}
Component:${info.componentStack || ''}`;
    sendClientError(withComponents);
  }

  componentDidUpdate(prevProps: Props): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  private readonly retry = () => this.setState({ error: null });

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    // React.lazy giữ lại lỗi tải mô-đun nên chỉ dựng lại trang sẽ gặp cùng lỗi.
    const needsReload = /does not provide an export named|failed to fetch dynamically imported module/i.test(error.message);
    return (
      <div className="page-error">
        <section className="panel page-error-card" role="alert">
          <svg className="page-error-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3Z" />
            <path d="M12 9v4m0 4h.01" />
          </svg>
          <div>
            <h2>Trang này gặp lỗi khi hiển thị</h2>
            <p>Dữ liệu đã lưu không bị ảnh hưởng.<br />
              Nếu lỗi lặp lại, hãy gửi chi tiết lỗi cho quản trị viên.</p>
          </div>
          <div className="page-error-actions">
            {!needsReload && <button type="button" className="btn teal" onClick={this.retry}>Thử lại</button>}
            <button type="button" className={needsReload ? 'btn teal' : 'btn ghost'} onClick={() => window.location.reload()}>Tải lại ứng dụng</button>
          </div>
          {error.message && <details>
            <summary>Chi tiết lỗi</summary>
            <pre>{error.message}</pre>
          </details>}
        </section>
      </div>
    );
  }
}
