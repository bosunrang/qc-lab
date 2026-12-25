# Báo cáo & Biểu mẫu

[Trở về tổng hợp](README.md) · [Ca kiểm tra truy vấn, ký và khoá kỳ](bao-cao.mjs) · [Ca kiểm tra bản ký và đầu ra](xuat-bao-cao.mjs)

**10 phát hiện gồm 1 P1, 7 P2 và 2 P3.** Kiểm tra với SQLite trong bộ nhớ, dữ liệu ký thử, HTML trước khi tạo PDF và workbook ExcelJS. BC09 dựa trên đọc hai nhánh mã đặt tên. Đối chiếu phạm vi với [kế hoạch ứng dụng, dòng 468–565](../../APP-PLAN.md). Các đường dẫn dưới đây tính từ `app/`.

## BC10 · P1 · Bảng đang xem có thể đổi đơn vị của dữ liệu đã ký, đã khoá

| Thời điểm | Mean lưu dưới dạng số | Đơn vị hiển thị | Số lẻ | Trạng thái |
|---|---:|---|---:|---|
| Ký tháng 10 rồi khoá | 94,63 | mmol/L | 2 | Đã ký |
| Đổi danh mục sang mg/dL, 0 chữ số | 94,63 | mg/dL | 0 | Vẫn báo đã ký, kỳ còn khoá |
| Đọc lại đúng bản đã ký | 94,63 | mmol/L | 2 | Ảnh chụp vẫn nguyên |

- **Tác động.** Bảng hiện hành lấy nhãn và độ chính xác mới cho cùng số cũ, không có phép đổi đơn vị. Chi tiết hiện hành làm tròn thành 95 mg/dL, cùng phép định dạng ở cảnh báo Tổng quan. Thử thêm đường IPC chuyển cùng ID xét nghiệm từ máy C sang D và gán Panel D. Bản ký giữ C, bản hiện hành hiển thị D nhưng `signature_stale=false`, khoá kỳ không yêu cầu xác nhận lại. Giao diện sửa đơn lẻ có ô đơn vị và số thập phân, còn mã máy được giữ cố định.
- **Vị trí.** `renderer/pages/manage/TestsTab.tsx:235–247,409–413`, `main/ipc/config-catalog-handlers.ts:239–260`, `main/ipc/report-handlers.ts:152–154,197–203`, `main/domain/monthly-review.ts:83–100`, `renderer/pages/report/MonthlyReviewTable.tsx:26,75`, `renderer/pages/dashboard/ShiftWork.tsx:39–46`.
- **Sửa.** Giữ đơn vị, định danh máy và độ chính xác tương ứng với dữ liệu lịch sử. Tách thay đổi cách ghi nhãn đơn thuần khỏi thay đổi đơn vị thực. Khi đổi đơn vị thực hoặc máy, cần có mốc áp dụng để không gán lại số cũ. Kiểm tra định danh và đơn vị đã ký khi đối chiếu trạng thái. Giữ bản đã ký bất biến, tránh buộc ký lại chỉ vì đổi tên máy.
- Xem thêm [E10](ngoai-kiem.md) về đổi máy trong ngoại kiểm và [N05](khac-phuc.md) về thay đổi kết luận kỳ khoá khi cho hoạt động trở lại.

## BC01 · P2 · Hai lần bị loại ở lô chính và lô song song gộp thành một

- **Tái hiện.** Ngày 02/09 cùng xét nghiệm, cùng mã 1, L1 và B1 đều 107 với đích 100, SD 2. CSDL lưu hai `run_context` khác nhau, chính và song song. Cả hai đều bị loại riêng. Biên bản đếm hai điểm bị loại nhưng chỉ một lần bị loại trên máy và toàn kỳ.
- **Vị trí.** `main/ipc/report-handlers.ts:154–157,174–184,222–243` lấy khoá ngày và mã chạy trong từng xét nghiệm.
- **Sửa.** Nếu thống kê các lần đánh giá QC độc lập, nhóm theo cả ngữ cảnh của lần chạy. Giữ nguyên quy tắc chỉ đếm một lần khi nhiều mức thuộc cùng ngữ cảnh. Nếu phòng xét nghiệm cần đếm số lượt chạy vật lý, nên ghi rõ định nghĩa này và có số riêng cho lô thử.

## BC02 · P2 · Phụ lục lô song song có hồ sơ của lô chính

- **Tái hiện.** Ngày 03/09 mã 1, L1 bị loại, B1 đạt. Lập NCE cho L1. Ảnh chụp giữ L1 với `rej` và B1 với `none`. Chọn riêng B1, báo cáo chỉ có một điểm `ok` nhưng phụ lục vẫn có đúng NCE của L1.
- **Vị trí.** `main/db/nce-evaluation.ts:64–90`, `main/ipc/iqc-report-lots.ts:80–104`, `main/ipc/report-handlers.ts:396–418`. Bộ so khớp chỉ cần một ID trong ảnh chụp trùng với điểm được chọn.
- **Sửa.** Dùng những điểm thực sự thuộc luồng NCE và ngữ cảnh lần chạy. Tách bằng chứng tham chiếu khỏi điểm trực tiếp liên quan. Thử cả hai chiều và hồ sơ cũ thiếu ảnh chụp. Có thể sửa chung nguồn dữ liệu với [N07](khac-phuc.md).

## BC03 · P2 · Lệnh ký cho phép thiếu dữ liệu đối chiếu

