# Rà soát 7 bước Khắc phục sự cố · QC Lab

Ngày 28/12/2026 · Bản làm việc sau khi dọn giao diện NCE

**Ưu tiên sửa việc tách sự cố và việc xác nhận dữ liệu khác với dữ liệu người dùng vừa xem.** Cả hai đều đi đến trạng thái đã duyệt đóng trong thử nghiệm. Chưa sửa mã sản phẩm hay dữ liệu vận hành.

## Phạm vi kiểm tra

- Đọc mã giao diện, kiểm tra dữ liệu, phân quyền, quyết định, lịch sử và đường ghi SQLite. Đối chiếu [kế hoạch ứng dụng](../../APP-PLAN.md), [thiết kế NCE](../../Nghiệp%20vụ/NCE-REDESIGN-2026-10-12.md) và [kế hoạch NCE/CAPA](../../Nghiệp%20vụ/NCE-PLAN-2026-09-27.md).
- Đã chạy 277 kiểm thử NCE hiện có, tất cả đạt. Thử thêm 30 lượt trên SQLite tạm qua hàm xử lý của ứng dụng, gồm tình huống đối chứng và thử lại. Kiểm tra trực tiếp trạng thái phân tầng trên Electron bằng hồ sơ riêng.
- [Nhật ký các lượt thử](ket-qua.txt) dùng mã A đến AD. Mỗi lượt dùng một cơ sở dữ liệu độc lập. Các lượt R và W thử lại cùng tình huống hạn hoàn thành. AD có hai kết nối ghi xen kẽ, cùng một tệp SQLite. Đây là thử nghiệm tại máy chính, chưa mô phỏng độ trễ qua hai máy LAN vật lý. Lượt AD đi qua xử lý của ứng dụng, không đo thao tác nhấn nút đúng lúc giao diện tự tải lại.
- Các ngày ví dụ thuộc tháng 9/2026 nếu không ghi khác. Mức ưu tiên dựa trên khả năng làm sai hồ sơ hoặc làm người dùng hiểu sai. Cần đối chiếu SOP áp dụng tại đơn vị trước khi thay đổi quy tắc chuyên môn.

## Bốn vấn đề nên sửa trước

### 1. Hai lần bị loại liên tiếp có thể cùng thoát yêu cầu CAPA

**Bước 1, 5, 6 và 7 · S, U.** Cùng xét nghiệm có QC bị loại ngày 02 và 03, sau đó đạt ngày 04. Hàng chờ đề nghị gắn lần thứ hai nhưng vẫn cho lập hồ sơ riêng. Cả hai hồ sơ được chọn xử lý nhanh, dùng chung lần xác minh ngày 04 và được người độc lập duyệt đóng. Cơ sở dữ liệu lưu hai mốc cắt cho cùng xét nghiệm, ngày và mã lần chạy.

Máy chính chỉ chặn lần hỏng chưa thuộc hồ sơ nào. Điều kiện CAPA lại chỉ xét lần hỏng gắn thêm trong chính hồ sơ. Cần kiểm tra sự kiện đang mở khi lập và khi cho hoạt động trở lại theo D-01. Nếu SOP cho phép tách sự kiện, phải có căn cứ phân biệt và đối chiếu cả hai hồ sơ. Giữ đường riêng cho điểm bổ sung sau khi đóng.

Mã liên quan gồm `NceOverview.tsx:219–226`, `nce-handlers.ts:395–401, 518–532, 963–964` và `tier.ts:47–52`.

### 2. Xác nhận lần QC có giá trị khác bản xem trước

**Bước 5 · F, AD.** Máy A xem trước 100. Máy B huỷ do nhập nhầm, nhập lại 103 cùng ngày, mức và mã lần chạy. Phiên bản hồ sơ vẫn là 4. Cả hai giá trị đều đạt. A xác nhận theo yêu cầu cũ, bản ghi nhận điểm 103 và hồ sơ đóng được.

Máy chính có kiểm tra lại điểm hiện tại nhưng mã xác nhận mốc cắt chỉ xuất hiện khi có thay đổi kết luận liên quan. Cần gắn bản xem trước với danh sách điểm thực tế, mức, lô, giá trị và kết luận. Nếu khác khi ghi, trả về bản mới để người có quyền xem lại. Giữ nội dung họ đã nhập.

