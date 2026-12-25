# Tổng quan

[Trở về tổng hợp](README.md) · [Ca SQLite và logic hiển thị](tong-quan.mjs) · [Ca giao diện Electron](tong-quan-ui.mjs)

**3 phát hiện, gồm 1 P1 và 2 P2.** Cả ba ca đều được chạy qua giao diện Electron trên hồ sơ mới, tạo dữ liệu thử bằng API của ứng dụng. Đối chiếu với [kế hoạch ứng dụng, dòng 297–368](../../APP-PLAN.md). Đường dẫn dưới đây tính từ `app/`.

## TQ02 · P1 · Thẻ máy hiện “Đạt” khi một mức còn thuộc lần bị loại

| Lần trong ngày | Mức 1, đích 5 và SD 0,2 | Mức 2, đích 15 và SD 0,5 | Kết quả |
|---|---:|---:|---|
| 1 | 5,70 | 15,00 | Mức 1 vượt 3 SD. Mức 2 có Z bằng 0 nhưng bị loại cùng lần chạy |
| 2 | 5,00 | Chưa nhập | Chỉ có mức 1 mới |

- **Quan sát.** Mức 2 vẫn có `accepted=false`, `runRejectedBy=[1]`. Thẻ máy ghi **Đạt, 1/1 đủ mức QC**, còn biểu đồ gần nhất ghi lần 2, M1 +0,00 SD, M2 —. Ca tương đương dùng Mean 100 và 200, cùng SD 2, xác nhận chỉ 1/3 điểm được tính đạt và biên bản còn một lần chờ hồ sơ. Nhãn “Đạt” không tự cấp quyền trả kết quả.
- **Nguyên nhân.** `main/ipc/westgard-handlers.ts:162–182,202–222` lấy luật riêng của điểm cuối từng mức. `renderer/view-models/dashboard-view-model.ts:104–137,146–174,246–267` ghép các mức, đếm có điểm trong ngày. `renderer/pages/dashboard/DeviceOverview.tsx:16–19,35–42` trình bày kết luận. Biểu đồ lại dùng cùng một lần chạy theo `renderer/pages/dashboard/machine-z.ts:37–56`.
- **Sửa.** Giữ riêng tiến độ nhập trong ngày. Truyền trạng thái chấp nhận của điểm cuối và lý do bị loại theo lần chạy. Khi một mức còn bị loại cùng lần, hiển thị rõ thay vì gắn nhãn đạt chung. Thử lại khi bổ sung đúng mức, xác minh theo quy trình, huỷ và nhập bù. Việc buộc chạy lại bao nhiêu mức cần theo quy trình đã phê duyệt.

## TQ01 · P2 · Máy ngừng vẫn bị tính thiếu QC

- Tạo máy có Panel hoạt động và hai mức hợp lệ. Dừng máy trước lần nhập đầu tiên. Lệnh nhập trả `instrument-inactive` đúng yêu cầu. Tổng quan vẫn ghi “Máy E2E · Chưa chạy · 1 xét nghiệm · Chưa có điểm · 0/1 đủ mức QC”. Mẫu số khi tính tiến độ có thể chứa nhiệm vụ người dùng không thể hoàn thành.
- `main/ipc/westgard-handlers.ts:136–158` không trả trạng thái hoạt động của máy. `renderer/store/dashboard-store.ts:43–51` và `renderer/view-models/dashboard-view-model.ts:43–52` chỉ lọc theo xét nghiệm, Panel và số mức.
- Lấy trạng thái máy từ cùng nguồn với Nhập QC. Loại máy đã dừng khỏi chỉ tiêu nhập mới. Giữ đường xem lịch sử và công việc NCE còn mở. Kiểm tra lại khi bật máy và khi thay trạng thái từ phiên khác.

## TQ03 · P2 · Biểu đồ “Gần nhất” chọn khác lần chạy so với thẻ máy

- Cùng một ngày, nhập M1 mã `1` có Z = 0 rồi mã `01` có Z = +3,5. Cả hai được lưu riêng. Máy chủ trả lần cuối `01` bị loại. Thẻ hiện “Có vi phạm” nhưng biểu đồ mặc định ghi lần `1` và M1 +0,00 SD.
- `main/domain/sort-order.ts:11–17` so mã tự nhiên coi hai chuỗi bằng nhau. `main/ipc/entry-handlers.ts:150–173` đọc theo thứ tự nhập. `renderer/pages/dashboard/machine-z.ts:37–50` giữ dòng đầu khi thứ tự bằng nhau, còn tóm tắt lấy dòng cuối.
- Tách phép so định danh chính xác khỏi phép sắp xếp. Thống nhất cách chọn lần mới nhất khi hai mã đồng hạng, bao gồm dữ liệu LIS. Xem thêm [N13](khac-phuc.md), nơi cùng nguyên nhân làm lẫn hồ sơ. Hai hành vi có thể sửa trong một đợt.

## Phạm vi liên quan

Đã đọc cả quá trình nạp dữ liệu, cảnh báo trong ca, mốc chuyển ngày, tỷ lệ điểm theo kỳ, thẻ máy, khung chi tiết và cách chọn nhóm Z. Ảnh hưởng của việc đổi đơn vị sau khi có số liệu được ghi một lần ở [BC10](bao-cao.md). Các ca trên không kiểm định trực tiếp việc vận hành trên thiết bị phòng xét nghiệm.

