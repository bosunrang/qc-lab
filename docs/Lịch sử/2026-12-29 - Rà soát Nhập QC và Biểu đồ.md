# QC Lab · Rà soát Nhập QC & Biểu đồ

Ngày 29/12/2026 · Bản 1.2.1 · Kết quả trước sửa

**12 phát hiện, trong đó 6 mục cần xử lý trước.** Đáng chú ý nhất là một thao tác huỷ có thể làm thay đổi dữ liệu dùng để lập dải. Phân trang vẫn ghép đúng ngày và mã được lưu. Một số lần chạy thực tế bị tách ngay lúc nhập.

## Phạm vi và cách đọc

Đối chiếu [kế hoạch ứng dụng](../APP-PLAN.md) và [quy trình vận hành, mục 5](<../Vận hành/Quy trình sử dụng QC Lab.md>). Dùng Electron với hồ sơ tạm, API của ứng dụng và SQLite trong bộ nhớ. Các ca nhiều trạm được mô phỏng bằng cập nhật qua API khi màn hình đang mở. Mã LIS được giả lập, chưa kết nối máy xét nghiệm hay Gateway thật. Không sửa mã ứng dụng hoặc dữ liệu người dùng.

Chạy lại 120 kiểm thử hiện có trong 33 tệp liên quan, tất cả đều đạt. Các tình huống dưới đây được kiểm tra bổ sung, chưa đưa vào bộ hồi quy. Đường dẫn mã tính từ thư mục gốc, số dòng theo phiên bản rà soát. M1 và M2 là hai mức QC. Ký hiệu A và R là trạng thái ở cột Chấp nhận của bảng nhập. Chưa có bằng chứng app tự phát hành kết quả bệnh nhân trong các ca này.

## Sáu mục cần xử lý trước

### 01 · Chưa đủ mức vẫn hiện đạt

- **Tái hiện trên Electron.** Xét nghiệm có hai mức, chỉ nhập M1 = 5,00. Cột Chấp nhận hiện A, cây xét nghiệm hiện Đạt. Hàng hôm nay có đánh dấu thiếu trong mã nhưng CSS bỏ vệt cảnh báo cho hôm nay.
- **Ca bổ sung qua hàm tổng hợp.** Lần 1 đủ hai mức đạt, lần 2 chỉ M1 bị loại, lần 3 chỉ M1 đạt. App ghép M1 lần 3 với M2 lần 1 và hiện đạt. Không có M2 mới sau lần bị loại.
- **Cần sửa.** Phân biệt trạng thái riêng của từng điểm với trạng thái đủ mức. Hiện “Chưa đủ mức” khi còn thiếu. Sau lần bị loại, không dùng mức đạt cũ thay bằng chứng chạy lại. Kiểm tra cả cây, bảng và trường hợp mức đã dừng.
- **Mã** `app/renderer/lib/entry-verdict.ts:11–40`, `app/renderer/pages/entry/EntrySheet.tsx:226–244,291–294`, `app/renderer/styles/pages/entry.css:116`.

### 02 · Huỷ vì kết quả QC thực tế không hợp lệ làm mức còn lại được tính trở lại

- **Tái hiện trên Electron.** M1 = 5,00 và M2 = 17,00 cùng lần. M2 vi phạm 1-3s, cả hai mức có N = 0. Huỷ M2 theo loại “Kết quả QC thực tế không hợp lệ”. App mở NCE nhưng M1 trở lại N = 1 và bảng hiện A. Nhập lại riêng M2 = 15,00 còn tái dùng mã lần chạy ban đầu.
- **Kiểm tra lập dải trên SQLite.** Tạo 19 ngày hợp lệ trước lần vi phạm. Trước huỷ, M1 có 19 ngày, 1 điểm bị loại và chưa đủ điều kiện. Sau huỷ, M1 có 20 ngày, 0 điểm bị loại và đủ điều kiện lập dải dù chưa có phép đo mới. Đây là thay đổi điều kiện đề xuất, chưa áp dụng dải.
- **Cần sửa.** Giữ dấu vết lần chạy phải làm lại theo ngữ cảnh lô. Đồng bộ tập điểm dùng cho biểu đồ, thống kê tích luỹ và đề xuất dải. Kiểm thử riêng loại “Nhập sai dữ liệu” để vẫn cho phép đính chính đúng lần gốc.
- **Mã** `app/main/ipc/entry-handlers.ts:122–133,190–202,307–331,701–703`, `app/main/domain/range-workflow.ts:36–46`, `app/renderer/lib/entry-run-id.ts:6–21`.

