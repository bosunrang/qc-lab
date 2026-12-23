# Cách vận hành của 7 UserForm trong Quản lý kho.xlsm

**Đối chiếu ngày 15/12/2026** · Đọc thiết kế form, tên điều khiển, mã xử lý sự kiện VBA và dữ liệu lưu trong sổ. Không chạy macro. Các số dòng VBA bên dưới tính từ đầu mô-đun, kể cả các dòng `Attribute` ẩn trong trình soạn thảo.

## Người trực kho thao tác thế nào?

Sau khi đăng nhập, người dùng mở **Hệ thống quản lý kho** từ **Menu**. Trên cùng một màn hình, người dùng có thể tìm mặt hàng, ghi nhập hoặc xuất, xem lại giao dịch và mở ba cửa sổ **DS sản phẩm**, **Kho/HSD**, **Thẻ kho**. Cả ba đọc chung dữ liệu với màn hình chính.

| Nhu cầu | Mở ở đâu | Thao tác quyết định |
|---|---|---|
| Khai báo vật tư | Danh sách vật tư | Bấm một lần vào tên để sửa thông tin |
| Nhập lô hoặc xuất hàng | Hệ thống quản lý kho | Nhấp đúp mặt hàng để điền vào phiếu |
| Sửa một lần nhập xuất cũ | Danh sách giao dịch ngay trên form chính | Nhấp đúp dòng để nạp lại phiếu theo ID |
| Tìm nguyên nhân chênh tồn | Thẻ kho vật tư | Chọn mặt hàng rồi xem tất cả lô hoặc riêng một lô |
| Tìm lô cần xử lý | Theo dõi tồn kho và HSD | Lọc theo nhóm, tên, số lô, kỳ và trạng thái còn tồn |
| In sổ sử dụng | Form chính, chọn bộ lọc **Xuất** | Lập mẫu từ các dòng xuất đang hiển thị |

**Điểm quan trọng khi thiết kế QC Lab** là giữ được mạch làm việc này. Sau khi chọn một mặt hàng, người dùng cần thấy ngay lô, hạn và tồn, có thể xem lịch sử rồi quay lại tiếp tục ghi phiếu.

## 1. Hệ thống quản lý kho · `frm_Inventory_Management`

Form chính đặt bộ lọc ngày ở trên, danh sách tìm hàng bên trái, vùng nhập ở giữa và các nút thêm, cập nhật, xóa bên phải. Phía dưới có bộ lọc giao dịch, ô tìm kiếm và bảng lịch sử. VBA mở ba form nghiệp vụ phụ bằng `vbModeless` để có thể chuyển qua lại. Các nút chỉ mở form, chưa truyền sẵn mặt hàng hay lô đang chọn.

### Chọn hàng và ghi phiếu

1. Khi mở form, ngày ghi phiếu, từ ngày và đến ngày đều là hôm nay. Bộ lọc lịch sử mặc định là **Tất cả**. Muốn xem dữ liệu cũ cần đổi khoảng ngày và làm mới.
2. Gõ vào ô tìm hàng để lọc theo tên. Nhấp đúp một mặt hàng để điền tên và nhóm. Form xóa số lượng, hạn và tồn của lựa chọn trước rồi nạp lại thông tin theo loại giao dịch.
3. **Nhập** cho phép gõ số lô. Nếu đã có lần nhập cùng tên hàng và lô, form dò từ cuối sổ lên để lấy hạn dùng hợp lệ của dòng nhập gặp đầu tiên. Đây là thứ tự dòng ghi trong sổ, có thể khác thứ tự ngày giao dịch.
4. **Xuất** liệt kê lô còn tồn dương của mặt hàng. Khi có danh sách, form chọn sẵn lô đầu tiên theo thứ tự chữ và số của mã lô, rồi hiện hạn và số lượng tồn. VBA không so sánh hạn để chọn lô. Đổi loại giao dịch sẽ xóa số lượng và làm mới vùng chọn lô.
5. **Thêm** kiểm tra mặt hàng trong danh mục, ngày, loại, lô và số lượng dương. Nếu xuất vượt tồn của lô thì dừng. Trường hạn có thể để trống. Hạn đã qua hiện nền đỏ, còn 0–30 ngày hiện nền vàng. Thủ tục thêm không chặn riêng lô quá hạn.
6. Mỗi lần thêm tạo **một dòng cho một mặt hàng và một lô**. File sinh ID giao dịch, lấy ĐVT, mã hàng, nhóm từ danh mục, ghi `In_Out`, ghi nhật ký, cập nhật tồn, nạp lại lịch sử và Dashboard.

