// Kết luận theo luật Westgard đang bật, không suy từ khoảng SD của từng điểm.
const POINTS = [
  { mark: 'ok', symbol: '●', label: 'Đạt', detail: 'Đạt · không vi phạm luật đang bật' },
  { mark: 'warn', symbol: '▲', label: 'Cảnh báo', detail: 'Cảnh báo · vi phạm luật chỉ cảnh báo (thường là 1-2s)' },
  { mark: 'rej', symbol: '■', label: 'Loại bỏ', detail: 'Loại bỏ theo luật Westgard' },
  { mark: 'excluded', symbol: '○', label: 'Không tính thống kê', detail: 'Hình rỗng · điểm thuộc lần chạy bị loại, không tính thống kê' },
] as const;

const WITH_EVENTS = [
  ...POINTS,
  { mark: 'event', symbol: '┆', label: 'Sự kiện máy', detail: 'Vạch dọc nét đứt đánh dấu thời điểm xảy ra sự kiện máy' },
] as const;

// Màn hình, PDF và Excel dùng cùng thứ tự và chỉ chú thích vạch khi có sự kiện.
export function qcLegendItems(hasEvents = false) {
  return hasEvents ? WITH_EVENTS : POINTS;
}

export function qcLegendHtml(hasEvents = false) {
  const items = qcLegendItems(hasEvents).map(({ mark, label }) => `<span class="${mark}">${label}</span>`);
  return `<figcaption>${items.join('')}</figcaption>`;
}

export function qcLegendText(hasEvents = false) {
  return 'Z-score  ·  ' + qcLegendItems(hasEvents).map(({ symbol, label }) => `${symbol} ${label}`).join('     ');
}
