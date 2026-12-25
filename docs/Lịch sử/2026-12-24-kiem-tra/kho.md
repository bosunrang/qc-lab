# Kho vật tư & hoá chất

[Trở về tổng hợp](README.md) · [Ca thử tự chạy](kho.mjs) · 2 P1, 4 P2

Đã đối chiếu 20 tệp trong `app/renderer/pages/inventory/`, trang InventoryPage, nhóm truy vấn và miền nghiệp vụ inventory, IPC, các đoạn liên quan của lược đồ, phân quyền, sao lưu và hợp đồng dữ liệu. Các ca dùng SQLite trong bộ nhớ, ExcelJS và hàm biểu mẫu gốc với hook giả lập. Đường dẫn dưới đây tính từ `app/`.

## K01 · P1 · Sai hạn lần nhập đầu không có đường sửa

Nhập lô A với hạn 31/12/2099 thay vì 02/01/2025. Sửa phiếu nhập bị chặn. Sau khi xoá phiếu duy nhất, số tồn mất nhưng hạn cũ vẫn buộc áp dụng khi nhập lại. Nếu tiếp tục theo hạn đó, phiếu xuất ngày 03/01/2025 được chấp nhận. Hệ thống không biết hạn in trên bao bì, rủi ro nằm ở việc không thể hiệu chỉnh sai sót đã nhận diện.

- Vị trí `main/db/inventory.ts:118–129,187–214`, `renderer/pages/inventory/MovementEditor.tsx:43,60,66,175`.
- Nên có nghiệp vụ sửa hạn riêng với lý do, người duyệt và lịch sử. Khi chưa có phát sinh phụ thuộc, cho phép sửa ngay. Khi đã có, liệt kê các lần dùng, xuất và kỳ kiểm kê chịu tác động để xử lý.

## K02 · P1 · Đổi ngày làm đổi lô đang xuất

Chọn B khi A gần hết hạn hơn. Nhập số lượng 3 và ghi chú “Lô B”, đổi ngày từ 03/01 sang 02/01. Cả `out` và `dispose` chuyển sang A dù B vẫn đủ điều kiện, còn nguyên số lượng và ghi chú. Có thể trừ tồn nhầm lô. Đã chạy trực tiếp logic biểu mẫu, chưa thao tác bấm lưu ca này trên Electron.

- Vị trí `renderer/pages/inventory/MovementEditor.tsx:55–59,127,163–165,180–183`.
- Chỉ tự gợi ý theo hạn khi chưa chọn. Giữ lựa chọn hợp lệ qua thay đổi ngày. Nếu lô không còn hợp lệ, bỏ chọn và yêu cầu người dùng chọn lại trước khi lưu.

## K03 · P2 · Hiển thị “Có thể xuất” ở ngày đã chốt

Sau khi chốt kiểm kê hôm nay 10 hộp, hai màn hình chi tiết vẫn tính có thể xuất 10. Ghi phiếu xuất 1 bị chặn đúng. Sai ở hướng dẫn cho người dùng, chưa ghi nhận sai tồn thực.

- Vị trí `main/domain/inventory.ts:34–36,163–181`, `renderer/pages/inventory/CatalogDetail.tsx:42,65`, `Details.tsx:75`, `MovementEditor.tsx:54–56`.
- Tách tồn thực khỏi số được xuất theo ngày. Dùng chung điều kiện khoá và số dư tối thiểu giữa chi tiết và phiếu xuất.

## K04 · P2 · Tên tiếng Việt nhìn giống nhau có thể tách đôi tồn

Tạo “Vật tư A” dưới dạng Unicode NFC, đưa cùng tên dạng NFD vào Excel. Xem trước báo một hàng mới. Nhập tay cũng tạo được bản thứ hai. Cùng lô A có tồn 4 và 6 riêng, chốt một bên vẫn xuất được bên kia.

- Vị trí `main/db/inventory.ts:66–72`, `main/db/inventory-import.ts:12–24`, `main/domain/inventory-workbook.ts:23`.
- Chuẩn hoá NFC khi so khớp tên, tên cũ và đơn vị. Báo rõ danh sách trùng hiện có để đối soát trước khi hợp nhất, giữ mọi giao dịch gốc.

## K05 · P2 · Nháp kiểm kê không có lối kết thúc

Kho một lô, lập hai nháp cùng ngày rồi chốt một. Bản còn lại không chốt được, không thể chuyển ngày, bỏ hết dòng rồi lưu cũng bị chặn. Thiếu thao tác huỷ nháp.

- Vị trí `main/db/inventory-counts.ts:46–56`, `main/domain/inventory.ts:77–87`, `renderer/pages/inventory/CountEditor.tsx:45–49,126`, `StockCounts.tsx:145–147`.
- Cho phép huỷ nháp có ghi nhận lý do và người thao tác. Khi chốt, báo những nháp khác bị ảnh hưởng.

## K06 · P2 · Yêu cầu sửa phiếu đã khoá bị treo

Kỹ thuật viên vẫn gửi được yêu cầu sửa phiếu đã chốt kiểm kê. Lần tiếp theo báo “Phiếu đang chờ xử lý”. Nếu giữ nguyên phiếu, quản trị viên thiếu thao tác từ chối hay kết thúc yêu cầu.

- Vị trí `renderer/pages/inventory/Details.tsx:116–123,175–176`, `main/db/inventory.ts:248–252`, `shared/qc-api.d.ts:1078–1088`.
- Phân biệt đề nghị điều chỉnh sau chốt với sửa phiếu gốc, có kết quả chấp nhận, từ chối hoặc chuyển sang phiếu bù, kèm lý do.

## Cần thống nhất với đơn vị sử dụng

- Mẫu tồn kho 11 cột hiện hành bỏ đơn vị và trạng thái ngừng dùng. Dòng hàng đã ngừng còn 10 hộp chỉ hiện 10 và “Còn hạn”. Xem `renderer/pages/inventory/reports.ts:12–16`, `InventoryPage.tsx:213–218`. Đề nghị bổ sung hai trường khi duyệt mẫu.
- Hai lệnh quản trị cũ vẫn cho kiểm kê trực tiếp tạo lô mới từ kho rỗng và lập giao dịch đảo hôm nay cho phiếu xuất trước ngày chốt. Tồn hiện tại từ 7 thành 10 và số đã chốt vẫn là 7. Xem `main/db/inventory.ts:116–129,254–286`. Đây là giao dịch sau chốt. Cần xác nhận có tiếp tục hỗ trợ hai luồng này qua API hay chỉ giữ quy trình trên màn hình.

