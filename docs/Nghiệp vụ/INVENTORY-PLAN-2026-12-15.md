# Kho vật tư & hoá chất trong QC Lab

**Đề xuất ngày 15/12/2026** · Phạm vi dự kiến cho một kho của phòng xét nghiệm. Hai hình bên dưới là bản thiết kế dùng dữ liệu minh hoạ. Chưa có giao dịch nào được chuyển vào QC Lab.

Đặt **Kho vật tư & hoá chất** trong nhóm **Vận hành**, ngay trên **So sánh hoá chất**. Người trực kho mở vào danh sách lô, thấy ngay lô cần xử lý, lập phiếu và xem lại từng lần nhập xuất. Người phụ trách kiểm tra chênh lệch, theo dõi hạn và in sổ.

Ưu tiên làm trọn quy trình **nhập một lô, xuất một phần, xem thẻ kho và đối chiếu tồn**. Kiểm thử trên dữ liệu mẫu trước khi chuyển sổ thật. Việc đối chiếu danh mục có thể bắt đầu ngay trong khi xây dựng quy trình này.

## 1. Cách bố trí và thao tác

### Tồn kho

![Màn hình đề xuất với tám lô minh hoạ, bộ lọc kỳ, nhóm, tìm kiếm và hai nút nhập xuất](minh-hoa-kho-2026-12-15/ton-kho.png)

- Mặc định xem các lô còn tồn trong tháng hiện tại, tính đến hôm nay. Bốn thẻ số liệu lọc nhanh theo lô còn tồn, đã hết hạn, còn 0–30 ngày và còn 31–90 ngày. Thẻ đầu bao gồm cả các nhóm cảnh báo. Các thẻ đếm **lô**, không cộng lẫn hộp, chai và lọ.
- Chọn kỳ theo tháng, năm, khoảng ngày hoặc toàn bộ. Có thể mở rộng bộ lọc để xem cả lô đã hết hàng. Tên, mã, nhóm và số lô đều tìm được. Tìm theo mã giữ số 0 đầu. Bảng sắp lô hết hạn trước rồi đến hạn gần nhất. Khi xem kỳ cũ, ghi rõ ngày chốt và tính cả số lượng lẫn trạng thái hạn tại ngày đó.
- **Nhập kho** mở phiếu với ngày, số phiếu, người ghi và ghi chú. Chọn mặt hàng thì hiện đơn vị và nhóm. Nhập số lô, hạn dùng, số lượng. Thêm được nhiều dòng. Nếu trùng mặt hàng và số lô nhưng khác hạn, hiển thị thông tin cũ để đối chiếu trước khi ghi.
- **Xuất kho** ưu tiên đề xuất lô còn hạn gần nhất trong các lô đủ điều kiện. Người dùng xác nhận lô, số lượng và nơi nhận nếu có. Mỗi dòng hiện tồn trước và sau xuất. Có thể chia số lượng qua nhiều lô. Nhấn lưu một lần cho cả phiếu, lỗi một dòng thì giữ bản nháp và chỉ rõ dòng cần sửa.
- Ví dụ trong hình, mặt hàng Glucose có hai lô. Lô GL-011 còn 6 hộp, hạn gần hơn GL-012. Nếu xuất 7 hộp, người ghi có thể chọn 6 hộp GL-011 và 1 hộp GL-012. Sau ghi, hai lô lần lượt còn 0 và 5 hộp.

### Thẻ kho theo mặt hàng hoặc lô

![Khung trượt bên phải giữ lại vị trí dòng đang chọn và hiển thị biến động theo thứ tự thời gian](minh-hoa-kho-2026-12-15/the-kho.png)

Bấm biểu tượng cuối dòng để mở khung trượt phải, giữ nguyên bộ lọc, trang và vị trí cuộn của bảng nền. Khung mở sẵn đúng lô và kỳ. Chọn **Tất cả lô** để xem cả mặt hàng, khi đó bảng bổ sung cột số lô. Số phiếu mở chi tiết và lịch sử điều chỉnh. Đóng bằng nút × hoặc Esc, trả tiêu điểm về dòng đã chọn.

