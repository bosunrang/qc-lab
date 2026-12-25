// Lớp CHỈ CHẠY TRONG TRÌNH DUYỆT của bản xem trước: trỏ tới file `.wasm` của
// sql.js và lưu database xuống IndexedDB. Phần bọc sql.js thành hợp đồng
// `SqliteLike` nằm ở `sqlite-shim.ts` (thuần, test được trong Node) — tách
// đôi như vậy để test `app/tests/sqlite-shim.test.mjs` chạy được ở Node,
// nơi không có `?url` của Vite lẫn IndexedDB.
//
// File này CHỈ được nạp bằng `await import()` động từ nhánh "không có
// Electron", nên Vite tách nó (cùng ~1MB WASM) thành chunk riêng và bản
// Electron thật không bao giờ tải tới.
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { applySchema, seedInitialRows } from '../../main/db/schema';
import { createBrowserDatabase, type BrowserDb, type SqlJsStatic } from './sqlite-shim';

const IDB_NAME = 'qclab-preview';
const IDB_STORE = 'sqlite';
const IDB_KEY = 'snapshot';
/** Gộp nhiều lần ghi liên tiếp thành một lần xuất ảnh nhị phân. */
const PERSIST_DEBOUNCE_MS = 250;

function openIdb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readSnapshot(name: string): Promise<Uint8Array | null> {
  try {
    const idb = await openIdb(name);
    return await new Promise((resolve, reject) => {
      const req = idb.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        const value = req.result;
        resolve(value instanceof Uint8Array ? value : value instanceof ArrayBuffer ? new Uint8Array(value) : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch (error) {
    // Không được lấy lại dữ liệu gốc rồi ghi đè phần người dùng đã thử.
    if (name !== IDB_NAME) throw error;
    // Cửa sổ ẩn danh / trình duyệt chặn lưu trữ: chạy tiếp với database rỗng
    // thay vì chặn cả bản xem trước.
    return null;
  }
}

async function writeSnapshot(name: string, bytes: Uint8Array): Promise<void> {
  const idb = await openIdb(name);
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export interface PreviewDatabase {
  db: BrowserDb;
  newLabSample?: boolean;
  /** Hẹn ghi ảnh nhị phân xuống IndexedDB (gộp các lần gọi gần nhau). */
  persist(): void;
  /** Ghi ngay, không chờ debounce — dùng khi trang sắp đóng. */
  flush(): Promise<void>;
}

/** Mở database của bản xem trước: nạp WASM, mở lại ảnh đã lưu (nếu có), áp
 * schema THẬT và seed các dòng khởi tạo THẬT. */
export async function openPreviewDatabase(mode: 'preview' | 'qc' | { name: string; file: string } = 'preview'): Promise<PreviewDatabase> {
  const memoryOnly = mode === 'qc';
  const sample = import.meta.env.DEV && typeof mode === 'object' ? mode : null;
  const name = sample?.name ?? IDB_NAME;
  const SQL = (await initSqlJs({ locateFile: () => wasmUrl })) as unknown as SqlJsStatic;
  let saved = memoryOnly ? null : await readSnapshot(name);
  const newLabSample = !!sample && !saved;
  if (sample && newLabSample) {
    // Chỉ Vite phục vụ bộ dữ liệu giả lập. Bản Electron không đóng gói tệp này.
    const response = await fetch(sample.file);
    if (!response.ok || !response.body) throw new Error('Không tải được hồ sơ phòng xét nghiệm mẫu.');
    // Vite đặt Content-Encoding cho tệp .gz, trình duyệt đã giải nén khi đọc.
    saved = new Uint8Array(await response.arrayBuffer());
  }
  const db = createBrowserDatabase(SQL, applySchema, saved);
  seedInitialRows(db);
  // Bản minh hoạ không đọc ảnh cũ và không gắn trình ghi khi đóng trang.
  if (memoryOnly) return { db, persist() {}, async flush() {} };

  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: Promise<void> = Promise.resolve();

  function flushNow(): Promise<void> {
    if (timer) { clearTimeout(timer); timer = null; }
    pending = writeSnapshot(name, db.export()).catch((error) => {
      console.error('[preview] không ghi được database xuống IndexedDB:', error);
    });
    return pending;
  }

  const api: PreviewDatabase = {
    db,
    newLabSample,
    persist() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; void flushNow(); }, PERSIST_DEBOUNCE_MS);
    },
    flush: flushNow,
  };

  // Đóng tab giữa lúc còn hẹn ghi thì mất đúng thao tác cuối — ghi ngay.
  window.addEventListener('pagehide', () => { void flushNow(); });
  return api;
}


