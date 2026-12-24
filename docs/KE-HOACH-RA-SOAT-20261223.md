# Khắc phục sau rà soát QC Lab 1.1.9

Mã mục theo báo cáo 23/12/2026. Giữ nguyên dữ liệu gốc, các bản đã ký và các phép tính chuyên môn đã duyệt.

| Đợt | Mục | Tiêu chí nghiệm thu |
| --- | --- | --- |
| A | 01 | Gỡ đúng tập nhật ký đã xuất, chặn xác nhận cũ |
| B | 02, 03, 06, 07 | Hai phiên không ghi đè, thay bộ đo phải xác nhận lại |
| C | 04, 05, 08, 10 | Nhận dạng máy ổn định, kiểm tra trước khóa, lưu đủ việc tồn, đánh dấu thay đích |
| D | 09, 11, 12, 13, 14, 15, 16 | Nhãn và tệp rõ phạm vi, cảnh báo sai năm, đúng ngày và token, kiểm tra bố cục |
| E | Toàn bộ | Kiểm hồi quy, thẩm định, kiểu, lint, CSS, dựng ứng dụng và Electron trên hồ sơ tạm |

Đề xuất dài hạn như diễn tập khôi phục định kỳ tại đơn vị cần kế hoạch vận hành riêng. Không tác động cơ sở dữ liệu đang sử dụng trong quá trình kiểm thử.

## Kết quả ngày 24/12/2026

Đã hoàn thành năm đợt trong phạm vi mã nguồn và bản dựng thử. Xem [báo cáo nghiệm thu và ảnh đối chiếu](../output/khac-phuc-qc-lab-20261224/Ket-qua.html).

| Đợt | Kết quả xác minh |
| --- | --- |
| A | Đã thử chờ 30 giây, qua nửa đêm, ngày nhuận, bản cũ, CSV sai và CSV đúng trên hồ sơ tạm. |
| B | Chặn bản sửa cũ ở ba biểu mẫu. Đã thử giữ nháp khi hai phiên cùng sửa bộ đo và kiểm tra lại quyền sau đổi tên. |
| C | Bản ký mới giữ đủ dữ liệu từng máy và từng việc còn tồn. Bản cũ thiếu mã máy chỉ xuất toàn bộ. Khoá kỳ yêu cầu xem lại khi phát sinh việc. |
| D | Đã kiểm tra tên tệp, nhãn, lịch, sao lưu, kết xuất, 13 thẻ ở 8 kích thước và thêm 42 lượt đo thanh bên, thu phóng. |
| E | 1.162 ca tự động đạt. 162 ca Electron có kết quả đạt gần nhất qua các lượt, gồm 35 ca trên bản dựng cuối. 71 tình huống thẩm định đạt với 947 phép kiểm tra. TypeScript, lint, đối chiếu CSS và dựng ứng dụng đều đạt. |

## Đối chiếu từng mục

- **01 · Nhật ký hoạt động.** Cố định mốc và từng dòng ngay lúc xem trước. Đọc lại CSV đã lưu, so sánh từng byte rồi đối chiếu dữ liệu trong giao dịch. Chặn bản xem trước cũ hoặc bị dùng lại.
- **02 · So sánh hoá chất.** Kiểm tra phiên bản khi lưu thông tin và các cặp đo. Xếp các lượt lưu liên tiếp trên cùng biểu mẫu theo thứ tự. Khi có xung đột, giữ bản nháp và chặn in.
- **03 · Độ bao phủ mẫu.** Bỏ xác nhận khi đổi hoá chất, lô, đơn vị, loại mẫu hoặc bộ số đo. Ghi người thực hiện, thời điểm và phiên bản bộ đo qua nhật ký. Nhắc xác nhận lại trên giao diện.
- **04 · Biên bản tháng theo máy.** Bản ký mới giữ mã máy, tên và số sê-ri. Lọc theo mã, cho thấy tên lúc ký và máy chỉ còn trong bản ký. Bản cũ thiếu mã chỉ xuất toàn bộ.
- **05 · Khoá kỳ báo cáo.** Ràng buộc xác nhận với người thao tác, kỳ, ghi chú, số liệu, chữ ký và toàn bộ danh sách đang chờ. Nếu có thay đổi, hiển thị lại danh sách. Ghi đầy đủ các mục khi khoá.
- **06 · Người dùng.** Đối chiếu phiên bản người dùng trước khi lưu. Nút khoá và mở khoá chỉ gửi trạng thái. Giữ các giới hạn bảo vệ quyền quản trị.
- **07 · Cấu hình máy.** Chặn ghi từ biểu mẫu cũ khi máy đã được sửa. Lưu dấu vết trước và sau khi đổi tên, số sê-ri hoặc khoa.
- **08 · Đổi đích trong tháng.** Ghi rõ “Đã đổi đích” ở dòng chi tiết và trên PDF, Excel. Giữ công thức hiện hành, tính Dịch và Bias theo đích hợp lệ cuối của nhóm.
- **09 · Nhập QC & Biểu đồ.** Giữ kết luận riêng của điểm. Thêm nhãn “Lần bị loại” cho điểm thuộc lần chạy bị loại dù mức đó đạt hoặc cảnh báo.
- **10 · Hồ sơ NCE và việc tồn.** Lưu từng lần thiếu hồ sơ tại thời điểm ký. PDF và Excel bổ sung danh sách chi tiết khi vượt 5 lần. Không lấy dữ liệu mới để bù vào bản ký cũ.
- **11 · Tên PDF và Excel.** Nội kiểm ngày, Westgard, Six Sigma phân biệt theo máy và nhóm lô khi có. Tên tiếng Việt giữ ngày và phần mở rộng. Tên quá dài có mã phân biệt.
- **12 · Bố cục khung hẹp.** Westgard bố trí theo bề rộng khung. Khi cần, nhóm lô và nút xuất chuyển xuống hàng thứ hai. Thu gọn cột Người dùng và Nhật ký, giữ các nút thao tác.
- **13 · Viền và token CSS.** Dùng chung màu viền ô nhập #758993. Chế độ tăng tương phản giữ màu #6F818A.
- **14 · Lịch ngoại kiểm.** Nếu năm hạn nộp cách năm chương trình từ hai năm trở lên, hỏi lại trước khi lưu. Cho phép giữ ngày có chủ đích. Vẫn kiểm tra ngày và thứ tự ngày.
- **15 · Cài đặt và sao lưu.** Hiển thị ngày và giờ sao lưu theo múi giờ Việt Nam, năm đủ bốn chữ số. Có thông báo riêng nếu thiếu hoặc sai thời điểm.
- **16 · Hồi quy giao diện.** Cập nhật phép đo cho hai nút Excel, hai nhóm điều khiển của Báo cáo và chiều cao hàng theo chuẩn chung. Kiểm tra cả khi thay giá trị token.

## Giới hạn

- Giữ cách tính thống kê hiện hành khi thay đích. Chỉ tách theo các giai đoạn nếu có quyết định chuyên môn riêng.
- Không tái tạo nội dung chưa lưu của bản ký cũ. Với bản ký thiếu mã máy, dùng bản tất cả máy.
- Phạm vi đợt này là mã nguồn và bản dựng thử. Chưa phát hành bộ cài hay nâng phiên bản. Khi triển khai LAN cần cập nhật đồng bộ máy chủ và máy trạm.