Thẻ kho hiển thị tồn đầu, nhập, xuất và tồn cuối. Xếp giao dịch từ cũ đến mới, có cột tồn sau từng giao dịch. Trong ví dụ, đầu kỳ 3 hộp, nhập 5, xuất 1 hai lần, cuối kỳ 6. Kết quả phải khớp bảng Tồn kho dù đang xem trang nào.

### Bốn thẻ còn lại

| Thẻ | Việc người dùng làm | Nội dung chính |
| --- | --- | --- |
| **Nhập xuất** | Tra cứu phiếu, lập phiếu, xem chi tiết, đề nghị sửa sai | Lọc ngày, loại, người ghi, mặt hàng và lô. Mỗi phiếu hiện một lần. Mở phiếu xem từng dòng, ghi chú, thời điểm ghi và phiếu liên quan. |
| **Danh mục** | Tạo, sửa, ngừng sử dụng mặt hàng, quản lý nhóm và đơn vị | Mã nội bộ, tên, mã gốc, nhóm, đơn vị cơ sở, theo dõi lô và hạn dùng. Có chức năng nhập Excel và đối chiếu tên cũ cho quản trị viên. |
| **Sổ sử dụng** | Theo dõi thời điểm bắt đầu và kết thúc dùng lô | Từ dòng phiếu xuất có thể tạo bản ghi sử dụng. Ghi riêng ngày mở, người thực hiện, kết quả QC có căn cứ, ngày kết thúc và ghi chú. Có thể tách từng hộp nếu mở khác ngày. |
| **Báo cáo** | Tổng hợp, xuất Excel hoặc in | Nhập–xuất–tồn theo mặt hàng/nhóm/lô, hàng hết hoặc sắp hết hạn, giao dịch theo kỳ, thẻ kho và sổ kiểm soát. Xuất toàn bộ kết quả sau lọc, không giới hạn ở 50 dòng đang hiện. |

**Quy chuẩn giao diện.** Theo [Hệ thiết kế QC Lab](../DESIGN-SYSTEM.md), lấy bộ thẻ của Cấu hình chung và khung chi tiết Lịch sử dữ liệu làm mẫu. Tách phần dùng chung nếu cần, tránh sao chép CSS nguyên trang.

| Thành phần | Quy tắc áp dụng |
| --- | --- |
| Điều hướng và đầu trang | Dùng `AppShell`, `NavIcon` và `PageHeader`. Một mục bên trái, có tên truy cập khi thu gọn. Khi hẹp, cho bộ lọc xuống hàng và cuộn ngang trong vùng bảng. |
| Thanh tiêu đề bảng | Biểu tượng và tiêu đề 16 px, độ đậm 600 ở trái. Tìm kiếm, bộ lọc và thao tác ở phải. Cùng khung với bảng, dùng `--table-title-bg`. |
| Bảng và trạng thái | Hàng tên cột 40 px, chữ 13,5 px/600, nền `--table-head-bg`. Dòng dữ liệu tối thiểu 58 px. STT 60 px căn giữa, tên căn trái, số lượng căn theo cột. Dùng `StatCard`, `tag`, `RowActionButton`, có chữ kèm màu. |
| Điều khiển | Dùng `SearchSelect`, `DateField`, `Modal`, `AsyncButton` và thông báo lỗi hiện có. Khung thẻ kho dùng `placement="right"`, `size="xl"`. Báo khi đóng phiếu có thay đổi chưa lưu. |
| Chân bảng | Dùng `Pagination footer`, cố định 50 dòng/trang. Khoảng kết quả bên trái kèm đơn vị **lô**, **phiếu**, **mặt hàng** hoặc **giao dịch**. Bên phải chỉ có hai mũi tên và số trang. Đổi lọc về trang 1, chuyển trang giữ lọc và STT liên tục. |

## 2. Đối chiếu sổ Excel trước khi chuyển