### 03 · Hai ô chạy lại ghi vào hai lần khác nhau

- **Tái hiện trên Electron.** Lần 1 bị huỷ M1 do nhập sai. Lần 2 bị loại. Điền M1 = 5,10 và M2 = 15,10 vào hai ô app tự mở. M1 được gắn lại vào lần 1, M2 vào lần 3. Bảng vẫn hiện R và hai điểm mới không được đánh giá cùng lần.
- **Cần sửa.** Tách “Bổ sung lần cũ” khỏi “Chạy lại”. Khi chạy lại, dùng chung một mã mới cho các mức cùng đợt và cùng luồng. Kiểm thử cả hai thứ tự nhập, đổi trang và hai trạm nhập đồng thời.
- **Mã** `app/renderer/lib/entry-run-id.ts:6–21`, `app/renderer/pages/entry/EntrySheet.tsx:176–183,238–247,272–277`.

### 04 · Lần nhập tay sau mã LIS có thể bị xếp về trước

- **Tái hiện trên Electron với mã giả lập.** Ghi hai mức vào lần `LIS-57`, M1 bị loại. Điền đủ hai kết quả đạt vào ô chạy lại trong cùng ngày. Mã tự sinh dạng `YYYY-MM-DD-1` được xếp trước `LIS-57`. Bảng vẫn hiện R, cây hiện Loại.
- **Cần sửa.** Lưu thứ tự thực hiện của lần chạy riêng với mã nhận dạng từ LIS. Dùng thống nhất trong bảng, biểu đồ và lịch sử đánh giá. Không lấy thời điểm nhập làm thứ tự duy nhất vì có nhập bù.
- **Mã** `app/main/domain/lis-client.ts:47–65`, `app/main/domain/sort-order.ts:14–23,39–41`, `app/renderer/lib/entry-run-id.ts:6–21`, `app/renderer/lib/entry-verdict.ts:12`.

### 05 · Huỷ ở lô song song có thể thiếu bằng chứng trong hồ sơ NCE

- **Tái hiện qua bộ xử lý SQLite.** Lô chính OLD-101 và lô song song NEW-202 cùng ngày, mức và mã lần chạy. Cả hai bị 1-3s. Huỷ lần lượt theo loại kết quả QC thực tế không hợp lệ. Lần huỷ thứ hai báo dùng lại NCE thứ nhất. Hồ sơ chỉ có một bản chụp, điểm NEW-202 mang kết luận `none` và danh sách luật rỗng. Nếu nhập NEW-202 sau khi đã huỷ OLD-101 thì bản chụp không có điểm NEW-202.
- **Cần sửa.** Khi tìm hồ sơ mở, đối chiếu cả ngữ cảnh lần chạy và mã điểm đã được đánh giá trong hồ sơ. Nếu dùng chung hồ sơ, phải lưu thêm bằng chứng riêng trước khi huỷ. Thử đổi thứ tự huỷ hai lô.
- **Mã** `app/main/db/nce-repository.ts:451–463`, `app/main/ipc/entry-handlers.ts:586–606,684–695,720–724`.

### 06 · Dữ liệu trước ngày bắt đầu vẫn đủ điều kiện chấp nhận lô

- **Tái hiện qua bộ xử lý SQLite.** Lô mới mở ngày 02/09, hồ sơ song song bắt đầu 20/09. Nhập 10 kết quả từ 02 đến 11/09. Cả 10 được tính và app chấp nhận chuyển lô dù chưa có điểm trong giai đoạn từ 20/09.
- **Cần sửa.** Dùng chung ngày bắt đầu ở khâu nhập, thống kê và duyệt lô. Nếu SOP cho phép dùng dữ liệu có trước, cần hiển thị rõ khoảng bằng chứng và lưu căn cứ sử dụng. Kiểm tra lại khi thay đổi ngày bắt đầu.
- **Mã** `app/main/ipc/entry-handlers.ts:498–512`, `app/main/ipc/parallel-columns.ts:58–60,92–96`, `app/main/ipc/config-lot-handlers.ts:463–471`.

## Sáu mục bổ sung