### Tìm, sửa và xóa giao dịch

- Bộ lọc **Tất cả / Nhập / Xuất** dùng cho danh sách lịch sử, độc lập với ô chọn loại trên phiếu. Ô tìm trong lịch sử tra tên, mã hàng, nhóm hoặc số lô. Hai mốc ngày đều được tính.
- Nhấp đúp một giao dịch sẽ nạp ID ẩn và thông tin dòng đó vào vùng nhập. Có thể xem lại lô đã hết hàng. Với dòng xuất của lô đã cạn, file thông báo đang chỉnh sửa lịch sử.
- **Cập nhật** tìm dòng bằng ID. Nếu vẫn cùng hàng và lô, file loại ảnh hưởng của giao dịch cũ, tính lại với số mới, chặn tồn âm rồi hỏi xác nhận. Nếu chuyển sang hàng hoặc lô khác, đoạn kiểm tra chỉ tính tồn ở nơi mới. Khi bỏ một lần nhập khỏi lô cũ, lô đó có thể bị âm. Đoạn ghi sửa cũng không cập nhật lại ĐVT, mã và nhóm ở cột D–F.
- **Xóa** dùng dòng đang chọn trong danh sách. File tính tồn sau khi đảo giao dịch, chặn nếu âm và hỏi xác nhận trước khi xóa dòng. **Xóa toàn bộ** yêu cầu quyền quản trị. Các phép kiểm tra tồn này dùng số dư chung của lô, chưa kiểm lại số dư sau từng ngày nếu ghi lùi ngày.

*Đối chiếu* · `Show_In_Out_Data`, `Load_Lot_For_Export`, `Update_Lot_Info` và các sự kiện chọn dòng, thêm, sửa, xóa ở dòng 19–920. Ba nút mở form ở dòng 1280–1290. `Mod_Stock_Cache` dòng 14–201 tính tồn theo tên hàng và số lô.

## 2. Danh sách vật tư · `frm_Product_Master`

- Bảng đọc `Product_Master!A:E`, ẩn ID và hiển thị **Tên vật tư, ĐVT, Mã hàng, Nhóm**. Danh sách sắp theo tên. Gõ để lọc theo tên, bấm một dòng để đưa dữ liệu vào bốn ô sửa. Sổ cũ không có trường đơn vị cung cấp riêng.
- **Thêm** bắt buộc có tên, cấp ID bằng ID lớn nhất cộng một, kiểm tra trùng theo cặp tên và mã sau khi bỏ khoảng trắng hai đầu và bỏ qua hoa thường.
- **Sửa** tìm theo ID. Khi đổi tên, file đếm dòng liên quan, thông báo và sau xác nhận đổi tên ở cột C trong `In_Out`. Các cột ĐVT, mã và nhóm trên giao dịch cũ vẫn giữ giá trị đã ghi.
- **Xóa** bị chặn nếu tên đang có giao dịch. **Xóa toàn bộ** cần quyền quản trị và sổ giao dịch trống. **Nhập Excel** dành cho quản trị viên, đọc sheet đầu từ dòng 2, lấy cột B–E và cấp lại ID. Việc kiểm tra trùng so với danh mục có sẵn diễn ra trước khi ghi cả đợt.

**Điểm dễ nhầm** · Form kiểm tra trùng bằng tên và mã, nhưng khi lập phiếu, bộ tra cứu chỉ lấy bản ghi đầu tiên cho mỗi tên. Trong dữ liệu hiện tại, 80 mặt hàng có 80 tên khác nhau, chỉ có 4 giá trị mã hàng và cả 80 dòng có mã hàng giống nhóm. Không thể dùng riêng cột mã cũ để xác định mặt hàng hoặc suy ra nhà cung cấp.

*Đối chiếu* · `frm_Product_Master` dòng 26–580, `Mod_Product_Cache` dòng 12–74 và 135–200.

## 3. Thẻ kho vật tư · `frm_Stock_Card`