Đã đọc cấu trúc bảy trang tính và mã nguồn VBA ở chế độ tĩnh. Bản khảo sát có giao dịch từ **24/06/2025 đến 26/02/2026**. Ngày hiển thị trên Dashboard là **15/12/2026**. Cần kiểm tra xem từ 27/02/2026 còn sổ khác hay giao dịch chưa ghi. Các số dưới đây là số theo tệp, chưa xác nhận bằng kiểm kê thực tế.

| Phạm vi đối chiếu | Nhập (hộp) | Xuất (hộp) | Chênh nhập trừ xuất (hộp) |
| --- | ---: | ---: | ---: |
| Toàn bộ 422 dòng trong `In_Out!A2:L423` | 627 | 391 | **236** |
| 411 dòng khớp danh mục, trùng tổng trên `Dashboard!B9:G88` | 608 | 378 | **230** |
| 11 dòng chưa khớp, thuộc 3 tên hàng | 19 | 13 | **6** |

Sổ có 167 dòng nhập, 255 dòng xuất và 422 ID giao dịch khác nhau. Có 97 cặp tên hàng và số lô, trong đó 64 cặp còn tồn. Không phát hiện số dư âm khi đọc theo ngày và thứ tự dòng gốc. Các số này giả định không có tồn đầu nào khác ngoài các dòng đã ghi trong tệp.

**Nguyên nhân chênh lệch.** VBA dựng bảng tồn lần lượt theo tên trong danh mục. Ba tên có giao dịch nhưng không trùng tên danh mục nên không vào tổng này. Phần cảnh báo lại duyệt theo lô trên sổ giao dịch. Vì vậy hai phần của Dashboard có thể dùng các tập hàng khác nhau.

| Dòng trong In_Out cần xem | Dòng gợi ý trong Product_Master | Nhập / xuất / còn (hộp) | Việc cần xác nhận |
| --- | --- | --- | --- |
| 106, 147, 155, 201, 241, 359, 367, 368, 383 | 33 | 15 / 13 / 2 | Cùng dãy số đầu nhưng phần mô tả khác đáng kể. Xác nhận đúng mặt hàng hoặc tạo mặt hàng riêng. |
| 272 | 24 | 1 / 0 / 1 | Tên trong giao dịch thiếu một phần đuôi so với tên danh mục. |
| 394 | 47 | 3 / 0 / 3 | Khác dấu phân cách, cần xác nhận hai tên có cùng quy cách. |

Các dòng được gợi ý để tra cứu, chưa phải quan hệ đã duyệt. Trong 80 mặt hàng, cột **Mã hàng** chỉ có 4 giá trị khác nhau và trùng cột **Nhóm** trên cả 80 dòng. Giữ nguyên hai cột gốc, cấp ID nội bộ riêng. Không dùng riêng mã đó, tiền tố số trong tên hoặc độ giống tên để tự ghép. Lưu tên thay thế sau khi người có quyền xác nhận.

**Hạn dùng.** Tại ngày 15/12/2026, kiểm tra theo hạn trên các lô còn tồn trong tệp cho kết quả sau.

| Nhóm | Số lô | Số hộp |
| --- | ---: | ---: |
| Đã quá hạn | 29 | 98 |
| Còn 0–30 ngày, gồm cả hôm nay | 6 | 19 |
| Còn 31–90 ngày | 4 | 12 |
| Còn trên 90 ngày | 25 | 107 |
| **Tổng theo sổ** | **64** | **236** |

Con số **39** trên Dashboard gồm 29 lô đã quá hạn và 10 lô còn từ 0 đến 90 ngày. VBA ở màn hình tồn chi tiết dùng mốc 30 ngày. Đề xuất giữ cả hai mốc, tách nhóm để người trực kho nhìn rõ số lô đã quá hạn. Ba giao dịch ở dòng **4, 11, 30** có ngày giao dịch sau hạn ghi trong tệp. Cần đối chiếu chứng từ hoặc cách đọc ngày trước khi xác nhận lịch sử. Dữ liệu này chưa đủ để kết luận về thực tế sử dụng.

