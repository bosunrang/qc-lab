/** Chữ trong ô số thập phân. Ô `type="number"` của trình duyệt bỏ dấu không
 * thuộc ngôn ngữ đang chạy, nên "5,2" gõ trên giao diện tiếng Anh thành 52 mà
 * không báo. Ở đây dấu phẩy luôn là dấu thập phân và chuỗi trả về luôn dùng
 * dấu chấm để `Number()` đọc được. */
export function normalizeDecimalText(raw: string, pasted = false): string {
  const text = raw.replace(/[−–]/g, '-').replace(/[^\d.,-]/g, '');
  const negative = text.startsWith('-');
  let body = text.replace(/-/g, '');
  if (pasted) {
    const marks = body.match(/[.,]/g) ?? [];
    const last = marks.at(-1);
    if (last && marks.length > 1) {
      // Dán "1.234,5" hoặc "1,234.5": dấu cuối là dấu thập phân nếu chỉ có
      // một; cùng một dấu lặp lại là dấu ngăn hàng nghìn.
      const single = marks.filter(mark => mark === last).length === 1;
      const at = single ? body.lastIndexOf(last) : body.length;
      body = body.slice(0, at).replace(/[.,]/g, '') + (single ? '.' + body.slice(at + 1) : '');
    }
  }
  body = body.replace(/,/g, '.');
  const dot = body.indexOf('.');
  if (dot >= 0) body = body.slice(0, dot + 1) + body.slice(dot + 1).replace(/\./g, '');
  return (negative ? '-' : '') + body;
}

/** Chữ để lưu khi đã gõ xong: "5." là 5. Các số 0 cuối vẫn giữ vì cho biết độ chính xác. */
export const finishDecimalText = (text: string): string => text.replace(/(\d)\.$/, '$1');

/** Ô đang gõ dở ("-", ".") chưa phải là số. */
export const isPartialDecimal = (text: string): boolean => text !== '' && !/\d/.test(text);

/** Giữ chữ đang gõ ("5.", "0.50") khi giá trị lưu ngoài vẫn là cùng một số. */
export function sameDecimal(text: string, value: string | number | null | undefined): boolean {
  const outside = value == null ? '' : String(value);
  if (text === outside) return true;
  if (text === '' || isPartialDecimal(text)) return outside === '';
  return outside !== '' && Number(text) === Number(outside);
}
