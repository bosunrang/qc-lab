# Kết quả kiểm tra lại 7 lỗi ngày 25/12/2026

[Hồ sơ mẫu trên cổng 5174](http://127.0.0.1:5174/?demo=lab#/dashboard) · [Bằng chứng trước khi sửa](../README.md)

> Tình huống 3 và 5 đã đổi quy tắc sau lần kiểm tra này: đổi mã mẫu nay là sửa mã có lý do, và ngày tạo tệp PDF chỉ còn hỏi lại, không chặn ký. Quy tắc hiện hành nằm ở [APP-PLAN](../../../APP-PLAN.md).

## Kết quả từng tình huống

| Tình huống | Kết quả sau sửa | Bằng chứng |
|---|---|---|
| 1. Potassium tại ±2 SD | Từ hai giới hạn 3,40 và 4,00 suy ra Mean 3,70 và SD 0,15. Giá trị 3,40 cho Z bằng −2. Lặp lại vẫn đạt, không sinh hồ sơ khắc phục, cả hai mức không còn điểm chưa xử lý. | [Biểu đồ, Westgard và Sigma](nhap-va-cau-hinh.json) |
| 2. Mức QC nhập muộn | Mức 2 bằng 15 thuộc lần bị loại do mức 1 xuất hiện ở hàng chờ và biên bản. Lập được hồ sơ bổ sung, có liên kết với hồ sơ cũ. Sau duyệt độc lập, hai mức cùng có 30 điểm đủ điều kiện, mỗi mức loại đúng 1 điểm. Ca mức 2 tự vi phạm vẫn xử lý được. | [Ảnh hàng chờ](nce-muc-muon-15.png) · [Mức 2 bằng 15](ket-qua-15.json) · [Mức 2 bằng 17,1](ket-qua-17.1.json) |
| 3. Đổi mã mẫu rồi nhập lại cùng PDF | Xem trước và ghi đều chặn bản trùng trên cùng máy, cùng đợt. Vẫn còn hai chữ ký hiện hành. Lấy lại Bias vẫn có 3 mẫu, Bias 1% và Sigma 4,4244 ở bộ thử này. Các mẫu thật cùng trong một lần nhập PDF vẫn được giữ. | [Cảnh báo](minh-chung/eqa-trung-xem-truoc.png) · [Trước và sau khi áp dụng Bias](eqa-trung.json) |
| 4. Lịch không ghi đơn vị tổ chức | Khi xác định được một chương trình phù hợp, ứng dụng bổ sung thông tin còn thiếu và gắn đúng lịch. Cả hai hồ sơ thử đều có một chương trình và trạng thái đã có báo cáo. Nếu có nhiều ứng viên, ứng dụng yêu cầu đối chiếu. | [Lịch đã liên kết](minh-chung/eqa-lich-trong.png) · [Đối chứng](eqa-lich-ngay.json) |
| 5. Trình tự ngày trên phiếu | Từ chối ký khi nhận ngày 06/10 trước phát hành ngày 23/10 và khi truyền đạt ngày 20/09 trước ngày nhận. Ký thành công khi nhận ngày 23/10 và truyền đạt ngày 24/10. Khi chọn nhiều máy hoặc mẫu, lấy ngày phát hành muộn nhất trong phạm vi ký. | [Phiếu](minh-chung/eqa-ngay.png) · [Kết quả đối chiếu](eqa-lich-ngay.json) |
| 6. Xác nhận độ bao phủ khi có xung đột | Chặn xác nhận khi còn nháp, đang lưu hay có xung đột. Sau khi bỏ nháp và tải lại, người dùng được đối chiếu số liệu mới rồi xác nhận. | [Chặn xác nhận](so-sanh-chan-xung-dot.png) · [Sau khi tải lại](so-sanh-xac-nhan-sau-tai-lai.png) |
| 7. Xoá dòng mẫu cuối | Xoá cặp 5,36 và 5,42 để lại đúng một dòng trống trên giao diện và trong SQLite. Không còn lỗi thử lưu lại. | [Ảnh sau xoá](so-sanh-da-xoa-dong-cuoi.png) · [Kết quả kiểm tra](so-sanh.json) |

## Đối chứng số học và dữ liệu đã lưu

- Bộ thử độc lập dùng 43 Mean từ 1,00 đến 5,20, bước 0,10 và 50 SD từ 0,01 đến 0,50, bước 0,01. Thử cả hai phía cho 4.300 điểm biên. Trước sửa có 939 cảnh báo sai khi nhập hai giới hạn. Sau sửa có 0 cảnh báo sai khi nhập theo từng cách và khi đọc dải lưu bằng phép tính cũ. Các điểm cách biên 0,0000000001 về phía trong hoặc ngoài vẫn được phân biệt. [Kiểm thử tính toán](../../../../app/tests/westgard-decimal.test.mjs)
- Không làm tròn Z theo số chữ số hiển thị. Đối với điểm cũ, chỉ nhận diện biên từ dải nhập tay khi khôi phục đúng cả Mean lẫn SD theo phép tính cũ và điểm trùng chính xác biên tính theo hệ thập phân. Không cập nhật các hàng QC đã lưu.
- Nếu cùng PDF từng được nhập dưới nhiều mã ở các lượt khác nhau, khi lấy lại Bias, ứng dụng nhận diện bản lặp theo dấu vết tệp, đợt, máy, xét nghiệm, kết quả và giá trị ấn định. Lý do loại hiển thị để đối chiếu. Không thể nhận diện theo cách này nếu dữ liệu cũ thiếu mã băm tệp. Các kỳ Sigma đã lưu và báo cáo đã ký giữ nguyên. [Kiểm thử dữ liệu cũ](../../../../app/tests/sigma-eqa-bias.test.mjs)

## Phạm vi kiểm tra

- `npm test` đạt 1.318/1.318 ca, thêm 14 ca so với lần chạy trước. Kiểm tra kiểu, ESLint và bản dựng Electron đều đạt.
- [Quy trình 13 thẻ trên Electron](lien-the.json) đi qua cấu hình, phân quyền, nhập QC, Gateway LIS cục bộ, khắc phục, kho, so sánh, ngoại kiểm, Sigma và ký biên bản tháng. Đã đối chiếu 480 điểm dùng thống kê trong 482 điểm còn hiệu lực tháng 11, xuất Excel và PDF, khoá kỳ và phục hồi 883 bản ghi QC trên hồ sơ thứ hai. Chữ ký và chuỗi nhật ký đều hợp lệ.
- [Chrome trên cổng 5174](trinh-duyet.json) đã mở 13 thẻ bằng quản trị viên, kiểm tra kỹ thuật viên thấy 9 thẻ và người chỉ xem thấy 8 thẻ. Đã xác nhận lưu thay đổi qua tải lại và tách phiên của hồ sơ mẫu.
- Các ca Electron cho nhập PDF, lịch, ký báo cáo và dùng Bias đạt 8/8. Có một lượt kiểm thử đọc nháp quá sớm khi chuyển đợt. Bài thử đã được sửa để đợi đúng số đợt trên bản xem trước rồi mới kiểm tra nội dung ô nhận xét. Các kiểm tra so sánh có cả ghi cạnh tranh, ngắt kết nối và trạm LAN giả lập.

Các lượt chạy dùng hồ sơ tạm. Không sửa hồ sơ thật, không thay bộ dữ liệu mẫu trên cổng 5174. Kết quả áp dụng cho những ca mô phỏng đã chạy, không bao gồm thiết bị xét nghiệm vật lý, LIS bên ngoài hoặc Firebase.