## 3. Quy tắc cần giữ và điều chỉnh khi chuyển từ VBA

| Nguồn đã xem | Cách triển khai trong QC Lab |
| --- | --- |
| `frm_Product_Master`, `Mod_Product_Cache` | Tìm, thêm, sửa và nhập danh mục. Đổi tên giữ ID, cho tìm tên cũ, giữ tên tại thời điểm ghi phiếu. Mặt hàng đã phát sinh được ngừng sử dụng, vẫn tra cứu được. |
| `frm_Inventory_Management`, `Mod_Stock_Cache` | Phiếu có loại nhập hoặc xuất, một hoặc nhiều dòng. Số lượng luôn dương. Kiểm tra tồn theo mặt hàng, lô và kho. Chỉ đưa phiếu đã ghi sổ vào số dư. |
| `frm_Inventory_HSD`, `Mod_Dashboard` | Tách lượng còn trên sổ và lượng có thể xuất sử dụng. Lô quá hạn vẫn hiện trên sổ cho tới khi có chứng từ xử lý. Đề xuất chặn xuất sử dụng lô quá hạn. Nếu bắt buộc HSD mà chưa có thì đánh dấu chờ xác minh. Vật tư không yêu cầu hạn có trạng thái riêng. |
| `frm_Stock_Card` | Lọc theo mặt hàng, lô và khoảng ngày. Tính luỹ kế trước khi phân trang. Mỗi dòng truy ngược về phiếu. |
| `Mod_Import_In_Out` | Đọc ngày, loại, số lượng, lô, kiểm tra trùng và đối chiếu tồn theo thời gian. Lưu từng lỗi kèm số dòng và lý do. Không tự lấy trị tuyệt đối của số âm hoặc làm tròn để loại dòng trùng. |
| `Report!A1:I14`, thủ tục `cmb_Export_Form_Report_Click` | Giữ mẫu sổ kiểm soát hoá chất, sinh phẩm và VTTH **BMQL 05-13-25**, 9 cột, khổ A4 ngang, phần ký kiểm tra và trưởng PXN. VBA lấy ngày xuất cho cột ngày mở, để trống cột kết quả QC và điền “Đạt” vào ghi chú. Đề xuất chỉ ghi ngày mở và kết quả khi đã xác nhận, không điền sẵn “Đạt”. |
| `Mod_Auth`, `Mod_Log` | Dùng tài khoản, quyền trang và Nhật ký hoạt động của QC Lab. Không chuyển mật khẩu, không nhập nhật ký Excel thành thao tác của người dùng QC Lab. Giữ tệp gốc riêng để đối chiếu. |

### Số dư và xử lý sai sót

1. Tồn đầu là tổng biến động đã ghi trước ngày bắt đầu. Tồn cuối bằng tồn đầu cộng nhập, trừ xuất, cộng hoặc trừ phần điều chỉnh có chứng từ. Nếu có điều chỉnh, hiện riêng phần này trên thẻ kho và báo cáo. Lọc theo ngày nghiệp vụ tại Việt Nam, gồm cả hai đầu kỳ. Cùng ngày thì theo thứ tự đã ghi, khi chuyển dữ liệu cũ dùng thứ tự dòng nguồn.
2. Mỗi mặt hàng có đơn vị cơ sở. Chỉ cộng cùng đơn vị, không tự quy đổi hộp thành lọ. Số lượng lưu theo độ chính xác đã quy định cho đơn vị, kiểm tra cả số lẻ. Mã hàng và số lô được giữ dạng văn bản.
3. Phiếu nháp chưa làm thay đổi tồn. Khi sửa hoặc xoá phiếu nhập, xuất, kho ghi giao dịch đối ứng liên kết phiếu gốc và lập phiếu thay thế nếu cần. Người dùng lưu trực tiếp khi sửa và xác nhận khi xoá, cả hai thao tác đều không cần nhập lý do. Giữ lịch sử gốc, chỉ tính mỗi biến động một lần. Phiếu đã đảo không được đảo trùng.
4. Trước khi ghi, cộng gộp các dòng cùng lô, kiểm tra lại trong giao dịch SQLite. Với phiếu ghi lùi ngày hoặc đảo phiếu nhập, kiểm tra cả số dư từ ngày đó về sau. Chặn thao tác tạo tồn âm ở bất kỳ mốc nào. Hai máy cùng xuất lô cuối phải nhận được kết quả nhất quán.
5. Mở hộp sau khi xuất chỉ cập nhật sổ sử dụng. Không trừ kho lần hai. Liên kết kết quả QC, xét nghiệm, máy hay hồ sơ so sánh hoá chất chỉ khi chọn đúng bản ghi và có quyền xem. Không tự suy ra lượng tiêu hao từ số lần chạy QC.