Mã liên quan gồm `DossierRelease.tsx:145` và `nce-handlers.ts:429–430, 442–459, 917, 945`.

### 3. Quyết định ảnh hưởng bệnh nhân tự mở rộng sang lần chạy chưa xem

**Bước 4 · K, AD.** Khi mở hồ sơ chỉ có 1 lần QC. Kết nối khác thêm 2 lần. Gửi quyết định từ phiên bản cũ vẫn thành công. Phạm vi đã rà soát được ghi thành 3 lần, đến ngày 04. Hồ sơ đi qua bước duyệt.

Cần so sánh phạm vi hiển thị lúc người dùng rà soát với phạm vi tính lại tại lúc ghi. Khi có thay đổi, nêu các lần tăng hoặc giảm và yêu cầu xác nhận lại. Máy chính vẫn tự tính phạm vi.

Mã liên quan gồm `DossierImpact.tsx:110–117`, `nce-handlers.ts:824–838` và `patient-impact.ts:107–137`.

### 4. Thay điểm đạt thành điểm bị loại vẫn dùng được đánh giá trước đó

**Bước 3, 4 và 5 · B, I, V.** Sau khi đã xác minh kỹ thuật và ghi ảnh hưởng bệnh nhân, thay kết quả 101 ngày 03 bằng 108 khiến lần này bị loại. Gắn vào hồ sơ còn mở. Hệ thống chỉ báo thiếu lần chạy lại và cho phép hoạt động trở lại bằng QC ngày 04. Lần bị loại vẫn được giữ và CAPA vẫn bắt buộc khi nộp.

Phạm vi rà soát so theo ngày và mã lần chạy. Lần bị loại gắn lúc còn mở không tăng bộ đếm bằng chứng bổ sung như khi đã cho hoạt động trở lại. Nên yêu cầu đối chiếu lại hai đánh giá khi có điểm bị thay làm đổi kết luận hoặc có lần hỏng mới sau xác minh.

Mã liên quan gồm `nce-handlers.ts:553–593`, `gates.ts:134–143` và `patient-impact.ts:132–137`.

## Sáu vấn đề tiếp theo

| Mục | Bước và lượt thử | Kết quả tái hiện | Đề xuất và nơi kiểm tra |
|---|---|---|---|
| 5 | 6–7 · M, AA | Hành động hoàn thành ngày 03. QC bị loại ngày 04. Kết luận hiệu quả ngày 05, trước QC xác minh ngày 07. Danh sách đối chiếu trống dù tiêu chí ghi không tái diễn 1-3s. Vẫn đóng được. | Tách ngày thực hiện hành động, thời điểm bắt đầu theo dõi và ngày đủ bằng chứng. Không kết luận hiệu quả trên khoảng theo dõi chưa bắt đầu. Xem `nce-capa.ts:22–33`, `actions.ts:132–149`, `nce-handlers.ts:841–859`. |
| 6 | 3, 5 và 7 · A | Đã cho hoạt động lại ngày 03. Ghi đánh giá kỹ thuật mới dùng nhóm QC kết thúc ngày 04. Hệ thống chấp nhận và đóng hồ sơ. Nếu chọn cùng nhóm trước khi cho hoạt động lại thì hệ thống chặn mốc ngày 03. | Phân biệt bằng chứng bổ sung sau quyết định với căn cứ có trước quyết định. Không để bản mới thay thế ngầm căn cứ cũ. Xem `nce-handlers.ts:410–412, 805–815, 984–991`. |
| 7 | 4 và 7 · L, Z | Hồ sơ đã đóng, phiên bản 8. Nhập hồi cứu ngày 03 khiến phạm vi hiển thị từ 1 thành 2 lần. Thử khác làm đổi cả mốc QC đạt cuối. Quyết định gốc vẫn nguyên vẹn. | Hiển thị phạm vi đã chốt mặc định. Nếu cần đối chiếu dữ liệu hiện tại, ghi rõ phạm vi mới và các thay đổi. Xem `nce-handlers.ts:142–153, 182–190` và `DossierImpact.tsx:125–140`. |
| 8 | 6 · C, O và Electron | Nguy cơ cao, chọn xử lý nhanh. Tiêu đề báo “Đã phân tầng”, thanh bước báo “Xử lý nhanh” trong khi bảng báo buộc CAPA. Căn cứ 1 ký tự và lý do 1 ký tự cũng lọt qua kiểm tra hiển thị khi còn mở. Khi nộp, máy chính có chặn. | Dùng cùng điều kiện phân tầng, độ dài tối thiểu và lý do bắt buộc CAPA cho cả tiêu đề, thanh bước và nút lưu. Xem `workflow.ts:128–134`, `CapaWorkflow.tsx:32, 66–71`, `tier.ts:63–69`. |
| 9 | 3 và 7 · Q | Khi chuyển sang “Không áp dụng” định lượng, các ô bị ẩn vẫn đi vào bản chính thức. Lịch sử hiện TEa 11,234, Bias nền 0,9 và SD 2,414 bên cạnh “Không áp dụng”. | Chỉ ghi các giá trị thuộc cách đánh giá đã chọn. Giữ giá trị tạm trong bản nháp nếu cần chuyển lại. Xem `DossierTechnical.tsx:152–159, 187–192`, `technical-assessment.ts:231–233`, `presentation.ts:166–177`. |
| 10 | 1 và 6 · R, W | Hạn tự động 09/09, đổi tay sang 15/09 rồi chọn lại 09/09. Khi chuyển CAPA, hạn bị dời tới 02/10 dù đã có lịch sử chỉnh tay. | Lưu nguồn của hạn hoàn thành. Chỉ tự gia hạn khi người dùng đang chọn chế độ tự động. Xem `nce-handlers.ts:638–641` và yêu cầu A2 trong thiết kế NCE. |

