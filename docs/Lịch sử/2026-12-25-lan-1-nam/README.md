# Sáu máy trạm cùng vận hành QC Lab trên dữ liệu một năm

## Bản xem thử trên trình duyệt

Đã gỡ bộ dữ liệu một năm khỏi bản xem thử. Khi mở [trang gốc cổng 5174](http://127.0.0.1:5174/), trình duyệt dọn riêng kho và phiên của mẫu năm, giữ nguyên dữ liệu gốc và [mẫu tháng 11](http://127.0.0.1:5174/?demo=lab#/dashboard). [Kịch bản kiểm tra trên Chrome](thu-5174.mjs) dùng hồ sơ tạm.

Sau khi sửa nhãn kết nối, máy chính và sáu máy trạm đều hiển thị đúng cổng 59456. Các số liệu và ảnh bên dưới lưu kết quả của lượt kiểm thử ban đầu.

## Bối cảnh lượt kiểm thử ban đầu

Bản thử dùng mã nguồn `092f2db2`. Máy chính chạy Electron và SQLite. Sáu phiên Chromium có phiên đăng nhập và kho cookie riêng kết nối tới máy chính qua HTTPS trên địa chỉ vòng lặp. Năm người nhập liệu và một người chỉ xem cùng làm việc, quản trị viên thao tác trực tiếp trên máy chính.

## Kết luận

Đã mở và đọc dữ liệu trên 13/13 thẻ ở máy chính. Các phép thử giao dịch và đối soát đều đạt. Phát hiện **một lỗi thông tin kết nối** trên giao diện. Không ghi nhận mất, ghi trùng, ghi đè kết quả hay sai số thống kê vượt dung sai ở các tình huống đã thử.

### Thanh bên hiển thị sai cổng và vai trò kết nối

**Mức ảnh hưởng thấp.** Máy chủ thử chạy HTTPS ở cổng **58431**. Sáu phiên máy trạm đều truy cập đúng cổng này. Cả bảy cửa sổ lại ghi “Máy chủ cục bộ” và “Cổng 3200”. Người đọc có thể dùng sai cổng khi hướng dẫn kết nối hoặc nhầm trạm đang mở là máy chủ. Không thấy ảnh hưởng đến bản ghi hay định tuyến yêu cầu.

- [Ảnh máy chính](the-dash.png) · [Ảnh máy trạm 1](may-tram.png) · [Số đo và nhãn thực tế trong giaoDien.connection](ket-qua.json)
- [AppShell.tsx, dòng 76 và 140–145](../../../app/renderer/components/AppShell.tsx#L76) cố định nhãn. [index.ts, dòng 51 và 422](../../../app/main/index.ts#L51) cho phép máy chủ dùng cổng khác qua `QCLAB_LAN_PORT`.
- Nên lấy cổng đang lắng nghe từ máy chính, hiện “Máy trạm” cùng đích kết nối ở phiên HTTPS và phân biệt chế độ xem thử. Cổng 5174 dùng cho bản xem thử, độc lập với cổng HTTPS này. Chưa sửa mã ứng dụng trong đợt kiểm tra.
- Trường `failed` trong JSON chỉ liệt kê các khối bị ngắt do lỗi kiểm thử. Sai lệch nhãn được đo riêng ở `giaoDien.connection.mismatch`, giá trị là 7.

## Cách đọc kết quả

- Dữ liệu giả lập từ 25/12/2025 đến 24/12/2026 gồm 365 ngày. Ca kiểm thử trực tiếp ngày 25/12/2026 được tính riêng. Hai tháng 12 ở hai đầu kỳ đều thiếu một phần tháng.
- 4 máy xét nghiệm, 25 xét nghiệm, 2 hoặc 3 mức, 4 panel. Glucose chạy một lần mỗi ngày, 24 xét nghiệm còn lại chạy hai lần. Có hai giai đoạn lô QC cho 3 máy, đổi vào 26/06/2026.
- Lịch sử gồm 40.150 điểm còn hiệu lực và 77 điểm hủy, nạp trực tiếp vào SQLite của hồ sơ trống. Danh mục mở rộng và lịch sử chuyển lô dùng dữ liệu dựng sẵn. Các thao tác trực tiếp đi qua chức năng ứng dụng, gồm IPC trên máy chính và API HTTPS trên máy trạm. Không có 40.227 lượt nhập tay hay nhật ký tương ứng cho dữ liệu nạp sẵn.
- Mỗi phép thử ghi đồng thời gửi yêu cầu từ nhiều phiên trong cùng một đợt. Không giả định mọi lệnh đến máy chủ trong cùng một mili giây. Kết quả phản ánh xử lý của ứng dụng trên một máy tính. Chưa đo nhiễu, mất gói, đứt mạng vật lý, độ trễ qua Wi-Fi, mất điện hoặc độ bền sau một năm chạy liên tục.
- Các mẫu ngoại kiểm, số đo, đích, TEa và hồ sơ sự cố đều là dữ liệu giả. Không có kết nối đến thiết bị xét nghiệm, LIS, dịch vụ đám mây hay dữ liệu bệnh nhân thật.

## Ghi đồng thời và phân quyền

| Tình huống | Kết quả kiểm tra |
|---|---|
| 9 đợt cùng nhập một ô, số đo khác nhau | Mỗi đợt đúng một người ghi được. Chặn 36 lượt trùng và 9 lượt của người chỉ xem. Giá trị và người nhập khớp với bên được chấp nhận. |
| 1 đợt cùng hủy một điểm rồi nhập lại | 1 lần hủy, 4 lần bị báo đã hủy, 1 lần bị chặn vì quyền. Điểm bị hủy vẫn tồn tại. |
| 11 đợt ghi riêng từng ô, đồng thời đọc báo cáo và biểu đồ | Ghi được 52 ô. Cộng với 8 kết quả còn hiệu lực của các đợt cùng ô, cả 6 trạm đọc đúng 60 kết quả theo máy, mức, lần chạy và Z. Mỗi trạm nhận 62 sự kiện cập nhật. |
| Máy ngừng, lệnh sửa cấu hình cũ | 5/5 kỹ thuật viên bị chặn nhập vào máy ngừng. Từ chối thay đổi từ phiên cũ. Cả 6 trạm thấy máy hoạt động lại. |
| Khóa tài khoản đang đăng nhập | Phiên thứ 5 không ghi được và trở về màn đăng nhập. 5 trạm còn lại đọc thành công. Sau khi được mở lại, tài khoản đăng nhập được. |
| Quyền quản trị | Từ chối cả 6 lệnh quản trị thử qua LAN, gồm sửa máy, sửa phòng, đọc hoặc sửa người dùng và khóa kỳ. |
| NCE | 5 người cùng lập, 5 người cùng cập nhật, 2 lệnh duyệt. Mỗi đợt chỉ nhận một lệnh. 5 người có quyền cùng thấy trạng thái đóng. |
| Kho | 12 lần gửi lại cùng mã lệnh không tạo thêm phiếu. Chặn 48 lần ghi từ phiên cũ và 12 lần vượt tồn. |
| So sánh hóa chất | Chặn 48 lần sửa bảng cũ và 12 xác nhận độ bao phủ trên phiên cũ. Kiểm tra giao diện giữ nháp, bỏ nháp, tải lại và xóa dòng cuối. [Ảnh xung đột](so-sanh-xung-dot-lan.png) |
| Ngoại kiểm và Sigma | Đọc 12 PDF giả lập bằng bộ phân tích của ứng dụng. 11 lần nhập lại PDF đồng thời không nhân đôi. Chặn 12 lượt nộp cũ, 12 lượt tạo kỳ trùng và 1 lần sửa kỳ cũ. |
| Ký và khóa kỳ | Kiểm tra 3.300 điểm tháng 11 và 8 điểm hủy riêng. 20 lần chạy bị loại chưa lập hồ sơ là dữ liệu thử có chủ đích. Hệ thống yêu cầu xác nhận ngoại lệ trước khóa. Sau khóa, chặn toàn bộ 15 lượt thêm, hủy hoặc sửa ghi chú. |

## Đối chiếu từ cơ sở dữ liệu đến báo cáo

- Sau ca trực có 40.292 dòng QC, 40.214 điểm còn hiệu lực và 78 điểm đã hủy. Đối chiếu từng ID, xét nghiệm, ngày, lần chạy, mức, lô, số đo, người nhập và trạng thái hủy với báo cáo IQC qua các trạm. Không có hai điểm còn hiệu lực trùng khóa. Ca trực bổ sung 64 điểm còn hiệu lực, gồm 60 điểm của bài ghi đồng thời và 4 điểm của kịch bản NCE.
- Tính lại Mean, SD mẫu và CV của **782 dãy** theo tháng, xét nghiệm, mức và lô từ các điểm được chấp nhận. Chênh lệch tuyệt đối lớn nhất là khoảng 2,27 × 10⁻¹³, thấp hơn dung sai 10⁻⁸. Kết luận và giá trị của **20.450 điểm** thuộc lô đang dùng khớp giữa Westgard và báo cáo. Đây là kiểm tra tính nhất quán giữa hai chức năng dùng chung bộ luật. Phép đối chiếu này chưa chứng minh độc lập mọi luật đều đúng trong mọi tình huống.
- Tập lịch sử cố ý để các vi phạm của lô đang dùng chưa lập hồ sơ. Sau khi đóng sự cố Glucose, danh sách chờ khớp từng xét nghiệm, ngày và mã lần chạy của **102 lần chạy** còn lại. Con số này là dữ liệu thử. Một lần bị loại có thể liên quan nhiều điểm.
- Thử 12 kỳ Sigma với 2 mức Glucose. Đối chiếu phép tính Sigma và các khoảng ngoại kiểm 1, 3, 6, 12 tháng. Bias 12 tháng là +0,4167%, RMS là 1,5%. Kỳ tháng 12 cuối cùng lưu theo cửa sổ 6 tháng, giá trị Sigma hai mức là 3,50 và 4,20. Mẫu tính theo lô sau xử lý sự cố có 366 điểm mỗi mức. Kỳ đã lưu trước ca trực có 365 điểm mỗi mức.
- Bản sao có 50 bảng, 41.480 dòng, 13.860.864 byte. Khôi phục vào hồ sơ Electron mới và đối chiếu nội dung từng bảng, tách cấu hình cục bộ và nhật ký do phục hồi tạo thêm. Bản gốc, tệp sao lưu và đích phục hồi đều qua kiểm tra toàn vẹn SQLite, không có lỗi khóa ngoại. Đã kiểm tra chuỗi nhật ký, bản an toàn trước khôi phục, tài khoản đăng nhập lại và kỳ đã khóa.
- Sáu phản hồi HTTP 401 trước đăng nhập là kiểm tra phiên ban đầu. Một phản hồi 401 khi khóa trạm 5 là kết quả mong đợi. Không thấy ngoại lệ JavaScript chưa được xử lý hoặc lỗi HTTP khác trong lượt cuối.

## Dữ liệu đã đọc trên từng thẻ

Thời gian mỗi dòng tính từ khi chọn thẻ qua các bước chọn máy, xét nghiệm nếu có, đến khi đọc được dữ liệu cần kiểm tra, chưa gồm lưu ảnh. Mỗi thẻ được đo một lần trên máy chính.

| Thẻ và ảnh chụp | Dữ liệu hoặc hành vi đã kiểm tra | Thời gian (ms) |
|---|---|---:|
| [Tổng quan](the-dash.png) | 4/4 máy, 25/25 xét nghiệm đủ mức. Ca trực có 62 điểm đạt, 2 bị loại. | 410 |
| [Nhập QC & Biểu đồ](the-entry.png) | Hai biểu đồ Glucose, nhập đồng thời, hủy rồi nhập lại, số Z theo máy. | 676 |
| [Phân tích Westgard](the-westgard.png) | Hai mức Glucose, mỗi mức có 30 điểm dùng thống kê trong cửa sổ hiển thị. | 578 |
| [Six Sigma & Sai số](the-sigma.png) | 12 kỳ, 24 mức, CV, Bias, Sigma và sửa kỳ cũ. | 686 |
| [Kho vật tư & hoá chất](the-inventory.png) | 12 phiếu nhập, 108 phiếu xuất, kiểm kê còn 2.159 đầu côn và 12 hộp. | 412 |
| [So sánh hoá chất](the-reagent.png) | 12 bảng, 240 cặp. Trước khi sửa có 9 bảng đạt và 3 bảng vượt ngưỡng thử. | 507 |
| [Phân tích ngoại kiểm](the-eqa.png) | 12 đợt, 12 kết quả, 24 chữ ký, lịch nộp và nhập lại tệp. | 500 |
| [Khắc phục sự cố](the-actions.png) | Một hồ sơ hoàn chỉnh, kiểm tra thiếu mức, thiếu đánh giá, tự duyệt và sửa sau đóng. | 583 |
| [Báo cáo & Biểu mẫu](the-report.png) | Biên bản Glucose tháng 12, ký và khóa tháng 11. Sáu bản đọc sau ký khớp. | 913 |
| [Cấu hình chung](the-manage.png) | Cấu hình Glucose, TEa, lô, hai mức, ngừng máy và bật lại. | 446 |
| [Người dùng](the-users.png) | 7 tài khoản, đổi mật khẩu lần đầu, khóa và mở lại một tài khoản. | 92 |
| [Cài đặt & Kết nối](the-settings.png) | Thông tin đơn vị, xuất, nhập và kiểm tra bản sao trên hồ sơ khác. | 403 |
| [Nhật ký hoạt động](the-audit.png) | 374 dòng trước khi xuất bản sao. Kiểm tra chuỗi sau khi phục hồi. | 219 |

## Thời gian xử lý trong bài thử đồng thời

| Nhóm thao tác | Số lần | Trung vị (ms) | P95 (ms) | Lâu nhất (ms) |
|---|---:|---:|---:|---:|
| Yêu cầu nhập QC, kể cả lệnh bị từ chối | 106 | 92 | 840 | 891 |
| Đợt đồng thời, chờ đến lệnh cuối | 21 | 232 | 858 | 911 |
| Đọc kết quả QC theo máy trong ngày | 21 | 126 | 377 | 383 |

Thời gian gồm đoạn gọi qua trình điều khiển kiểm thử. Toàn bộ lượt cuối mất 109,7 giây, gồm khởi tạo, nạp dữ liệu, kiểm tra giao diện, sao lưu và phục hồi. Kết quả chưa đủ để suy ra giới hạn số người dùng hoặc độ trễ ở mạng thực tế.

## Kiểm thử tự động của dự án

`npm run build` và `npm run typecheck` thành công. `npm test` đạt **1.324/1.324 bài**, không có bài bỏ qua. Kịch bản LAN là bài kiểm tra bổ sung, chạy riêng.

## Tái hiện

Dùng bản build từ gốc dự án và chạy kịch bản trong môi trường thử có ngày nghiệp vụ 25/12/2026. Các ngày và kết quả mong đợi được cố định theo mốc này. Nếu dùng ngày khác, cần đồng bộ mốc dữ liệu trong kịch bản. Không thay đổi đồng hồ của hệ thống vận hành.

```powershell
npm run build
node "docs/Lịch sử/2026-12-25-lan-1-nam/chay.mjs"
```

[Chương trình chạy](chay.mjs) tạo hồ sơ tạm riêng và in đường dẫn kết quả. [Kết quả chi tiết](ket-qua.json) và ảnh trong thư mục này là lượt cuối, sau khi đã sửa phép kiểm tra bảng tổng hợp theo máy để so sánh Z và điều chỉnh dữ liệu lô lưu trữ nhằm tránh tạo công việc NCE giả cho lô đã ngừng. Không đính kèm cơ sở dữ liệu, tài khoản thật hoặc bí mật đăng nhập.