## 4. Chuyển dữ liệu và đưa vào sử dụng

### Quy trình cho người phụ trách

1. **Chọn tệp và xem trước.** Mở chức năng chuyển sổ từ Danh mục. Đọc trực tiếp `.xlsm` theo tên trang và tiêu đề cột. Đọc `Product_Master!A2:E81` trước, sau đó `In_Out!A2:L423`. Cột B của sổ mang nhãn “Ngày nhập” nhưng là ngày giao dịch cho cả hai loại. Cột L là dấu nhận diện để so trùng. Không chạy macro hay ghi ngược Excel.
2. **Phân loại và xử lý chênh lệch.** Hiện số dòng đọc được, đã ghép, thiếu, trùng, sai ngày, mâu thuẫn hạn dùng hoặc gây âm kho. Bấm từng nhóm để thấy dòng nguồn, gợi ý ghép, số lượng ảnh hưởng và lý do. Lưu lựa chọn ghép, tạo mới hoặc chờ xác minh. Có thể tải danh sách cần xử lý. Không tự loại 11 giao dịch để làm khớp tổng.
3. **Xác nhận lịch sử.** Đối chiếu 3 giao dịch sau hạn với chứng từ. Nếu giữ lịch sử đúng như đã ghi thì lưu xác nhận và lý do riêng, không nới quy tắc xuất mới. Với tệp này, mỗi giao dịch là một dòng có ID riêng, chưa đủ dữ liệu để gom thành phiếu nhiều dòng. Giữ mỗi dòng thành một phiếu lịch sử có thể truy ngược về ID và dòng gốc.
4. **Chốt số đầu kỳ.** Đề xuất chuyển đủ lịch sử sau khi xử lý hết chênh lệch, bổ sung giai đoạn còn thiếu và kiểm kê theo từng lô tại ngày chuyển. Nếu không thể xác minh đủ, dùng số kiểm kê đã duyệt làm số đầu kỳ và giữ lịch sử cũ ở chế độ tra cứu. Không cộng đồng thời toàn bộ lịch sử và số kiểm kê vào số dư.
5. **Ghi và đối chiếu lại.** Sao lưu trước khi chuyển. Chỉ ghi khi người có quyền xác nhận. Ghi theo đợt trong một giao dịch, tính lại tồn theo lô và xuất biên bản đối chiếu. Kiểm tra một lần khôi phục trên bản thử. Khi vận hành chính thức, chốt mốc ngừng ghi Excel để tránh ghi hai nơi.

### Cấu trúc nhập lại

