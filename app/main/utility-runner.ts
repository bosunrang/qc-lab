// Chạy một việc nặng ở tiến trình phụ (`utilityProcess`): mở tiến trình, gửi
// yêu cầu, chờ một kết quả rồi đóng. Dùng cho đẩy Firebase và sao lưu tự động,
// để cửa sổ và máy trạm LAN không phải chờ.
import { utilityProcess } from 'electron';

export function createUtilityRunner<Request, Response>(options: {
  workerPath: string; serviceName: string; timeoutMs: number;
  onTimeout: () => Response; onExit: (code: number) => Response;
}): (request: Request) => Promise<Response> {
  return (request) => new Promise<Response>((resolve) => {
    const child = utilityProcess.fork(options.workerPath, [], { serviceName: options.serviceName });
    let settled = false;
    const finish = (result: Response) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      resolve(result);
    };
    const timer = setTimeout(() => finish(options.onTimeout()), options.timeoutMs);
    child.on('message', (message: Response) => finish(message));
    child.on('exit', (code) => finish(options.onExit(code)));
    child.postMessage(request);
  });
}
