/** Khoá so hai số lô: bỏ khác biệt hoa thường, dạng Unicode và khoảng trắng
 * thừa, giữ số 0 đầu và mọi ký tự khác. Chỉ dùng để so, không thay mã đã in
 * trên nhãn và không thay ID lô kho. */
export function lotKey(code: string): string {
  return code.normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase();
}
