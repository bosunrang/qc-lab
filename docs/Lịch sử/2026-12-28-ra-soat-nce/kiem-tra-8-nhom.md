# Khắc phục sự cố · Kiểm tra lại 8 nhóm vấn đề

Ngày 28/12/2026. Kiểm thử trên SQLite tạm và hồ sơ người dùng riêng của Electron. Các tình huống bên dưới thuộc phạm vi phần mềm QC Lab. Việc phê duyệt quy trình tại đơn vị cần đối chiếu SOP thực tế.

## Kết quả rà soát theo bảy bước

| Bước | Nội dung đã kiểm tra | Kết quả và giới hạn |
| --- | --- | --- |
| 1. Ghi nhận sự cố | Lập từ hàng chờ hoặc lập tay, ngày hồi cứu, quyền ghi, phiên bản hồ sơ, chọn máy, lô và xét nghiệm | Hoá chất và hiệu chuẩn lưu được nhiều xét nghiệm cùng máy. Đã kiểm tra phụ lục báo cáo và chặn đổi đơn vị của xét nghiệm phụ đã liên kết. |
| 2. Kiểm tra nhanh | Thiếu bằng chứng, sửa bất thường sau khi ký, phân loại nguyên nhân ngoại kiểm | Ngoại kiểm lập tay dùng cùng điều kiện phân loại nguyên nhân với ngoại kiểm có liên kết. Vẫn giữ danh sách kiểm tra riêng của từng loại hồ sơ. |
| 3. Xác minh kỹ thuật | Nhập dự thảo, đối chiếu nguồn số liệu, tình huống 2-2s chỉ có một điểm mỗi mức, lô mới thiếu Bias, thay đổi điểm sau khi ký | Đã kiểm tra việc giữ nháp và kiểm tra lại căn cứ khi nộp hoặc duyệt. Bước riêng của IQC không áp dụng cho ngoại kiểm. |
| 4. Ảnh hưởng bệnh nhân | Đối chiếu kết luận với loại sự cố, số đã rà soát, số đang giữ, hướng xử lý, sửa báo cáo | Với kết luận chưa trả kết quả, không chấp nhận bỏ trống số đã rà soát. Ngoài IQC, nếu đã dừng/giữ thì phải khai số đang giữ. Dù đã rà soát 0 kết quả, nếu còn mẫu thì vẫn cần hướng xử lý. |
| 5. Cho hoạt động trở lại | Lần QC bị loại, thiếu mức, chọn mốc cũ, thay đổi bằng chứng ở máy khác, QC cùng ngày sửa | Chặn nếu một xét nghiệm trong phạm vi chưa đạt điều kiện. Thiết bị cần giờ hoàn tất sửa và giờ đo theo nhật ký nếu cùng ngày. Đổi bằng chứng đã ký buộc đối chiếu lại. Không tự giải phóng kết quả bệnh nhân. |
| 6. Điều tra và CAPA | Tái diễn, phân tầng, người nhận hành động, ngày hẹn và dữ liệu theo dõi | Nhận diện thêm các nguồn ngoài IQC. Kiểm tra cả trường hợp khác lô, khác nguồn, ngoài cửa sổ, hồ sơ đã huỷ. Bộ lọc Của tôi tính cả người có việc chưa hoàn thành. |
| 7. Phê duyệt và lịch sử | Tách người thực hiện và người duyệt, bàn giao, huỷ, thay đổi dữ liệu sau khi nộp, lỗi ghi nhật ký | Đã kiểm tra việc ngăn đóng khi dữ liệu QC trong kỳ đã đổi, giữ lịch sử quyết định và hoàn tác giao dịch khi ghi nhật ký thất bại. |

## Bốn quyết định cần đối chiếu SOP trước khi áp dụng

1. **Phạm vi và miễn QC.** Khi có xét nghiệm bị ảnh hưởng, đối chiếu QC cho từng xét nghiệm. Trường hợp miễn yêu cầu ghi mã SOP và căn cứ. Ứng dụng kiểm tra có lời giải trình, người có thẩm quyền kiểm tra tính đúng đắn của nội dung. Một hồ sơ hoá chất hoặc hiệu chuẩn hiện áp dụng cho một máy.
2. **Giờ đo thiết bị.** Dữ liệu điểm QC có ngày và thứ tự nhập. Người xác nhận đối chiếu giờ đo với nhật ký. Hệ thống kiểm tra thứ tự đến phút, vì vậy giờ trùng phút chưa chứng minh QC chạy sau xử lý.
3. **Hiệu lực CAPA.** Tính các lần QC đủ mức từ ngày sau hành động hoàn thành cuối cùng đến hết ngày đánh giá. Không tự suy thời lượng bắt buộc từ câu mô tả tiêu chí. Nếu đánh giá sớm, thiếu lần đủ mức hoặc có lần bị loại, cần giải trình riêng. Nếu chưa có căn cứ thì tiếp tục theo dõi. Ngoại kiểm lập tay không thể tự đối chiếu báo cáo đợt kế tiếp.
4. **Tái diễn.** Đối chiếu hồ sơ cùng nguồn trong cửa sổ đã cấu hình. Có phạm vi chung và cùng mô tả đã chuẩn hoá hoặc cùng nhóm nguyên nhân mới tự nhận diện, trừ trường hợp lô hoặc nhóm nguyên nhân mâu thuẫn. Trùng phạm vi nhưng chưa đủ căn cứ chỉ tạo gợi ý. Cần đối chiếu thực tế nếu tên lô trùng, mô tả viết khác hoặc nhiều sự cố dùng chung một nhóm nguyên nhân.

## Kiểm thử sau sửa

| Phép kiểm tra | Kết quả |
| --- | --- |
| `npm test` toàn ứng dụng | 1.487/1.487 đạt, không bỏ qua ca nào |
| Electron riêng thẻ Khắc phục sự cố, chạy tuần tự 11 tệp `nce*.e2e.mjs` | 27/27 đạt trong cùng một lượt, không bỏ qua ca nào |
| `npm run typecheck`, `npm run lint`, `npm run app:css-parity`, `git diff --check` | Đạt |
| `npm run build` | Thành công. Vite cảnh báo gói real-api khoảng 541 kB sau khi thu gọn |

Ở lượt Electron trước, một ca vượt thời gian chờ và một ca chưa tìm thấy nút mở hồ sơ. Cả hai đạt khi thử riêng và trong lượt chạy tuần tự cuối cùng. Chưa xác định chắc chắn nguyên nhân của hai lần chờ này. Kiểm thử không kết nối máy xét nghiệm thực tế.

## Tệp kiểm chứng

- [Các ca hồi quy qua handler](../../../app/tests/nce-audit-approval.test.mjs) và [kiểm tra mốc xác minh](../../../app/tests/nce-final-release.test.mjs).
- [Ngoại kiểm có liên kết](../../../app/tests/eqa-corrective.test.mjs) và [hoàn tác giao dịch](../../../app/tests/write-atomicity.test.mjs).
- [Thao tác trên Electron](../../../app/e2e/nce-audit.e2e.mjs) và [quy trình đến phê duyệt](../../../app/e2e/nce-flow.e2e.mjs).