Khi mở, hai mốc ngày để trống. Nhấp đúp mặt hàng sẽ hiện mã và ĐVT, nạp **ALL** cùng các lô từng phát sinh, kể cả lô đã hết. Chọn một lô sẽ hiện hạn từ lần nhập có hạn gần cuối sổ nhất và tính lại thẻ. Chọn **ALL** để xem tồn cộng dồn của mặt hàng qua tất cả lô.

Khi có đủ hai ngày hợp lệ, các giao dịch trước kỳ tạo tồn đầu. Trong kỳ, mỗi dòng hiển thị ngày, lô, nhập, xuất và tồn ngay sau giao dịch. Thẻ sắp theo ngày tăng dần và giữ thứ tự dòng với các giao dịch cùng ngày. Thiếu một trong hai mốc thì tính toàn bộ lịch sử. Nút xuất tạo workbook mới có sheet `The_Kho`.

**Ví dụ đối chiếu được trong file** · Mặt hàng ISE STANDARD HIGH ở `Product_Master!B56`, lô `78251101`, hạn 30/11/2031.

| Dòng In_Out | Ngày | Nhập (hộp) | Xuất (hộp) | Còn lại (hộp) |
|---|---|---:|---:|---:|
| 105 | 13/11/2025 | 10 | — | 10 |
| 171 | 31/12/2025 | — | 2 | 8 |
| 240 | 07/01/2026 | — | 1 | 7 |
| 390 | 13/02/2026 | — | 1 | 6 |

Xem riêng tháng 01/2026 sẽ có tồn đầu 8 hộp, xuất 1 và tồn cuối 7. Xem toàn kỳ còn 6 hộp, khớp `Dashboard!G63`.

**Điểm cần kiểm tra trực tiếp trong Excel** · Nút **Refresh** trong thiết kế có tên `cmd_Refresh`. Mã thẻ kho lại có `cmb_Show_Click`, không thấy `cmd_Refresh_Click`. Vì vậy chưa thể xác nhận nút này nạp lại dữ liệu sau khi chỉ đổi ngày. Nhấp đúp mặt hàng và đổi lô đều có lệnh gọi `Load_Stock_Card`.

*Đối chiếu* · Thiết kế `frm_Stock_Card/i558`, mã form dòng 15–135, 144–330 và 338–520.

## 4. Theo dõi tồn kho và HSD · `frm_Inventory_HSD`

Form này dùng để rà nhiều mặt hàng và nhiều lô cùng lúc. Khi mở, hai ô ngày và ô tìm đều trống, nhóm được đặt là **ALL**. Danh sách nhóm lấy từ cột E của danh mục. Số liệu lại lấy trực tiếp từ `In_Out`.

- Dùng **ALL LOT** để xem cả lô đã cạn hoặc **LOT còn tồn** để chỉ xem lô có tồn cuối lớn hơn 0. Gõ tên hoặc số lô, đổi nhóm hay đổi tùy chọn đều nạp lại bảng. Sau khi chọn khoảng ngày, bấm **Refresh**.
- Form gộp theo **tên hàng + nhóm + số lô**. Nếu cùng một tên và số lô được ghi với hai nhóm, form có thể tách thành hai dòng trong khi ô tồn ở phiếu tính chung.
- Với đủ hai ngày hợp lệ, form kiểm tra thứ tự ngày rồi tính **tồn cuối = tồn đầu + nhập trong kỳ − xuất trong kỳ**. Khoảng ngày lọc giao dịch. Hạn vẫn so với ngày máy tính khi xem, kể cả khi tra kỳ cũ.
- Bảng có 11 cột gồm STT, tên, nhóm, lô, HSD, tồn đầu, nhập, xuất, tồn cuối, trạng thái và số ngày còn lại. Số lượng bằng 0 được hiển thị bằng dấu gạch. Hạn đã qua báo **Hết HSD**, còn 0–30 ngày báo **Cận HSD**, trên 30 ngày báo **OK**. Thiếu hạn cũng hiện **OK** và để trống số ngày.
- Nút xuất lấy các dòng đang hiện, tạo workbook mới có sheet `Kho_HSD_Report`.

*Đối chiếu* · `LoadGroupList`, `LoadInventoryHSD` và `cmb_Export_Click`, dòng 15–480.

## 5–7. Ba form hỗ trợ