- **Tái hiện qua IPC.** Lấy biên bản có một điểm, thêm điểm thứ hai rồi ký theo bản cũ. Có `expectedReview` thì trả `review-changed` đúng. Bỏ trường đó thì ký thành công số liệu mới. Màn hình hiện tại có truyền trường, rủi ro nằm ở hợp đồng API với ứng dụng khách cũ hoặc thiếu dữ liệu.
- **Vị trí.** `shared/qc-api.d.ts:1338`, `main/ipc/report-handlers.ts:277–292`, `renderer/pages/report/MonthlyReviewPanel.tsx:142–161`.
- **Sửa.** Yêu cầu phiên bản đã xem cho mọi lần ký tương tác. Đưa thử nghiệm thiếu phiên bản và hai người cùng ký vào hồi quy.

## BC04 · P2 · Không đọc được bản đã ký nhưng vẫn khoá kỳ bình thường

- **Tái hiện có điều kiện.** Ký thử tháng 8 rồi mô phỏng ảnh chụp bị hỏng bằng cách đặt `print_snapshot` thành null trong SQLite thử. Lệnh đọc để in trả `signed-copy-corrupt`. Cờ cần ký lại vẫn tắt và lệnh khoá kỳ không cần xác nhận việc tồn. Ca này chỉ chứng minh cách ứng dụng phản ứng khi ảnh chụp đã hỏng.
- **Vị trí.** `main/ipc/report-handlers.ts:68–90,129–136,268–270,325–331`.
- **Sửa.** Dùng cùng phép kiểm tra khả năng đọc bản ký ở cả nơi in và nơi xét khoá. Phân biệt bản cũ hợp lệ chưa có trường với bản có trường hỏng, yêu cầu kiểm tra lại trước khi khoá.

## BC05 · P2 · Máy chỉ có NCE không xuất riêng được

Tháng 10 chỉ máy A có điểm. Máy B có hồ sơ sự cố thiết bị nhưng chưa có QC. Bản ký toàn tháng giữ NCE máy B, trong khi danh sách máy và bảng tổng hợp riêng chỉ có A. Gọi xuất B báo không có số liệu. `main/ipc/report-handlers.ts:216–230`, `renderer/pages/report/MonthlyReviewPanel.tsx:118–130` và `renderer/lib/monthly-review-document.ts:35–51` lấy máy từ các dòng điểm. Dùng hợp các máy xuất hiện trong điểm, hồ sơ và việc còn tồn. Cho phép xuất trang ghi rõ 0 điểm và danh sách NCE tương ứng.

## BC06 · P2 · Không phân biệt hai lần chạy còn tồn của hai máy

Hai máy cùng Glucose, cùng ngày 01/09, cùng mã 1. Dữ liệu ký giữ mã và tên máy. HTML và Excel chỉ ghi hai mục “Glucose 01/09/2026 lần 1” giống nhau. Tên máy chỉ có trong chi tiết được bật khi có trên 5 mục. `main/domain/period-review.ts:44–53`, `renderer/lib/monthly-review-print.ts:69–70`, `renderer/lib/monthly-review-workbook.ts:43–47`. Nên in rõ máy cho từng lần chưa có hồ sơ, kể cả khi chỉ có một mục. Cùng chuỗi rút gọn còn được dùng khi xác nhận khoá kỳ.

## BC07 · P2 · Biên bản xuất thiếu đơn vị đo

Hai dòng Glucose của hai máy dùng mmol/L và mg/dL. Bản ký lưu đủ đơn vị, còn bảng chi tiết HTML và workbook Excel không mang đơn vị cạnh Mean, SD hay đích. `renderer/lib/monthly-review-document.ts:17–19`, `renderer/lib/monthly-review-print.ts:14–21`, `renderer/lib/monthly-review-workbook.ts:16–26`. Nên ghi đơn vị cạnh tên xét nghiệm cho từng nhóm, lấy từ bản chụp khi in lại. Kiểm tra cả bản có nhiều mức và bản không có đơn vị.

## BC08 · P3 · Hai mẫu dùng chung mã và phiên bản

Gán mã và phiên bản IQC `BM-NK-01 / 1.0` cho biên bản tháng. Lệnh lưu thành công dù mô tả trong `main/domain/report-template-validation.ts:4–7,52–60` nêu mỗi loại một mã riêng. `main/ipc/report-handlers.ts:98–112` chỉ kiểm từng mẫu. Đối chiếu mã đã chuẩn hoá với các mẫu khác, báo rõ mẫu đang sử dụng mã đó.

## BC09 · P3 · Hai phạm vi xuất dùng cùng tên tệp đề xuất

**Đối chiếu tĩnh.** Với tất cả xét nghiệm, giữ nguyên máy, Panel và ngày. Chọn “Nhóm mặc định của từng xét nghiệm” hoặc “Tất cả các lô”. Hàm truy vấn đổi phạm vi nhưng cả hai nhánh đều không trả nhãn nhóm để đưa vào tên Excel. Xem `renderer/pages/report/useIqcLotGroup.ts:79–100`, `DailyReportPanel.tsx:99–101`. Đưa tên phạm vi thực vào tệp. Chưa có bằng chứng tệp tự bị ghi đè.

## Các đối chứng đã kiểm tra

- Chữ ký chụp dữ liệu cũ vẫn đọc đúng khi đổi danh mục trong BC10. BC04 là tình huống ảnh chụp hỏng riêng biệt.
- Lệnh ký từ giao diện đã truyền phiên bản và kiểm tra danh sách NCE. Thiết kế cho phép khoá khi còn việc sau khi xác nhận. Đây là hành vi đã được mô tả trong dự án.
- Số liệu NCE trên màn hình tháng áp dụng cho toàn kỳ theo thiết kế. BC05 liên quan tới xuất riêng một máy.

