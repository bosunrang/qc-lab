# Mô phỏng phòng xét nghiệm ngày 25/12/2026

**Cập nhật sau khi sửa** — [Kết quả kiểm tra lại 7 lỗi và bằng chứng](sau-sua/README.md). Nội dung bên dưới ghi nhận tình trạng trước khi sửa.

[Mở hồ sơ mẫu trên cổng 5174](http://127.0.0.1:5174/?demo=lab#/dashboard) · [Biên bản PDF](minh-chung/bien-ban-thang-11.pdf) · [Bảng tính xuất từ ứng dụng](minh-chung/bien-ban-thang-11.xlsx)

Lần đầu truy cập, ứng dụng nạp bộ dữ liệu vào vùng lưu riêng của trình duyệt và đăng nhập quản trị. Khi cần xác thực hoặc đăng nhập lại, dùng `admin`, `ktv` hoặc `xem` với mật khẩu mẫu `Mau-QC-2611`. Hồ sơ có nhãn **QC Lab · Mẫu**. Dùng cùng địa chỉ 127.0.0.1 và cùng trình duyệt để giữ thay đổi. Đường dẫn gốc trên cổng 5174 vẫn dùng hồ sơ cũ. Bộ mẫu chỉ được nạp ở chế độ phát triển của Vite, không có trong gói Electron.

Chọn tháng **11/2026** để xem biên bản đã ký, Sigma và vụ Glucose ngày **18/11**. Tháng **12/2026** còn mở để thử nhập, với một cảnh báo Urea mức 2 ngày 25/12. Tất cả tên người, mã máy, lô, TEa, số liệu QC và báo cáo ngoại kiểm đều là giả lập. Không dùng bộ này làm tiêu chuẩn chuyên môn.

## Kết luận

Đã đi hết quy trình chuẩn của hai máy, tám xét nghiệm, hai mức và ba vai trò. Bảy tình huống dưới đây cần xử lý. Bốn tình huống đầu có thể đổi kết luận hoặc làm các thẻ báo trạng thái trái nhau. Chưa khắc phục các lỗi nghiệp vụ trong lần kiểm tra này.

| Ưu tiên | Tái hiện và tác động | Đề xuất và bằng chứng |
|---|---|---|
| Cao · 1 | Potassium có Mean 3,70 và SD 0,15. Khi sửa giới hạn dưới sang 3,39 rồi nhập lại 3,40, giữ giới hạn trên 4,00 và lưu, bốn số hiển thị y cũ. SD lưu thành `0.15000000000000002`, Z của 3,40 thành `-2.0000000000000013`. Lần đầu phát 1-2s, lần kế tiếp phát 2-2s và loại cả lần chạy dù mức 2 đúng Mean. Phát sinh việc khắc phục và cả hai mức Sigma mất kiểm soát. | Thống nhất cách tính biên khi nhập Mean/SD và khi nhập hai giới hạn. Thử cả biên dương và âm, tại biên và ngay ngoài biên. [Dữ liệu đối chứng từ giao diện](nhap-va-cau-hinh.json) |
| Cao · 2 | Trong bảng so sánh 20 cặp, đang sửa cặp số 1 thì một lượt ghi khác sửa cặp 13. Dù còn báo xung đột, người dùng vẫn đánh dấu xác nhận bao phủ. Bản đang thấy có Bias 4,973%, bản được xác nhận có Bias 0,537% và đạt sàng lọc với ngưỡng 3%. | Chặn xác nhận khi có nháp chưa lưu hoặc xung đột. Kiểm tra phiên bản cả bảng lúc ghi. [Xung đột](minh-chung/so-sanh-xung-dot.png) · [Sau khi tải lại](minh-chung/so-sanh-sau-tai-lai.png) |
| Cao · 3 | Nhập lại chính PDF ngoại kiểm đợt 10 trên AU480-A, chỉ đổi mã mẫu 10-01 thành 10-02. Màn hình lại báo bổ sung máy mới. Hai chữ ký hiện hành chuyển vào lịch sử. Khi lấy và áp dụng Bias lại, số mẫu tăng từ 3 lên 4, Bias từ 1% xuống 0,5% và Sigma từ 4,424 lên 4,670 trong ca này. Bản Sigma cũ vẫn giữ nguyên trước khi áp dụng lại. | Đối chiếu tệp, mã báo cáo, máy và đợt trước khi bổ sung, yêu cầu xử lý trùng và cảnh báo việc phải ký lại. [Số liệu trước và sau](eqa-trung.json) · [Hộp thoại](minh-chung/eqa-trung-xem-truoc.png) · [Bias](minh-chung/eqa-trung-bias.png) |
| Cao · 4 | Một lần Glucose bị loại khi mới có mức 1. Sau khi chạy lại đủ hai mức và duyệt đóng hồ sơ, bổ sung mức 2 bằng 15 vào lần cũ. Điểm vẫn bị loại theo lần. Sigma mức 2 báo mất kiểm soát với 1 điểm chưa xử lý, nhưng hàng chờ và biên bản trống, tạo bổ sung bị chặn bởi `run-has-record`. Ca đối chứng nhập 17,1 có hàng chờ và cho lập hồ sơ. | Đối chiếu toàn bộ mức bị loại theo lần khi nhập muộn. Yêu cầu rà soát bổ sung hoặc chặn trước khi ghi nếu không thể xử lý tiếp. [Hai ca đối chứng](nce-muc-muon.json) |
| Vừa · 5 | PDF phát hành ngày 23/10/2026. Ứng dụng cho ký và giữ phiếu hiện hành với ngày nhận 06/10 và ngày truyền đạt 20/09, trước cả khi nhận. | Kiểm tra trật tự ngày trên giao diện và tại nơi ghi chữ ký. [Ngày trên PDF](minh-chung/eqa-pdf.png) · [Ngày đã ký](minh-chung/eqa-ngay.png) |
| Vừa · 6 | Lập lịch ngoại kiểm đúng tên chương trình, đợt và máy nhưng bỏ trống đơn vị tổ chức. Sau nhập PDF, có hai chương trình cùng tên, lịch cũ vẫn quá hạn. Điền đúng đơn vị thì lịch liên kết và có báo cáo. | Cảnh báo ứng viên trùng và cho chọn chương trình trước khi tạo mới. Cần đối chiếu nếu có nhiều tổ chức cùng tên chương trình. [Hai hồ sơ](eqa-lich-ngay.json) · [Bỏ trống](minh-chung/eqa-lich-trong.png) · [Khớp](minh-chung/eqa-lich-khop.png) |
| Vừa · 7 | Xoá dòng cuối cùng có cặp 5,36 và 5,42. Giao diện không còn dòng, dữ liệu vẫn lưu cặp cũ. Bấm Thử lưu lại vẫn lỗi. Thêm mẫu để lưu một dòng trống giúp thoát trạng thái lỗi. | Thống nhất cách biểu diễn bảng rỗng và xác nhận đã lưu trước khi rời màn hình. [Ảnh lỗi](minh-chung/so-sanh-xoa-dong-cuoi.png) · [Dữ liệu đối chiếu](ket-qua.json) |

## Phạm vi và kết quả trên 13 thẻ

Dữ liệu giả lập sử dụng dãy dao động định trước quanh Mean và các điểm vượt ngưỡng có chủ đích. Tháng 11 có 480 điểm theo lịch, hai điểm chạy lại và một điểm nhập nhầm đã huỷ có lưu dấu vết. Trong 482 điểm còn hiệu lực, 480 điểm dùng để tính thống kê. Tháng 12 có thêm 400 điểm từ ngày 1 đến 25. Tổng cộng 883 bản ghi bao gồm điểm đã huỷ.

| Thẻ và ảnh minh chứng | Đã kiểm tra |
|---|---|
| [Tổng quan](minh-chung/the-dash.png) | Hai máy, đủ mức cho 8 xét nghiệm. Ngày 25/12 có 15 điểm đạt và 1 cảnh báo. Khi chạy lại thiếu mức 2 ở ca Glucose, không bỏ cảnh báo của mức 2 cũ. |
| [Nhập QC & Biểu đồ](minh-chung/the-entry.png) | Nhập theo ngày và lần, từ chối trùng, huỷ nhầm và nhập lại, kiểm tra biểu đồ hai mức. Máy ngừng bị chặn cả nhập lùi ngày, bật lại nhập được. |
| [Phân tích Westgard](minh-chung/the-westgard.png) | Urea cảnh báo đơn lẻ vẫn được tính. Glucose 5,8 ở mức 1 lệch 4 SD, loại cả lần gồm mức 2 bằng 15. Lần chạy lại bằng 5 và 15 được tính. Có lỗi biên ở ca 1. |
| [Six Sigma & Sai số](minh-chung/sigma-hai-muc.png) | Glucose mỗi mức có 30 điểm dùng thống kê. TEa giả lập 10%, Bias 1%. Tính độc lập CV lần lượt 3,1044% và 2,5936%, Sigma 2,8991 và 3,4700. Có rủi ro ở ca 1, 3 và 4. |
| [Kho vật tư & hoá chất](minh-chung/kho-ton-theo-lo.png) | 10 phiếu, từ chối 8 thao tác không hợp lệ, kiểm kê ngày 30/11, kiểm tra hạn dùng, xuất huỷ và chống ghi trùng. Số dư lần lượt 0 hộp GLU-R-1026, 6 hộp GLU-R-1126 và 780 đầu côn. |
| [So sánh hoá chất](minh-chung/so-sanh-ket-luan.png) | So sánh hai lô Glucose với 24 cặp. Sau sửa một ô, xác nhận cũ mất hiệu lực. Xác nhận lại cho Bias 0,329384% khớp phép tính riêng. Thử thêm ca 2 và 7. |
| [Phân tích ngoại kiểm](minh-chung/ngoai-kiem-ky.png) | Ba lịch, ba PDF giả lập từ tháng 9 đến tháng 11, sáu chữ ký. Bias từng đợt +2%, −1%, +2%. Lấy Bias sang Sigma. Có ca 3, 5 và 6. |
| [Khắc phục sự cố](minh-chung/nce-da-dong.png) | Tạo từ lần bị loại, rà soát 6 kết quả giả lập, chạy lại, đánh giá ảnh hưởng, nộp duyệt và đóng độc lập. Chặn tự duyệt và đóng khi thiếu mức. Có ca nhập muộn số 4. |
| [Báo cáo & Biểu mẫu](minh-chung/bao-cao-ky.png) | Kiểm tra độc lập số điểm, Mean, SD mẫu và CV của 16 dãy. Từ chối ký bản cũ, ký đúng dữ liệu hiện hành, xuất Excel và PDF, khoá tháng 11. Thử ghi và huỷ điểm trong tháng đã khoá đều bị chặn. |
| [Cấu hình chung](minh-chung/the-manage.png) | AU480-A và EasyLyte-B, hai panel, hai nhóm lô, bốn lô, tám xét nghiệm, 16 dải Mean/SD. Xác thực bằng Enter, bỏ trống không ghi. Có ca 1. |
| [Người dùng](minh-chung/the-users.png) | Tạo ba vai trò, buộc đổi mật khẩu lần đầu cho tài khoản mới, chặn người xem ghi QC và kỹ thuật viên tạo máy. Kiểm tra quyền duyệt khắc phục. |
| [Nhật ký hoạt động](minh-chung/the-audit.png) | Chuỗi 1.014 dòng trước sao lưu và 1.018 dòng sau phục hồi đều hợp lệ, không có dòng thiếu mã băm. |
| [Cài đặt & Kết nối](minh-chung/the-settings.png) | Dùng Gateway HTTP và SQLite trên máy cục bộ. Nhận hai mức, tách bản tin sai đơn vị, nhận lại không tạo điểm trùng. Sao lưu và phục hồi vào hồ sơ Electron thứ hai, kiểm lại kỳ, bản ký và nhật ký. |

## Bằng chứng và cách chạy lại

- [Kết quả Electron dùng để tạo bộ mẫu](ket-qua.json) và [kịch bản liên thẻ](phong-xet-nghiem.mjs) dùng môi trường mới, thao tác qua giao diện kết hợp API công khai của ứng dụng. Dữ liệu hàng loạt đi qua IPC. Tệp PDF và Excel được xuất từ giao diện. Lượt ghi cạnh tranh dùng IPC trong cùng ứng dụng.
- [Lượt kiểm tra lại trên Electron](kiem-tra-lai.json) chờ tải xong từng thẻ, chọn Urea để kiểm tra biểu đồ, rồi sao lưu và khôi phục vào hồ sơ thứ hai. Ảnh theo từng thẻ trong bảng lấy từ Chrome trên bộ mẫu. Ảnh quy trình ký, kho, so sánh và khắc phục lấy trong lúc chạy Electron.
- [Kết quả Chrome](trinh-duyet.json) dùng trình duyệt tạm trên cổng 5174. Đã đăng nhập cả ba tài khoản và kiểm tra số thẻ hiển thị theo quyền, lần lượt là 13, 9 và 8. Hai hồ sơ có cùng tên đăng nhập nhưng mã người dùng, phiên và SQLite riêng. Đã thêm điểm, tải lại, chuyển hồ sơ, đăng xuất và đăng nhập lại.
- Kiểm thử tự động có 1.304 ca đạt. Kiểm tra kiểu, lint và build đạt. Các ca biên được ghi riêng trong thư mục này, chưa được chuyển thành kiểm thử hồi quy chính thức.
- Chưa dùng máy xét nghiệm vật lý, LIS bên ngoài, hai máy trạm vật lý, Firebase hoặc bộ cài phát hành. Kết quả chỉ áp dụng cho các tình huống đã chạy. Các ca lỗi độc lập không được dùng để tính kết luận của biên bản tháng 11 trong bộ mẫu.

Chạy từ thư mục gốc sau khi dựng ứng dụng. Kịch bản chính cần cổng Gateway 8787 trống. Bộ dữ liệu cố định theo ngày mô phỏng 25/12/2026. Khi chạy ở ngày khác cần đối chiếu lại các kiểm tra phụ thuộc ngày làm việc, hạn dùng và tháng.

```powershell
npm run build
node "docs/Lịch sử/2026-12-25-mo-phong/phong-xet-nghiem.mjs"
node "docs/Lịch sử/2026-12-25-mo-phong/nhap-va-cau-hinh.mjs"
node "docs/Lịch sử/2026-12-25-mo-phong/ngoai-kiem.mjs"
```

Cách chạy hai ca nhập muộn nằm trong [nce-muc-muon.json](nce-muc-muon.json). Với cổng 5174 đang hoạt động, chạy `node "docs/Lịch sử/2026-12-25-mo-phong/thu-trinh-duyet.mjs"` để kiểm tra lại bộ mẫu trên Chrome. Tuỳ chọn `--xuat-mau` của kịch bản chính tạo lại tệp mẫu từ bản sao lưu mô phỏng vừa kiểm tra, không thay đổi hồ sơ đã mở trong trình duyệt.