| Form | Cách vận hành |
|---|---|
| `frm_Login` | Khi mở sổ, file chuẩn bị trang tài khoản và nhật ký, bảo vệ các sheet, ẩn dữ liệu nội bộ rồi mở đăng nhập. Enter chuyển từ tên sang mật khẩu, sau đó gửi đăng nhập. Khi thành công, file áp dụng quyền, nạp dữ liệu hàng và tồn vào bộ nhớ, làm mới Dashboard. Sau 5 lần sai, VBA lưu và đóng sổ. Đăng xuất đưa người dùng về form đăng nhập. |
| `frm_Users_Management` | Chỉ quản trị viên được mở. Tạo mới mặc định vai trò USER và đang hoạt động. Bấm dòng để sửa họ tên, quyền và trạng thái, tên đăng nhập bị khóa. Form chặn tự vô hiệu hóa, tự xóa và xóa tài khoản quản trị cuối cùng. Nút làm trống đưa form về trạng thái thêm mới. |
| `Calendar` | Mở theo ô gọi lịch, mặc định tháng hiện tại, có nút lùi và tiến tháng, danh sách năm từ 20 năm trước đến 20 năm sau và đánh dấu hôm nay. Chọn ngày trả về đúng ô theo định dạng `dd/mm/yyyy` rồi đóng lịch. Các form dùng chung lịch cho ngày giao dịch, hạn dùng và khoảng lọc. |

Có hai đường mở danh mục trong mã. `Mod_Menu.Goi_frm_Product_Master` kiểm tra quyền quản trị, còn nút **DS sản phẩm** ở form chính gọi thẳng `frm_Product_Master.Show`. Các thủ tục thêm, sửa, xóa từng mặt hàng không có cùng bước kiểm tra quyền quản trị với nhập hàng loạt và xóa toàn bộ. Cần xem xét riêng quyền từng thao tác khi thiết kế app.

*Đối chiếu* · `ThisWorkbook` dòng 9–29, `Mod_Menu`, `Mod_Auth` dòng 13–145, `frm_Login` dòng 11–113, `frm_Users_Management` dòng 13–243, `Calendar` dòng 20–232 và `Mod_Calendar.ShowCalendar`.

## Từ giao dịch đến báo cáo và sổ sử dụng

**Xuất bảng nhập xuất** lấy danh sách đang hiển thị trên form chính, tạo workbook mới có sheet `InOut_Report`. Dòng 4 là tiêu đề, dữ liệu từ dòng 5, cột A–J tương ứng `In_Out!B:K`. Bản xuất không mang theo ID giao dịch hoặc khóa kiểm tra trùng.

**Nhập giao dịch từ Excel** yêu cầu quyền quản trị. VBA đọc sheet đầu từ A2 đến J, sắp theo ngày, kiểm tra tên, lô, ngày, loại và số lượng. File lấy trị tuyệt đối của số lượng, loại dòng bằng 0, bỏ dòng trùng hoặc xuất vượt số dư đang tính. Khóa trùng gồm ngày, tên, lô, loại và số lượng định dạng một chữ số thập phân. Các dòng được chấp nhận được ghi vào `In_Out!A:L`. Đường nhập này lấy trực tiếp tên, ĐVT, mã, nhóm từ file nguồn và không bắt buộc khớp danh mục. Thao tác thêm tay không ghi khóa trùng cột L.

**Lập sổ sử dụng** chỉ thực hiện khi chọn bộ lọc **Xuất** trên form chính. VBA xóa vùng mẫu cũ và ghi từ dòng 10 của `Report`, mỗi dòng xuất đang hiển thị tạo một dòng in. Mẫu A4 ngang dành 14 dòng cho trang đầu, 24 dòng cho mỗi trang tiếp theo, có phần kiểm tra và ký tên.

| Cột Report | Nội dung VBA ghi |
|---|---|
| A–C | STT, tên hàng, số lô |
| D | Ngày xuất được điền vào ô “Ngày đưa vào sử dụng (Ngày mở nắp hộp)” |
| E | Hạn dùng của dòng xuất |
| F–H | Để trống kết quả QC, người thực hiện, ngày kết thúc sử dụng |
| I | Ghi cố định “Đạt” vào ghi chú |

Trong 255 dòng xuất có **49 dòng xuất nhiều hơn 1 hộp**. Chẳng hạn dòng 171 xuất 2 hộp nhưng chỉ tạo 1 dòng in. Sổ này không ghi nhận độc lập ngày mở từng hộp. Chữ “Đạt” trong cột I cũng không chứng minh đã có kết quả QC. Cần tách hai việc xuất kho và xác nhận sử dụng nếu muốn truy vết từng hộp.

