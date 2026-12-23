// Kiểm cả kích thước khai báo và lượng dữ liệu giải nén thực tế trước khi giao cho ExcelJS.
export async function checkedWorkbookBytes(content: string, limits: {
  max: number; entries: number; unpacked: number; label: string;
}): Promise<Uint8Array<ArrayBuffer>> {
  if (content.length > Math.ceil(limits.max / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content) || content.length % 4) {
    throw new Error('Tệp Excel phải có dung lượng tối đa ' + limits.label + '.');
  }
  const bytes = Uint8Array.from(atob(content), (character) => character.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const invalid = () => new Error('Tệp Excel không đúng định dạng XLSX hoặc vượt giới hạn giải nén.');
  if (bytes.length > limits.max || bytes.length < 22) throw invalid();
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < Math.max(0, bytes.length - 65557) || view.getUint16(end + 4, true) || view.getUint16(end + 6, true) ||
    end + 22 + view.getUint16(end + 20, true) !== bytes.length) throw invalid();
  const count = view.getUint16(end + 10, true);
  if (!count || count > limits.entries || view.getUint16(end + 8, true) !== count) throw invalid();
  let offset = view.getUint32(end + 16, true);
  if (offset + view.getUint32(end + 12, true) !== end) throw invalid();
  const directory = offset;
  let size = 0;
  const names = new Set<string>();
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) throw invalid();
    const length = view.getUint16(offset + 28, true);
    const next = offset + 46 + length + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const method = view.getUint16(offset + 10, true);
    if (!length || next > end || local + 30 > directory || view.getUint32(local, true) !== 0x04034b50 ||
      view.getUint16(local + 8, true) !== method || (view.getUint16(offset + 8, true) & 1) !== 0) throw invalid();
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const unpacked = view.getUint32(offset + 24, true);
    const packed = view.getUint32(offset + 20, true);
    size += unpacked;
    if (size > limits.unpacked || start + packed > directory || (method !== 0 && method !== 8) ||
      (method === 0 && unpacked !== packed)) throw invalid();
    if (method === 8 && !(await matchesUnpackedSize(bytes.subarray(start, start + packed), unpacked))) throw invalid();
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + length));
    if (names.has(name)) throw invalid();
    names.add(name);
    offset = next;
  }
  if (offset !== end || !names.has('xl/workbook.xml')) throw invalid();
  return bytes;
}

async function matchesUnpackedSize(compressed: Uint8Array<ArrayBuffer>, expected: number): Promise<boolean> {
  try {
    const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    let count = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return count === expected;
      count += chunk.value.byteLength;
      if (count > expected) {
        await reader.cancel();
        return false;
      }
    }
  } catch {
    return false;
  }
}