- **Sổ gốc** có cột ID ở A và dấu nhận diện ở L. **Tệp giao dịch xuất rời** từ VBA có 10 cột A–J, tiêu đề dòng 4, dữ liệu từ dòng 5. Phân biệt hai mẫu bằng tên cột, không mặc định trang đầu là giao dịch. Hỗ trợ sổ gốc trước, sau đó mẫu `.xlsx` rời. Mẫu lạ trả hướng dẫn chọn đúng tệp.
- Dùng mã nguồn sổ ổn định kết hợp ID giao dịch cũ để phát hiện nhập lại, kể cả khi tệp đổi tên. ID trùng nhưng nội dung khác phải báo xung đột. Với tệp thiếu ID, so ngày, mặt hàng, lô, loại, lượng và thông tin bổ sung để gợi ý trùng, vì hai lần xuất giống nhau trong ngày có thể đều hợp lệ.
- Đã thử đọc tệp bằng ExcelJS hiện có trong dự án. Thư viện nhận được 422 ID, cả hai cột ngày, số lô dạng chữ và số lượng dạng số trên đủ 422 dòng. Cần bộ đọc riêng cho kho. Có thể dùng lại cách kiểm giới hạn giải nén của EP15, với ngưỡng riêng phù hợp tệp kho. Không hạ kiểm tra của biểu mẫu EP15.

## 5. Tích hợp với QC Lab

**Quyền đề xuất** áp dụng trong phạm vi trang được cấp cho từng tài khoản. Kiểm tra lại quyền ở main cho cả máy chủ và máy trạm.

| Thao tác | Người xem | Kỹ thuật viên | Quản trị |
| --- | --- | --- | --- |
| Xem tồn, hạn, thẻ kho và báo cáo | Có | Có | Có |
| Lập và ghi phiếu thường, cập nhật sổ sử dụng | Không | Có | Có |
| Sửa danh mục, nhập hàng loạt, duyệt ghép và chốt số đầu | Không | Không | Có |
| Đảo phiếu, duyệt chênh kiểm kê và xử lý ngoại lệ | Không | Đề nghị | Có |

- **Điều hướng.** Đề xuất trang `inventory` tại `#/inventory`, đăng ký trong `page-roles.ts`, `router.tsx`, `AppShell`, `NavIcon` và quyền trang của Người dùng. Xem xét quyền mặc định cho tài khoản cũ khi nâng cấp. Không mặc nhiên cấp quyền ghi kho chỉ vì tài khoản được nhập điểm QC.
- **Mô hình dữ liệu.** Dự kiến dùng các bảng mặt hàng, tên thay thế, lô theo mặt hàng, phiếu, dòng phiếu, số liệu sử dụng, đợt nhập và liên kết dòng nguồn. Mỗi lô có ID riêng, dùng cặp mặt hàng và số lô để tra cứu. Một kho mặc định cho bản đầu. Phiếu có số, ngày nghiệp vụ, loại, trạng thái, người ghi, thời điểm, phiên bản và liên kết đảo. Số dư tính từ sổ biến động, bảng tổng hợp chỉ là kết quả tính lại được.
- **Ranh giới nghiệp vụ.** `tests.reagent` là thông tin hoá chất của xét nghiệm, `reagent_tests` lưu hồ sơ so sánh lô, `qc_lots` phục vụ nội kiểm. Lô kho có vòng đời riêng. Dùng bảng liên kết có xác nhận khi cần. Giữ nguyên lịch sử, khoá kỳ và cách tính QC hiện hành.
- **Mã nguồn.** Trong `app/`, khai báo hợp đồng IPC duy nhất tại `shared/qc-api.d.ts`. Dòng đọc từ SQLite giữ `snake_case`, bản nháp dùng `camelCase`. Nghiệp vụ và kiểm tra đặt ở `main/domain`, truy vấn ở `main/db`, lệnh ở `main/ipc`. Renderer dùng API công bố qua preload, không tự chạy SQL. Cập nhật cổng quyền, LAN và bản xem trước.
- **Ghi dữ liệu.** Kiểm tra quyền, kiểm tra đầu vào thuần, chạy `withTransaction()`, đọc lại phiên bản và số dư, ghi thay đổi cùng `writeAudit()`. Chỉ gọi `notifyChanged()` sau khi giao dịch thành công. Lệnh có mã chống gửi lặp. Khi máy trạm nhận thay đổi, tải lại số dư và báo nếu bản nháp dựa trên dữ liệu cũ.
- **Bảo toàn dữ liệu.** Tăng phiên bản schema theo bản hiện hành khi thực hiện. Kiểm tra nâng cấp bản cũ, sao lưu SQLite, phục hồi, đồng bộ Firebase và bảo vệ phiếu đã ghi trong chế độ vận hành. Không cho phục hồi bản thiếu dữ liệu kho làm mất phiếu mới. Kiểm thử cả Electron dùng `node:sqlite` và bản xem trước dùng sql.js.

