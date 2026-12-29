# Nhập QC & Biểu đồ sau sửa

Đối chiếu [12 phát hiện trước sửa](<2026-12-29 - Rà soát Nhập QC và Biểu đồ.md>). Thử bằng SQLite trong bộ nhớ và Electron với hồ sơ tạm. Không thay dữ liệu phòng xét nghiệm, ngưỡng Westgard hay công thức Sigma.

## Đối chiếu cùng một lần chạy

Ca thử có 19 ngày M1 hợp lệ. Ngày 20, M1 bằng 100 với Mean 100 và SD 2. M2 bằng 216 với Mean 200 và SD 4, vi phạm 1-3s. Huỷ M2 theo loại “Kết quả QC thực tế không hợp lệ”.

| Nơi kiểm tra | Kết quả cần giữ sau huỷ |
|---|---|
| Bảng nhập và cây xét nghiệm | Vẫn báo loại. M1 có kết luận riêng đạt nhưng thuộc lần chạy bị loại. |
| Thống kê và dải QC | M1 có 19 điểm dùng thống kê, 1 điểm bị loại. Chưa đủ 20 ngày lập dải. |
| Westgard | M1 có Z bằng 0, không được tính, mức gây loại là M2. |
| Sigma | M1 có 1 điểm thuộc lần bị loại chưa xử lý xong. Sigma theo dõi điểm này trong nhóm ngoài kiểm soát. |
| Khắc phục sự cố | Hồ sơ ghi bằng chứng M2 trước huỷ. Không dùng lần đó để xác minh hoạt động trở lại. |
| Biên bản tháng | 19 điểm được tính, 1 điểm còn hiệu lực thuộc lần bị loại, 1 điểm đã huỷ và 1 hồ sơ sự cố. |

Khi nhập M2 rồi M1 đạt ở lần mới, bảng chuyển sang đạt và số điểm M1 dùng thống kê tăng lên 20. Hồ sơ sự cố vẫn xử lý theo quy trình riêng.

## Phạm vi hồi quy

| Mục | Tình huống kiểm tra |
|---|---|
| 01 | Thiếu mức, mức đã dừng, cùng ngày khác lần, đủ mức sau lần bị loại. |
| 02 | Huỷ vì sự cố phân tích, huỷ do nhập sai, huỷ cả hai mức và dữ liệu cũ chưa có dấu luồng. |
| 03 | Lần 1 thiếu điểm, lần 2 bị loại, hai ô chạy lại cùng ghi vào lần 3. Có lựa chọn bổ sung lần cũ còn hợp lệ. |
| 04 | Nhập tay sau mã LIS-57, kiểm tra thứ tự và trạng thái mới nhất ở bảng, cây và Westgard. |
| 05 | Lô chính và lô song song trùng mã. Thử cả hai thứ tự huỷ và đối chiếu mã điểm trong từng hồ sơ. |
| 06 | Điểm trước ngày bắt đầu bị chặn khi nhập, dữ liệu cũ ngoài giai đoạn không được dùng khi duyệt. Thử cả đổi ngày ngay lúc duyệt. |
| 07 | Lô chính và lô song song đã hết đều bị chặn tại cổng ghi. |
| 08 | Giữ chuột trên biểu đồ khi thêm kết quả ở mức khác. Thông tin nổi cũ phải đóng. |
| 09 | Đã đo nhưng mọi điểm đều bị loại. Khối dải báo số điểm bị loại và đã huỷ. |
| 10 | Đối chiếu lô và mã lần chạy ở hộp huỷ, kiểm tra cả mã điểm trong nhật ký. |
| 11 | Từ chối mức không nguyên, giá trị dạng mảng, logic hoặc không hữu hạn. |
| 12 | Kế thừa ghi chú, chặn ghi chú khác, hợp nhất bản cũ sau xác nhận, giữ bản nháp khi phiên khác đã sửa. |

Các ca mới nằm trong `entry-card-and-chart.test.mjs`, `lot-acceptance-parallel.test.mjs` và `entry-points-pagination.e2e.mjs`. Ca chấp nhận chuyển lô trong `entry-parallel-lot.test.mjs` dùng 10 ngày sau khi mở lô và bắt đầu chạy song song.

## Kết quả kiểm tra

- `npm test` đạt 1.517/1.517 ca. Kiểm tra kiểu, ESLint, đối chiếu lớp CSS và build đều đạt. Vite vẫn cảnh báo gói `real-api` lớn hơn 500 kB.
- Chạy 33 ca Electron thuộc 16 tệp. Lượt song song đạt 32/33. Ca hai máy trạm sửa Sigma đã kiểm tra đúng dữ liệu lưu và xử lý xung đột, sau đó thất bại ở bước kiểm tra console của máy chính vì `net::ERR_FILE_NOT_FOUND`. Chạy riêng ca này, chạy tuần tự cả tệp Sigma và chạy thêm với theo dõi yêu cầu tài nguyên đều đạt. Kiểm tra 119 tên tài nguyên có mã băm được tham chiếu trong bản build không thấy thiếu tệp. Chưa xác định được đường dẫn gây lỗi ở lượt đầu.
- Thử bổ sung với hai phiên cùng đọc trước khi ghi, đảo thứ tự M1 và M2 cho bốn dạng mã lần chạy, gồm mã LIS 120 ký tự. Cả 8 trường hợp ghép đúng lần, chặn ghi trùng và giữ thứ tự ở lịch sử, Westgard và phép so sánh của NCE. Đây là hai phiên mô phỏng trên cùng cơ sở dữ liệu.

## Sửa bổ sung sau khi kiểm tra độc lập

- Mục 04: mã LIS tuỳ ý (ví dụ `57` sau lần nhập tay, hoặc `Z1` rồi `A2`) có thể bị xếp trước lần đo sớm hơn và che lần hỏng. Nay xếp theo giờ đo `measuredAt`, kể cả khi nhận không theo thứ tự.
- Mục 05: mức nhập sau khi lập NCE bị mở thêm hồ sơ thứ hai cho cùng lần chạy. Nay dùng lại hồ sơ cũ theo nhóm lô và ghi thêm bằng chứng trước khi huỷ. Lô song song vẫn có hồ sơ riêng.
- Ô chọn lần chạy dùng đúng cỡ chữ chung của ô nhập.

Ca hồi quy nằm trong `lis-import-safety.test.mjs` và `entry-card-and-chart.test.mjs`.

## Giới hạn vận hành

- Lô có cờ đã hết chưa có thời điểm hết đáng tin cậy. Ứng dụng chặn cả nhập bù cho đến khi trạng thái lô được đối chiếu.
- Lần nhập tay sau mã LIS dùng số thứ tự nối sau mã gốc, ví dụ `LIS-57~QC1`. Chưa kết nối máy hoặc Gateway thật.
- Lần nhập tay không có giờ đo. Khi so với LIS, ứng dụng dùng giờ nhập, nên lần gõ muộn hơn giờ LIS đo được xếp sau LIS. Điểm LIS đã lưu trước bản sửa bổ sung giữ nguyên thứ tự cũ.
- Các bản ghi cũ có ghi chú khác nhau cần người dùng xác nhận nội dung chung. Không tự ghi đè hàng loạt hoặc sửa bản biên bản đã ký.
