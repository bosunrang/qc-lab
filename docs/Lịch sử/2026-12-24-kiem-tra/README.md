# QC Lab · Rà soát 9 thẻ còn lại ngày 24/12/2026

**Cập nhật sau sửa** · [Bảng khắc phục và kiểm thử](sau-khi-sua.md) · [Tra cứu kết quả](ket-qua.html)

Phần dưới lưu hiện trạng trước khi sửa. Tình huống và số dòng trong hồ sơ ban đầu dùng để đối chiếu với các kiểm thử hồi quy hiện hành.

**[Mở bản tra cứu 91 phát hiện](tra-cuu.html)** · Có thể lọc theo thẻ, mức ưu tiên, từ khoá không dấu, tên hàm hoặc mã phát hiện. Nút In kết quả chỉ in các mục đang lọc. Tệp mở ngoại tuyến trong trình duyệt.

**Kết luận.** Cần xử lý trước những tình huống có thể ghi sai đích, thay dữ liệu chưa được xác nhận, làm mất dấu lần chạy bị loại hoặc cho phép đóng hồ sơ chưa đủ bằng chứng. Đã kiểm tra 9 thẻ theo [danh sách điều hướng](../../../app/main/domain/page-roles.ts#L32) trên cây làm việc QC Lab 1.2.0, nền Git `249ba1a0`, gồm cả các sửa đổi có sẵn trước lượt này. Không thay đổi mã sản phẩm hay dữ liệu vận hành trong lượt kiểm tra.

## Kết quả theo thẻ

| Thẻ và báo cáo chi tiết | P1 | P2 | P3 | Tổng | Vấn đề tiêu biểu |
|---|---:|---:|---:|---:|---|
| [Khắc phục sự cố](khac-phuc.md) | 11 | 4 | 1 | 16 | Mất lần bị loại khỏi hàng chờ, thu hẹp khoảng rà soát, đóng CAPA khi chưa chứng minh hiệu quả |
| [Cài đặt & Kết nối](ket-noi.md) | 5 | 9 | 2 | 16 | Firebase nhận nhầm máy trống, phục hồi lùi dấu nộp, LIS ghi sai đích |
| [Phân tích ngoại kiểm](ngoai-kiem.md) | 4 | 9 | 2 | 15 | Sai kỳ Bias, thay đổi ánh xạ sau xem trước, ghép chữ ký, bỏ sót z |
| [So sánh hoá chất](so-sanh.md) | 4 | 6 | 3 | 13 | Đảo thứ tự làm đổi sàng lọc, đổi tên làm nhảy phép so sánh |
| [Kho vật tư & hoá chất](kho.md) | 2 | 4 | 0 | 6 | Đổi ngày làm đổi lô xuất, không hiệu chỉnh được hạn nhập sai ban đầu |
| [Tổng quan](tong-quan.md) | 1 | 2 | 0 | 3 | Thẻ máy báo đạt dù còn mức thuộc lần bị loại |
| [Báo cáo & Biểu mẫu](bao-cao.md) | 1 | 7 | 2 | 10 | Lịch sử đổi đơn vị theo danh mục mới, phụ lục lẫn lô, thiếu thông tin truy vết |
| [Người dùng](quan-tri.md#người-dùng) | 1 | 2 | 2 | 5 | Xoá người phụ trách làm trống tên trong công việc đang mở |
| [Nhật ký hoạt động](quan-tri.md#nhật-ký-hoạt-động) | 1 | 4 | 2 | 7 | CSV lưu trữ thiếu mã tài khoản, máy nguồn và thời điểm đầy đủ trước khi gỡ nhật ký |
| **Tổng** | **30** | **47** | **14** | **91** | |

**Cách đếm.** Mỗi mã là một hành vi có tiêu chí kiểm tra riêng. Nhiều hành vi có thể chung nguyên nhân và được sửa cùng lúc. Danh sách gồm lỗi đã tái hiện, rủi ro có điều kiện ở giao diện lập trình, lỗi hiển thị và điểm cần cải thiện. Các câu hỏi thuần tuý về quy trình chuẩn của phòng xét nghiệm (SOP) nằm cuối báo cáo từng phần và không cộng vào bảng. Không gộp lại 13 mục Cấu hình chung hoặc 21 mục Nhập QC, Westgard và Sigma trước đây. Có kiểm tra các điểm giao với những thẻ đó.

- **P1** ưu tiên cao vì có thể ảnh hưởng tính đúng của số liệu, nguồn dữ liệu, quyết định hoặc bằng chứng cần lưu.
- **P2** cần sửa vì ảnh hưởng theo dõi, điều phối, số liệu hỗ trợ hoặc phụ thuộc điều kiện ít gặp.
- **P3** cải thiện hiển thị, nhất quán, tìm kiếm hoặc trường hợp hẹp. Các mức là đề xuất kỹ thuật, chưa qua phân loại rủi ro chính thức của đơn vị.

## Những tình huống nên kiểm soát ngay khi còn dùng bản hiện tại

1. **Sao lưu và đồng bộ.** KN01 có điều kiện cụ thể. Máy chưa đặt tên đơn vị, chưa có máy xét nghiệm hoặc các dữ liệu mà hàm nhận diện kiểm tra, chưa bật vận hành, nhưng có phiếu kho và lịch EQA đã nộp. Sau kết nối nguồn Firebase giả lập có nội dung khác, cả hai mất khỏi cơ sở dữ liệu hiện hành. Có bản SQLite an toàn. KN02 cho thấy phục hồi có thể làm lùi dấu nộp ngay cả khi bật vận hành. Nên giữ bản sao độc lập và đối soát trước khi kết nối mới hoặc phục hồi đè.
2. **Nguồn kết quả.** KN06, KN07, KN09 và E02 cho thấy cần đối chiếu máy, xét nghiệm, mức, lô và trạng thái ở cả hai đầu. Tránh sửa ánh xạ khi có người đang duyệt nhập. Không để hai người đồng thời quyết định Nhận và Bỏ cùng bản tin.
3. **Hồ sơ sự cố.** Ưu tiên đối chiếu trực tiếp điểm QC với hàng chờ, khoảng nghi ngờ, hành động và lần xác minh trước khi đóng hồ sơ. N05 cho thấy mốc khôi phục tháng 10 có thể đổi kết luận tính lại của ngày 30/09 đã khoá. N11, N13 và N15 có thể làm hàng chờ rỗng dù còn lần hoặc điểm chưa được xử lý.
4. **Đọc kết quả.** TQ02 cần đối chiếu từng mức với trạng thái chấp nhận của lần chạy. BC10 cần xem đúng bản ký và đơn vị gốc khi danh mục đổi. SS01, E04, E08 cần kiểm lại số liệu biên và báo cáo nguồn. Việc duyệt lô hoá chất thuộc SOP riêng.
5. **Kho, tài khoản và nhật ký.** Kiểm lại số lô sau khi đổi ngày xuất, đối chiếu hạn trên chứng từ và bao bì trước khi nhập lại. Bàn giao hồ sơ trước khi xoá người phụ trách. Giữ bản sao đầy đủ trước khi lưu trữ và gỡ nhật ký.

## Gợi ý tổ chức sửa và kiểm tra lại

| Nhóm | Mã liên quan | Tiêu chí nghiệm thu ưu tiên |
|---|---|---|
| Bảo toàn dữ liệu đang có | KN01–05, KN12–15, NK01 | Dữ liệu kho, ngoại kiểm và dấu vết gốc không biến mất ngoài ý định. Xác nhận gắn với đúng nội dung đã xem |
| Ghi đúng đối tượng | KN06–10, E02, SS07, SS09–10, K02, ND05 | Chặn bản nháp lỗi thời. Hai người thao tác chồng nhau vẫn truy được điểm, lô và quyết định đúng |
| Định danh lần chạy và bằng chứng | TQ02–03, N01, N05, N07, N10–11, N13, N15–16, BC01–02 | Thống nhất mã gốc, ngữ cảnh, điểm và các mức liên quan giữa Tổng quan, NCE, báo cáo và kỳ khoá |
| Duyệt, đóng và phân công | N02–04, N08–09, N12, N14, E03, E09, ND01–03 | Căn cứ thay đổi phải được kiểm tra lại, không đóng nhầm hồ sơ, luôn truy được người nhận việc |
| Công thức và dữ liệu nguồn | SS01–04, SS08, E01, E04–08, N06, BC10 | Kết quả bất biến khi đảo dòng, phân biệt không tính được với 0, giữ kỳ, đơn vị và nguồn đúng |

Sau khi sửa, chuyển từng ca chẩn đoán thành kiểm thử với kết quả đúng mong muốn trong `app/tests/` hoặc `app/e2e/`. Ưu tiên ba luồng liên thẻ gồm LIS → Nhập QC → NCE, ngoại kiểm → Bias → Sigma và QC → khắc phục → ký → khoá tháng.

## Đã kiểm tra thế nào

| Lượt | Kết quả |
|---|---|
| Kiểm thử chọn lọc 82 tệp theo chức năng | 543/543 đạt. Đây là tập con của lượt đầy đủ |
| `npm test` sau rà soát | 1.216/1.216 đạt, không bỏ qua |
| Kiểm thử Electron chọn lọc 50 tệp | 86/86 đạt, không bỏ qua. Đây là các tệp liên quan 9 thẻ |
| `npm run typecheck` và `npm run lint` | Đều hoàn tất không có lỗi |
| 11 chương trình chẩn đoán bổ sung bên dưới | Đã chạy lại từng tệp, mã thoát 0. Nhiều ca chủ động xác nhận hành vi sai trước sửa hoặc in kết quả để đối chiếu |
| Kiểm tra bản tra cứu | 91 mã khác nhau. Lọc P1/P2/P3, tra không dấu, chuyển đến mã, mở và thu gọn. Kiểm tra chiều rộng 390 và 1.280 px |

### Chương trình chẩn đoán

Dùng Node.js 26.5.0, bản dựng tương ứng tại `app-dist` và thư mục gốc dự án. Nếu chưa có bản dựng, chạy `npm run build`. Ví dụ chạy một ca bằng `node "docs/Lịch sử/2026-12-24-kiem-tra/bao-cao.mjs"`. Hai tệp có hậu tố `-ui` mở Electron thử với hồ sơ riêng. Các tệp còn lại dùng dữ liệu cục bộ trong bộ nhớ hoặc tệp tạm. Ngày thử cố định phản ánh đợt rà soát này.

| Nội dung | Mã chẩn đoán |
|---|---|
| Tổng quan | [Nguồn dữ liệu và mô hình hiển thị](tong-quan.mjs) · [Thẻ máy và Z-score trên Electron](tong-quan-ui.mjs) |
| Kho | [Phiếu, kiểm kê, Excel và lựa chọn lô](kho.mjs) |
| So sánh | [Thống kê và giao dịch](so-sanh.mjs) · [Máy chính và máy trạm Electron](so-sanh-ui.mjs) |
| Ngoại kiểm | [Nhập PDF, chỉ số, lịch và ký](ngoai-kiem.mjs) |
| Khắc phục | [16 ca NCE và CAPA](khac-phuc.mjs) |
| Báo cáo | [Phạm vi và ký](bao-cao.mjs) · [Xuất, lọc máy và đọc bản ký](xuat-bao-cao.mjs) |
| Người dùng, Nhật ký | [12 ca quản trị](quan-tri.mjs) |
| Cài đặt & Kết nối | [14 ca phục hồi, Firebase, LIS và LAN](ket-noi.mjs) |

### Giới hạn của kết luận

Đã rà theo từng luồng từ giao diện, trạng thái, IPC, kiểm tra dữ liệu đến truy vấn và hành vi ghi. Vị trí tệp và dòng trong từng báo cáo chỉ đúng cho cây làm việc tại thời điểm kiểm tra. Chưa xác nhận đã đọc hoặc thực thi 100% từng dòng và mọi tổ hợp trên cả 9 thẻ. SS12, BC09, KN15 và KN16 dựa vào đọc mã. Một số ca chỉ chạy qua hàm, IPC hoặc dữ liệu giả lập và có ghi rõ phạm vi. Chưa kiểm bản in vật lý, máy xét nghiệm, máy chủ LIS, Firebase thật hay dữ liệu phòng xét nghiệm. Chưa có căn cứ kết luận các tình huống này đã xảy ra trên hệ thống thật. Báo cáo phục vụ sửa và nghiệm thu phần mềm, cần người có thẩm quyền của đơn vị phê duyệt quy trình chuyên môn.

