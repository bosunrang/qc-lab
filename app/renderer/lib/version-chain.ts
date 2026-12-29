/** Nhớ chuỗi phiên bản do chính biểu mẫu này ghi, theo từng hồ sơ.
 *
 * Phản hồi của lần ghi về trước khi React vẽ lại, nên thao tác kế tiếp có thể
 * vẫn mang phiên bản cũ. Phiên bản cũ ấy thuộc chuỗi thì nối vào lần ghi mới
 * nhất của mình. Phiên bản lạ (máy khác ghi, tải nền) không bao giờ được nối:
 * nó mở chuỗi mới, và bản nháp dựa trên chuỗi cũ sẽ bị báo xung đột. */
export function createVersionChains() {
  const chains = new Map<string, { versions: Set<string>; latest: string }>();
  return {
    /** Phiên bản cần gửi cho lần ghi dựa trên `base`. `exact` dành cho thao tác
     * phải gắn với đúng bản người dùng đã xem, nên không nối. */
    resolve(id: string, base: string, exact = false): string {
      const chain = chains.get(id);
      if (!chain?.versions.has(base)) {
        chains.set(id, { versions: new Set([base]), latest: base });
        return base;
      }
      return exact ? base : chain.latest;
    },
    saved(id: string, version: string) {
      const chain = chains.get(id);
      if (!chain) return;
      chain.versions.add(version);
      chain.latest = version;
    },
    /** Đã có xung đột: lần ghi sau phải bắt đầu lại từ bản vừa tải. */
    forget(id: string) { chains.delete(id); },
  };
}