## Bốn hành vi cần chốt theo SOP

Các mục dưới đây chưa tính vào 10 vấn đề trên.

- **Bước 1 và 5, H.** Nguồn khác IQC có thể vừa ghi đã dừng hoặc giữ kết quả vừa chọn không phải dừng dịch vụ. Giữ kết quả và dừng dịch vụ có thể khác nhau. Nên làm rõ hai ý khi ghi nhận.
- **Bước 2, N và AC.** Kỹ thuật viên có thể đổi “Đạt” sang “Không áp dụng” kèm lý do sau khi cho chạy lại. Đổi sang “Bất thường” thì bị chặn nếu thiếu quyền. Cần xác định các mục quan trọng cần người có thẩm quyền xác nhận lại khi miễn kiểm tra.
- **Bước 4 và 6, E.** Đã đánh giá CAPA hiệu quả rồi ghi mới 2 kết quả bệnh nhân cần sửa. Hệ thống vẫn nhận đánh giá hiệu quả trước đó và cho đóng. Nên đối chiếu lại nếu số liệu mới làm thay đổi phạm vi hoặc tiêu chí hành động.
- **Bước 7, D.** Người đứng tên phụ trách hành động vẫn duyệt đóng được khi một người khác ghi hoàn thành và họ không tham gia vai trò nào khác. Kế hoạch cũ nhắc chủ hành động, còn D-09 tập trung vào người hoàn thành. Cần chọn rõ quy tắc độc lập theo SOP. Không mở rộng chặn quyền khi chưa có căn cứ.

## Kiểm tra đối chứng

- P đã chặn ghi đè khi phiên bản hồ sơ thay đổi.
- T đã tạm dừng khi kết luận lại là chưa kiểm soát và yêu cầu đánh giá ảnh hưởng mới.
- Y đã chặn kết luận không ảnh hưởng thiếu giải trình khi chưa tính ngưỡng.
- AB đã chặn đổi kết luận không hiệu quả sang hiệu quả nếu chưa bổ sung hành động mới.
- AC đã chặn kỹ thuật viên tự xác nhận thay đổi bất thường sau khi cho chạy lại.

Các tệp giao diện nằm trong `app/renderer/pages/actions/`. Tệp xử lý chính nằm trong `app/main/ipc/`, `app/main/db/` và `app/main/domain/nce/`. Số dòng theo bản đang rà soát.
