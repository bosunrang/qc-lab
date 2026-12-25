// Phía main của tiến trình phụ đẩy Firebase: mỗi lần đẩy mở một
// `utilityProcess`, gửi yêu cầu, chờ kết quả, rồi đóng. Chu kỳ đẩy 15 phút
// nên chi phí khởi tạo tiến trình không đáng kể, và một lần đẩy hỏng không để
// lại tiến trình treo.
import { createUtilityRunner } from '../utility-runner';
import type { PushRequest, PushResponse, PushRunner } from './firebase-payload';

export function createUtilityPushRunner(workerPath: string, timeoutMs = 10 * 60 * 1000): PushRunner {
  return createUtilityRunner<PushRequest, PushResponse>({
    workerPath, serviceName: 'QC Lab Firebase backup', timeoutMs,
    onTimeout: () => ({ ok: false, code: 'upload-failed', message: 'Quá thời gian chờ đẩy dữ liệu lên Firebase.' }),
    onExit: (code) => ({ ok: false, code: 'build-failed', message: `Tiến trình đẩy dữ liệu dừng bất thường (mã ${code}).` }),
  });
}