## 6. Lộ trình và tiêu chí bàn giao

| Đợt | Phạm vi | Điều kiện để chuyển bước |
| --- | --- | --- |
| 1. Chốt nguồn và bố cục | Đối chiếu tên, đơn vị, hạn và thời gian còn thiếu. Duyệt màn hình tồn và thẻ kho. | Có danh sách quyết định ghép hàng, cách chốt tồn và mẫu in cần giữ. |
| 2. Kho dùng thử | Quyền, danh mục, lô, nhập xuất, đảo phiếu, thẻ kho, cảnh báo và nhật ký. | Chạy được một vòng nhập, xuất, tra lại, sửa sai trên dữ liệu thử. Không âm kho khi hai máy cùng ghi. |
| 3. Chuyển thử Excel | Trình đọc sổ, màn hình ghép tên, xem lỗi, nhập lại an toàn và biên bản đối chiếu. | Tái hiện được chênh lệch 6 hộp trước khi ghép. Đủ quyết định cho các dòng ngoại lệ. Cùng tệp nhập lại không sinh phiếu mới. |
| 4. Sổ sử dụng và báo cáo | Biểu mẫu kiểm soát, in PDF, xuất Excel, kiểm kê và điều chỉnh có lý do. | Đối chiếu từng lô, in đủ chín cột, đúng phần ký. Xuất và mở hộp tách biệt. |
| 5. Chạy song song và bàn giao | Dùng bản thử với một nhóm hàng, so với sổ và kiểm kê. Thử sao lưu, khôi phục, kết nối LAN. | Chênh lệch có giải trình, xác nhận ngày chốt, người chịu trách nhiệm và phương án quay lại trước khi sử dụng thật. |

**Ca nghiệm thu trọng yếu**

- Trên bản sao sổ chưa điều chỉnh, tháng 01/2026 có đầu kỳ 233, nhập 191, xuất 147 và cuối kỳ 277 hộp. Tháng 02/2026 bắt đầu ở 277, nhập 34, xuất 75, kết thúc ở 236. Hai phép thử tính trên toàn bộ dòng gốc, không khẳng định số thực tế hiện tại.
- Thử các mốc hôm qua, hôm nay, 30, 31, 90 và 91 ngày. Lô tồn bằng 0 không vào cảnh báo. Thử hai mặt hàng có cùng số lô, lô có số 0 đầu, hàng không yêu cầu lô và hàng thiếu hạn bắt buộc.
- Thử phiếu hai dòng xuất cùng lô vượt tổng tồn, đảo phiếu nhập đã xuất một phần, ghi lùi ngày, nhấn lưu hai lần, mất kết nối khi ghi và lỗi ghi nhật ký. Không được có phiếu dở dang hoặc trừ kho hai lần.
- Kiểm tra tài khoản chỉ xem và tài khoản bị bỏ quyền trang. Thử đổi bộ lọc, chuyển trang 50/51, giữ vị trí khi đóng khung, in và xuất đủ dữ liệu, giao diện tại 1.680, 1.366 và 1.050 px.
- Khi sửa mã nguồn, chạy `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` và `npm run test:e2e` theo [quy ước dự án](../APP-PLAN.md). Dùng bộ dữ liệu giả lập cho kiểm thử tự động.

**Các quyết định còn mở.** Xác nhận kho đơn hay nhiều vị trí, có cần xuất lẻ theo lọ trong hộp, ai được duyệt phiếu điều chỉnh, khi nào được coi là đã mở hộp, và có sổ bổ sung sau 26/02/2026 hay không. Tạm để sau các nhu cầu chưa có căn cứ trong sổ như tính giá vốn, mua hàng, quét mã và tự động trừ kho theo máy.