| Mục | Bằng chứng và tác động | Đề xuất và vị trí mã |
|---|---|---|
| 07 · Lô đã hết | Qua API cấu hình, đặt lô chính đã gán thành `depleted=1` trong nhóm còn hoạt động. App vẫn ghi điểm và tính vào thống kê. Lô song song đã bật rồi đánh dấu hết cũng nhận điểm. Chưa chứng minh được cách đặt cờ này trực tiếp trên biểu mẫu đang dùng. | Kiểm tra lại tình trạng lô khi ghi. Phân biệt nhập bù trước thời điểm hết và phép đo mới. `app/main/ipc/entry-handlers.ts:99–114,490–511`, `app/main/ipc/parallel-columns.ts:71–78`. |
| 08 · Thông tin nổi trên biểu đồ bị cũ | Giữ con trỏ trên M1 rồi cập nhật qua API. Khi M2 bị loại, bảng đã chuyển sang 0/1 nhưng thông tin nổi chưa nêu lý do loại cả lần. Huỷ tiếp M1, biểu đồ đếm 0 điểm mà thông tin nổi vẫn ghi 5,00, Đạt. | Đóng hoặc tra lại thông tin nổi khi tập điểm đổi. Thử giữ yên chuột trong lúc trạm khác ghi. `app/renderer/components/QcChart.tsx:231–238,306–311`. |
| 09 · Báo trống khi mọi lần chạy đều bị loại | Trên Electron, biểu đồ có 1 điểm và 0/1 dùng thống kê. Khối dải QC lại báo “Chưa có dữ liệu của lô đang vận hành”. | Phân biệt chưa từng đo với đã đo nhưng không có điểm đủ điều kiện. Dùng số liệu trong `evidence`. `app/main/domain/range-workflow.ts:36–40`, `app/renderer/pages/entry/EntryRangePanel.tsx:23–26,48–52`. |
| 10 · Khó phân biệt điểm khi xác nhận huỷ | Bấm huỷ một trong nhiều lần cùng ngày. Hộp xác nhận chỉ hiện ngày, mức và giá trị. Nếu hai lần có cùng giá trị thì người dùng không thể đối chiếu lô và lần chạy. Không phát hiện app tự huỷ nhầm ID. | Hiện số lô và mã lần chạy trong hộp xác nhận, lưu đủ vào nhật ký kể cả điểm đạt. `app/renderer/pages/entry/VoidPointModal.tsx:66–69`, `app/main/ipc/entry-handlers.ts:720`. |
| 11 · Dữ liệu sai kiểu vẫn được ghi | Qua API Electron, mức 1,49 thành M1, giá trị dạng mảng `[15]` được ghi thành số 15. Đây là kiểm tra dữ liệu đầu vào API, không phải thao tác chọn mức trên giao diện. | Yêu cầu mức là số nguyên hợp lệ, giá trị là số hữu hạn hoặc chuỗi số hợp lệ. `app/main/domain/entry-validation.ts:54–58,77–85`. |
| 12 · Ghi chú theo ngày có thể kẹt | Qua API tạo hai điểm cùng ngày có ghi chú khác nhau. Bảng chỉ hiện ghi chú đầu tiên. Sửa ghi chú chung bị báo xung đột dù chỉ một phiên. Thử lấy từng nội dung cũ làm mốc đều thất bại. | Thống nhất nguồn ghi chú ngày, xử lý rõ các ghi chú khác nhau trước khi cập nhật. Giữ kiểm tra xung đột thật giữa các trạm. `app/main/ipc/entry-handlers.ts:533,549,777–789`, `app/renderer/pages/entry/EntrySheet.tsx:228`. |

## Trình tự xử lý đề xuất

1. Chốt cách nhận diện, thứ tự và trạng thái từng lần chạy ở các mục 01–05. Bổ sung ca hồi quy trước khi chỉnh. Đối chiếu lại bảng nhập, biểu đồ, dải QC, Westgard, hồ sơ NCE và báo cáo tháng trên cùng bộ dữ liệu.
2. Kiểm tra mốc thời gian và trạng thái lô ở mục 06–07. Đối chiếu SOP về nhập bù và sử dụng dữ liệu có trước ngày bắt đầu.
3. Hoàn thiện các mục 08–12. Kiểm thử phiên đang mở khi có thay đổi từ trạm khác, cả trường hợp nhập lại đúng điểm và trường hợp chạy lại thật.

Đây là kết quả rà soát phần mềm theo các tình huống nêu trên. Chưa thực hiện thẩm định tại phòng xét nghiệm hoặc đối chiếu SOP riêng của đơn vị.