*Đối chiếu* · `frm_Inventory_Management` dòng 927–1109, 1114–1271 và 1292–1294, `Mod_Import_In_Out` dòng 138–389, `Report!A9:I9`.

## Đối chiếu số liệu và Dashboard

Dữ liệu ghi nhận từ **24/06/2025 đến 26/02/2026**. Tất cả đều tính bằng hộp. Dưới đây là số liệu lưu trong file, chưa đối chiếu với kiểm kê thực tế.

| Phạm vi | Dòng nhập | Dòng xuất | Nhập (hộp) | Xuất (hộp) | Còn (hộp) |
|---|---:|---:|---:|---:|---:|
| Toàn bộ `In_Out!A2:L423` | 167 | 255 | 627 | 391 | **236** |
| Tên khớp với `Product_Master!B2:B81` | 163 | 248 | 608 | 378 | **230** |
| Tên chưa khớp | 4 | 7 | 19 | 13 | **6** |

Dashboard duyệt từng tên trong danh mục để lập bảng tổng hợp ở `B9:G88`. Với `J5` và `L5` đều là “Tất cả”, cột G cộng lại đúng 230 hộp. Ba tên dưới đây có trong sổ nhưng không khớp nguyên tên trong danh mục sau khi bỏ khoảng trắng hai đầu và bỏ qua hoa thường.

| Tên ghi trong In_Out | Dòng cần kiểm tra |
|---|---|
| 04880285214 Cell Wash Solution I/NaOH-D | 106, 147, 155, 201, 241, 359, 367, 368, 383 |
| 04489357190 NACL 9% DIL, COBAS C | 272 |
| 07190794190 CK 200 Tests,cobas c/Integra | 394 |

Chênh lệch 6 hộp xuất phát từ phạm vi tổng hợp. Chưa có căn cứ kết luận thất thoát hoặc tự ghép các tên gần giống. Ngoài ra, `In_Out` có ngày giao dịch sau HSD tại dòng 4 (nhập), 11 và 30 (xuất). Cần kiểm chứng ngày trên chứng từ trước khi diễn giải.

**Cảnh báo hạn** ở `Dashboard!I9:L47` quét toàn bộ giao dịch ngay cả khi bảng tồn bên trái đang lọc tháng hoặc năm. Trong 97 cặp mặt hàng và lô, có 64 cặp còn tồn. Tính đến 15/12/2026, 29 lô đã quá hạn, 6 lô còn 0–30 ngày, 4 lô còn 31–90 ngày và 25 lô còn trên 90 ngày. Ô “Sắp hết hạn” tại `D5` đếm **39 lô**, gồm cả 29 lô đã quá hạn. Con số này khác với số lô mang trạng thái “Cận HSD” trên form Kho/HSD.

*Đối chiếu* · `Sheet5.Worksheet_Change`, `Mod_Dashboard.Parse_Period_Filter`, `Scan_In_Out_Full`, `Build_Stock_Output` và `Build_HSD_Output`.

## Điều nên giữ khi hoàn thiện QC Lab

1. **Giữ ngữ cảnh khi làm việc.** Chọn hàng một lần, thấy lô, hạn, tồn và có thể xem thẻ kho rồi quay lại phiếu đang nhập.
2. **Dùng cùng dữ liệu cho mọi báo cáo.** Liên kết bằng ID ổn định, cảnh báo rõ các tên chưa khớp, ghi rõ kỳ tính tồn và mốc xét hạn.
3. **Giúp người dùng chọn đúng lô.** Gợi ý lô đủ điều kiện có hạn gần nhất, hiện tồn trước và sau khi ghi. Khi sửa hoặc ghi lùi ngày, kiểm lại các lô liên quan theo thứ tự thời gian.
4. **Ghi nhận đúng thời điểm sử dụng.** Có thể lấy thông tin từ phiếu xuất để điền trước mặt hàng và lô. Ngày mở, người thực hiện và kết quả QC cần được xác nhận từ nghiệp vụ thực tế.

Đây là ghi nhận về file tham khảo và gợi ý thiết kế. Không có thay đổi mã ứng dụng hay chuyển dữ liệu vào kho trong lần đối chiếu này.
