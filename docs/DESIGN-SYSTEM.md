# Hệ thiết kế QC Lab — Clinical Precision

Cập nhật ngày 19/12/2026. Nguồn giá trị dùng chung là
`app/renderer/styles/tokens.css` cho giao diện; thang chữ của mẫu in nằm ở
`app/main/domain/report-typography.ts`. Các quy tắc giao diện được khoá bằng
`app/tests/design-system.test.mjs` (chạy qua `npm test`). Khi tài liệu và
tokens.css lệch nhau, tokens.css đúng — sửa tài liệu.

## Cấu trúc token

`tokens.css` có ba lớp, đọc từ trên xuống:

| Lớp | Nội dung | CSS trang được dùng? |
| --- | --- | --- |
| 1. Primitive | Dải màu (`--teal-500`, `--gray-200`, `--ink-*`, `--dark-*`), thang chữ, lưới khoảng cách, bo góc | Màu: **không**. Thang (`--text-*`, `--weight-*`, `--leading-*`, `--tracking-*`, `--space-*`, `--radius-*`): có |
| 2. Vai trò | Bề mặt, viền, chữ, accent, trạng thái, sidebar, bóng đổ, focus | Có — đây là màu được dùng |
| 3. Component | Chiều cao control/hàng bảng, badge, modal, icon, z-index, chuyển động | Có |

Lớp 4 "bí danh tạm" (91 tên đồng nghĩa, 820 chỗ dùng) đã xoá ngày
2026-09-25. Không khai tên đồng nghĩa cho token đã có.

## Các thang

| Nhóm | Giá trị | Token |
| --- | --- | --- |
| Cỡ chữ | chữ phụ 13, bảng/nhãn/bộ lọc 13.5, nội dung/control 14, tiêu đề 16 / 20 / 24, KPI 30px | `--text-xs/sm/base/md/lg/xl/2xl` |
| Độ đậm | 400 / 500 / 600 / 700 (4 độ đậm, mỗi độ đậm có tệp Latin và tiếng Việt) | `--weight-normal/medium/semibold/bold` |
| Dãn dòng | 1 / 1.15 / 1.3 / 1.4 / 1.55 | `--leading-none/display/heading/snug/body` |
| Giãn chữ | −0,03 / −0,02 / −0,01 / 0,01 em | `--tracking-display/tight/heading/label` |
| Giãn chữ theo vai trò | nhãn in hoa 0,06 em, đầu cột 0,02 em | `--title-overline-tracking`, `--table-head-tracking`, `--table-head-tracking-sm` |
| Tiêu đề | trang 24, hero 24, khung phân tích phóng to 20, panel 16, khối con 14, thẻ 13.5, overline 13 | `--title-page/hero/expanded/panel/sub/card/overline` |
| Thanh điều hướng | mục 14 px, nhãn nhóm, dòng cổng/phiên bản và hạn dùng giấy phép 11 px, icon 18 × 18 px, nét 1.8 | `--text-base`, `--sidebar-group-font-size`, `--icon-sidebar` |
| Chiều cao mục điều hướng | 44 px; cửa sổ thấp hơn 940 px thì co dần, không dưới 32 px, để đủ 14 thẻ không phải cuộn; dưới 760 px co thêm khoảng cách giữa các nhóm | `--sidebar-item-h`, `--control-h-compact` |
| Khoảng cách | 2 / 4 / 6 / 8 / 10 / 12 / 14 / 16 / 20 / 24 / 28 / 32 / 40 / 56 / 64px | `--space-0-5` … `--space-8`, `--space-10/14/16` |
| Bo góc | 8 px cho thành phần thông thường, 999 px cho dạng viên thuốc | `--radius-md` dùng chung cho cả `xs`, `sm` và `lg`, `--radius-full` |
| Viền ô nhập, ô chọn, ô ngày và vùng văn bản | Mặc định `#758993` (3,65:1 trên nền trắng). Khi hệ thống yêu cầu tăng tương phản, dùng `#6F818A` (tối thiểu 3:1 trên các nền sáng của biểu mẫu) | `--input-border`, `--input-border-contrast` |
| Chiều cao control | 28 / 32 / 36px | `--control-h-sm`, `--control-h-compact`, `--control-h` |
| Nhóm nút chuyển đổi | `.dayseg` cao 36px tính cả viền, cùng chiều cao với ô chọn. Dùng `.dayseg.compact` cao 32px cho bộ lọc phụ đứng riêng hoặc lựa chọn trên từng dòng. | `--control-h`, `--control-h-compact` |
| Ô chọn Panel QC ở Mean/SD và xét nghiệm ở Lịch sử dữ liệu | Rộng 380 px, co theo khung | `--config-selector-width` |
| Hàng dữ liệu trong bảng và lưới trên màn hình | Tối thiểu 58 px | `--table-row-h` |
| Đệm trong ô dữ liệu | Mặc định 12 px mỗi bên trái và phải, 8 px mỗi bên trên và dưới | `--table-cell-px`, `--table-cell-py` |
| Mục chọn trong biểu mẫu và lịch | 44 / 52 px | `--list-item-h`, `--list-item-h-lg` |
| Hàng tên cột | Tối thiểu 40 px, lề ngang theo ô dữ liệu | `--table-header-h`, `--table-cell-px` |
| Cột STT trong Cấu hình chung | 60px, căn giữa | `--table-index-width` |
| Chữ tiêu đề bảng và biểu đồ | Khung 16 px, khối con 14 px, thẻ nhỏ 13,5 px. Cả ba dùng độ đậm 600 | `--title-panel`, `--title-sub`, `--title-card` và biến `-weight` tương ứng |
| Chữ hàng tên cột | 13,5 px, độ đậm 600 cho cột chữ và cột số, kể cả lưới và bảng gọn | `--table-head-size`, `--table-head-weight` |
| Nền tiêu đề trang (`PageHeader`) | Trắng thuần `#FFFFFF`, hoàn toàn đục | `--surface-page-header` |
| Thanh công cụ, bộ lọc và thanh chuyển thẻ có khung riêng | Trắng thuần `#FFFFFF` | `--surface` |
| Nền tiêu đề khung, bảng, hộp thoại, kể cả thanh công cụ nằm cùng khung viền với nội dung | Trắng ánh xám `#FBFCFD` | `--surface-section-header`, `--table-title-bg` |
| Tiêu đề phụ đứng riêng trong phần nội dung, kể cả trong hộp thoại | Trắng thuần `#FFFFFF` | `--surface` |
| Nền nội dung, bộ lọc và thanh thao tác nằm bên dưới tiêu đề | Trắng thuần `#FFFFFF` | `--surface` |
| Nền hàng tên cột | Xám xanh `#EDF2F4` cho cả bảng và lưới | `--table-head-bg` |
| Nền chân hộp thoại và khung trượt | Trắng `#FFFFFF` | `--modal-footer-bg` |
| Nền tiêu đề khung trượt | Trắng ánh xám `#FBFCFD` | `--drawer-header-bg` |
| Nền hàng thường | Trắng `#FFFFFF` | `--table-row-bg` |
| Nền hàng khi rê chuột | `#EFF8F7` | `--table-row-hover-bg` |
| Nền hàng đang chọn | `#E2F1F0` | `--table-row-selected-bg` |
| Nhãn → ô nhập | 6px | `--field-label-gap` |
| Giữa các field | 16px, dọc lẫn ngang | `--field-gap` |
| Badge | cao tối thiểu 24px, bo góc 12px kể cả khi nhãn xuống dòng | `--badge-h`, `--radius-badge` |
| Bộ đếm / số thứ tự bước | 20px / 28px | `--count-h`, `--step-number-size` |
| Modal | 440 / 600 / 800 / 1120px | `--modal-w-sm/md/lg/xl` |
| Biểu mẫu xét nghiệm và lịch ngoại kiểm | 940px, biến thể của `xl` được đặt trong CSS chung | `--modal-w-assay` |
| Khung trượt chi tiết lịch sử QC | Toàn chiều cao, rộng 70% cửa sổ trong khoảng 1.000–1.120 px, dùng hết chiều rộng nếu cửa sổ hẹp hơn | `Modal` với `placement="right"`, `size="xl"`, `--surface-drawer-overlay` và `--motion` |
| Icon SVG | 10 / 14 / 16 / 18 / 20 / 24px | `--icon-xs`, `--icon-sm`, `--icon`, `--icon-sidebar`, `--icon-md`, `--icon-lg` |
| Chuyển động | 150ms (hover/focus), 200ms (mở/thu khối) | `--motion-fast`, `--motion` |
| Thứ tự lớp | 2 / 3 / 10 / 20 / 30 / 100 / 110 / 120 / 130 | `--z-sticky`, `--z-sticky-head`, `--z-float`, `--z-page-head`, `--z-sidebar`, `--z-modal`, `--z-dialog`, `--z-tooltip`, `--z-picker` |

Ghi chú:

- **Icon** dùng cỡ xs cho mũi tên cây trong ô 16px, sm cho nút vuông 32px trong
  hàng bảng, cỡ chuẩn 16px cho nút và ô ngày, md cho biểu tượng tệp và lg
  cho icon minh hoạ lớn. Thanh điều hướng dùng `--icon-sidebar` ở cả chế độ
  mở rộng và thu gọn. Mục đang mở dùng `--sidebar-active-accent`.
- **Tiêu đề bảng, khung, hộp thoại và khung trượt** trong toàn bộ QC Lab
  căn trái theo lề nội dung, không thêm biểu tượng trang trí hoặc chừa chỗ
  cho biểu tượng. Dùng `TableTitle` trong `.rcfg-toolbar`, `.panel-title`
  trên khung và thuộc tính `title` dạng chữ của `Modal` cho hộp thoại, khung trượt.
  Tiêu đề khung dùng `--title-panel`, `--title-panel-weight` và nền tiêu đề chung.
  Đặt số đếm, trạng thái và nút thao tác cạnh tiêu đề. Giữ biểu tượng chức năng
  trên nút, ô tìm kiếm, ô ngày, thanh điều hướng và cảnh báo.
- **Hộp thông báo dùng chung** (`DialogHost`) rộng tối đa 466 px, bo góc
  15 px, tiêu đề 18 px, nội dung 14 px. Biểu tượng trong vòng tròn 44 px
  thể hiện thao tác xoá, lỗi, cảnh báo, thông tin, thành công hoặc bỏ thay đổi.
  Nút đóng không có viền khi nghỉ. Nút xác nhận ghi rõ thao tác, chẳng hạn
  “Xoá máy”. Dùng `intent` để phân biệt xoá và bỏ thay đổi chưa lưu.
  Khi giá trị QC vượt ±5 SD, hiển thị mức QC, giá trị kèm đơn vị và độ lệch.
  Đặt tiêu điểm ở “Kiểm tra lại” để Enter không tự lưu kết quả.
  Hộp chọn nhiều phương án, nhập lý do và xác thực dùng cùng khung.
- **Chuyển động**: `prefers-reduced-motion` hạ cả hai bậc về 0 ngay trong
  tokens.css, không cần rule riêng ở trang.
- **Thứ tự lớp**: các cặp "phải đè" (ví dụ lịch chọn ngày nằm trên hộp thoại)
  ghi ngay cạnh token. `z-index:1` thô chỉ để nâng một phần tử trên anh em
  trong cùng khối.
- **Bóng đổ**: chỉ dùng `--shadow-*`; `box-shadow` thô chỉ được là `none`
  hoặc `inset` (vạch chỉ báo vẽ bằng bóng trong).

## Màu tương tác của hàng dữ liệu

Trong **Danh sách máy** ở Tổng quan, vùng cuộn và các thẻ máy cùng dùng nền trắng `--surface`. Vùng cuộn có đệm `--space-3` (12 px) và khoảng cách giữa các thẻ `--space-2` (8 px). Mỗi thẻ dùng góc `--radius-md`, không đổ bóng và có viền trên, phải, dưới 1 px `--surface-divider`.

Viền trái dùng chung `--status-stripe-width` (3 px) với thẻ tổng hợp Kho. Màu viền theo nhãn máy gồm `--success-accent` khi đạt, `--danger-accent` khi vi phạm, `--warning-accent` khi cảnh báo hoặc thiếu Mean/SD và `--neutral-accent` khi chưa chạy hoặc chưa đủ mức. Chọn máy chỉ đổi nền phần đầu thẻ sang `--table-row-selected-bg` và giữ nguyên màu viền trạng thái.

Bảng, lưới nhập liệu và danh sách dữ liệu dùng chung ba màu nền hàng. Rê chuột lên hàng đang chọn vẫn giữ màu chọn. Ô cố định theo nền hàng khi cuộn. Màu cảnh báo, điểm bị loại và dấu ngày hiện tại có ưu tiên riêng. Trong biên bản tháng và danh sách đợt ngoại kiểm, chỉ tô các ô thuộc riêng dòng đang trỏ. Rê chuột lên ô gộp nhiều dòng không làm sáng dòng đầu.

Tiêu đề khung trượt dùng nền `--drawer-header-bg` và chữ `--title-panel` cùng `--title-panel-weight` (16 px, 600). Riêng khi người dùng phóng to khung phân tích ngoại kiểm, chữ chuyển sang `--title-expanded` cùng `--title-expanded-weight` (20 px, 700). Khi khung tự giãn theo cửa sổ hẹp, chữ vẫn giữ cỡ 16 px. Chân hộp thoại và khung trượt lấy nền từ `--modal-footer-bg`. Khung phân tích cho phép thao tác trên bảng bên cạnh nên dùng lớp phủ nhẹ `--surface-interactive-overlay`.

Nút xác nhận thao tác nguy hiểm dùng chữ `--on-accent` trên nền `--button-danger-bg`, `--button-danger-hover-bg` khi rê chuột và `--button-danger-active-bg` khi nhấn. Màu chữ báo lỗi `--danger-text` được quản lý riêng.

- Nút lọc ở Tổng quan, Khắc phục sự cố và Nhóm lô QC dùng `--filter-hover-bg` và `--filter-selected-bg`. Nút lọc lô và thẻ tổng hợp ở chi tiết đợt ngoại kiểm có thêm viền `--filter-selected-mark` khi chọn. Ô Z dùng `--cell-hover-mark` (1 px, tương phản tối thiểu 3:1 trên nền trạng thái) và `--cell-selected-mark` (2 px), ngày đã chọn dùng `--calendar-selected-mark` để giữ nền thể hiện hạn xử lý.
- Ở Tổng quan ngoại kiểm, phần Tỷ lệ chấp nhận luôn giữ nền `--surface`. Chỉ ô lọc được chọn ở hàng dưới đổi nền theo trạng thái Chấp nhận, Cảnh báo hoặc Không chấp nhận. Giữ vòng lấy nét khi dùng bàn phím.
- Khắc phục ngoại kiểm đặt bộ lọc trạng thái cạnh ô tìm kiếm. Bảng dùng viền ngoài của khung, hàng tên cột sát thanh công cụ và chân phân trang dùng `Pagination` ở chế độ `footer` như danh sách hồ sơ NCE.
- Trên ô z-score, ngày trong lịch ngoại kiểm và thẻ tổng hợp ở chi tiết đợt đã chọn, `--focus-ring-offset-selected` chừa khoảng trống giữa vòng lấy nét bàn phím và viền chọn.
- Cả bốn thẻ lọc tồn kho dùng `--filter-hover-bg` khi rê chuột và
  `--filter-selected-bg` khi đã chọn. Chỉ đổi nền khi chọn, giữ vòng lấy nét khi dùng bàn phím.
  Màu hạn dùng chỉ áp dụng cho vạch trái và số liệu.
- Thẻ quyền bị khoá giữ nền `--surface-subtle`, chữ mô tả `--text-tertiary`
  và độ đục đầy đủ. Trạng thái khoá thể hiện trên ô chọn.
- Lô đã hết còn trong nhóm vẫn có thể bỏ chọn. Giữ nguyên độ đục của thẻ, chỉ dùng `--text-disabled` cho số lô và hạn dùng khi ô chọn đã bị khoá.
- Nút gán thêm máy và huỷ gán thêm dùng `--accent-text` cả khi rê chuột trên nền `--accent-surface`. Nút đóng hộp thoại xác nhận dùng chung màu rê chuột của `.modal-close:hover`.
- Nút xem chi tiết dùng `RowActionButton` với `kind="detail"` và `--row-detail-ink`. Nút thao tác thường lấy nền rê từ `--row-action-hover-bg`. Nút thêm lần chạy QC hiện cả nhãn và vòng lấy nét khi Tab tới.
- Ngày ngoài tháng và ô z chưa có kết quả còn tương tác được dùng `--text-tertiary`. Chỉ dùng `--text-disabled` cho ô đã khóa. Nhắc sắp đến hạn và đến hạn hôm nay dùng `--due-soon-bg` và `--due-today-bg`, độc lập với màu biểu đồ.
- Lô hiện hành ở bảng Mean/SD và Westgard dùng `--text-accent`.
  Tại Westgard, tên lô đã chuyển tiếp dùng `--text-archived` trên nền
  tiêu đề. Nhãn đã chuyển tiếp, đã dừng và đã lưu trữ dùng `.tag.none`.
  Nền khung dữ liệu lô cũ dùng `--surface`, viền đứt dùng `--surface-border`.
- Cột hiệu số hai lô hoá chất dùng `--accent-text` cho cả hai dấu. Ô chưa đủ cặp dùng `--text-tertiary`. Dấu âm chỉ thể hiện hướng chênh lệch.
- Thẻ %Bias của So sánh hoá chất dùng `--accent-text` và `--report-emphasis-text` khi đạt, giữ chữ nguy cơ khi vượt giới hạn.
- Số liệu Bias cần nhấn dùng `--accent-text`. Kết luận MU trong giới hạn dùng `--success-text`. Thang phân loại Sigma giữ nguồn màu riêng.

## Cỡ chữ và độ đậm của hàng dữ liệu

Áp dụng cho phần thân bảng trên màn hình, kể cả khung trượt, hộp thoại
và lưới nhập liệu. Xác định kiểu chữ theo vai trò của từng giá trị trong ô.

| Vai trò | Cỡ chữ | Độ đậm | Quy tắc CSS |
|---|---:|---:|---|
| Nội dung thông thường | 13,5 px | 400 | `--table-body-size` và `--table-body-weight` |
| Tên chính, STT, số liệu quan trọng | 13,5 px | 700 | `--table-body-size` và `--table-emphasis-weight` |
| Dòng phụ, đơn vị và ghi chú dưới giá trị | 13 px | 500 | `--table-note-size` và `--table-note-weight` |
| Nhãn trạng thái | 13 px | 700 | `.tag`, `.pill` |
| Nút thao tác nhỏ | 13,5 px | 600 | `.btn.sm` |
| Ô nhập, ô chọn, vùng nhập ghi chú | 14 px | 400 | `--text-base` và `--weight-normal` |

- Ô thường kế thừa kiểu của `td`. Tên dùng để nhận diện dòng, số thứ tự
  và kết quả cần đọc nhanh dùng `.table-emphasis`. Lớp này chỉ đổi kiểu chữ.
  Dùng `td.num` khi cần cả định dạng và cách căn của cột số. Mã hàng, ngày,
  số lô phụ và các số liệu tham khảo có thể giữ kiểu thường.
- Nếu ô có nhiều dòng, đặt tên chính trong `<b>` và dòng phụ trong
  `.hint` bên cạnh. Tránh lồng thẻ in đậm vào ô đã nhấn mạnh. Font của
  ứng dụng có bốn độ đậm 400, 500, 600 và 700.
- Cùng một trường giữ cách trình bày khi đổi thẻ. Ví dụ, tên mặt hàng
  và tồn cuối kỳ dùng 700 ở cả Tồn kho và Báo cáo. Các kết quả số trong
  chuỗi ngoại kiểm và chi tiết đợt cùng dùng 700.
- Nút mang tên đối tượng để mở chi tiết giữ chữ của tên chính. Ô z
  có thể bấm trên bản đồ dùng kiểu nút nhỏ. Chỉ số Sigma nổi bật giữ
  cỡ riêng. Căn dọc được chọn độc lập ở từng bảng hoặc cột.

Các vai trò trong `app/tests/helpers/ui-roles.mjs` được kiểm tra trên
CSS nguồn và trên Electron. Khi thêm bảng, kiểm tra cả chữ bên trong
ô và các trạng thái có dữ liệu. Mẫu in và PDF dùng quy tắc riêng.

## Chiều cao và căn lề tiêu đề bảng

Áp dụng cho giao diện trên màn hình. Chiều cao tính cả đường viền, lề trong tính riêng mỗi bên.

| Vai trò | Cao tối thiểu | Lề ngang | Token chiều cao và lề |
| --- | ---: | ---: | --- |
| Tiêu đề khung chính | 48 px | 20 px | `--panel-header-h`, `--panel-header-px` |
| Thanh tìm kiếm hoặc thao tác | 53 px | 20 px | `--toolbar-h`, `--panel-header-px` |
| Tiêu đề khung con có viền | 44 px | 16 px | `--subpanel-header-h`, `--subpanel-header-px` |
| Tiêu đề đứng ngoài viền bảng hoặc khối tóm tắt | 44 px | 0 px | `--subpanel-header-h`, `--standalone-heading-px` |
| Hai thanh Lô QC và Nhóm lô QC | 53 px | 12 px | `--toolbar-h`, `--split-header-px` |
| Hàng tên cột trong bảng và lưới | 40 px | 12 px | `--table-header-h`, `--table-cell-px` |
| Tiêu đề hộp thoại và khung trượt | 65 px | 20 px | `--modal-header-h`, `--modal-padding` |

- Dùng `min-height` cho thanh tiêu đề và lưới. Với bảng HTML, `height` trên `th` là mốc tối thiểu của hàng. Cho phép nhãn dài, dòng mô tả và bộ lọc tự xuống dòng.
- Thanh công cụ có ô cao 36 px, đệm dọc `--panel-header-py` 8 px mỗi bên và viền dưới 1 px. Khoảng cách giữa các nút, bộ lọc và ô tìm kiếm dùng `--toolbar-gap` 8 px. Biểu mẫu nhập liệu giữ `--field-gap` 16 px.
- Khung con có bộ lọc dùng chiều cao thanh công cụ và giữ lề ngang 16 px. Tiêu đề hộp thoại có nút đóng 32 px, đệm dọc `--modal-header-py` 16 px mỗi bên và viền dưới 1 px.
- Dùng chung lề tên cột ở cả bảng gọn và bảng chính. Khi thiếu chỗ, cho chữ xuống dòng hoặc cuộn trong vùng bảng. Không ghi đè token hệ thống theo trang.
- Khi thêm kiểu tiêu đề, khai báo vai trò trong `app/tests/helpers/ui-roles.mjs`. Kiểm thử CSS và phép đo trên Electron cùng dùng danh sách này.
- Tiêu đề ngoài viền bảng như **Điểm đã huỷ trong khoảng** và **So sánh dải kiểm soát** dùng nền trắng, căn chữ sát mép trái bảng và đơn vị sát mép phải. Dùng quy tắc chung trong `app.css` và đăng ký selector trong `standaloneTableHeadings`. Tiêu đề nằm trong cùng khung viền như **Mean/SD đã dùng** giữ nền tiêu đề khung. Hàng tên cột dùng `--table-head-bg`. Riêng bảng **Số liệu theo kỳ** của Sigma dùng chung nền `--table-title-bg` cho cả hai hàng tiêu đề.
- Thanh công cụ có viền riêng như **Tài khoản người dùng**, bộ chọn phạm vi ngoại kiểm và thanh chuyển thẻ dùng nền trắng chung trong `styles/pages.css`. Đăng ký selector trong `standaloneToolbars` để kiểm tra cả CSS nguồn và giao diện trên Electron. Thanh công cụ chung viền với bảng như **Hoạt động gần đây** giữ nền tiêu đề bảng.
- Khi thêm dải lọc hoặc thao tác riêng dưới tiêu đề, đăng ký selector trong `panelContentSurfaces` cùng tệp để kiểm tra nền nội dung. Các nút và lựa chọn bên trong giữ màu theo trạng thái.

### Khoảng cách dưới tiêu đề khung

Đo từ mép dưới của tiêu đề tới nhãn, bảng hoặc khối nội dung đầu tiên.
Tiêu đề `.panel-head` và `h2.panel-title` ở đầu khung không tạo lề dưới.
Phần nội dung tạo khoảng cách bằng **một** trong hai cách, đệm trong
hoặc lề ngoài. Không dựa vào việc trình duyệt gộp hai lề dọc vì khi chuyển
sang grid hoặc flex, hai lề có thể cộng lại.

| Thành phần ngay dưới tiêu đề | Khoảng cách | Token |
| --- | ---: | --- |
| Thanh thao tác, ví dụ Chọn hoá chất | 8 px | `--panel-header-py` |
| Lưới nhập liệu, thẻ thống kê, khung biểu đồ | 16 px | `--panel-content-gap` |
| Biểu mẫu báo cáo có đệm đều bốn cạnh | 20 px | `--panel-padding` |

Bảng nối trực tiếp với tiêu đề không thêm khe hở. Với tiêu đề đứng riêng,
đo từ mép dưới hàng tiêu đề đến viền trên bảng, kể cả khi bảng nằm trong
vùng cuộn. Khoảng cách này là **0 px**. Giữ chiều cao tối thiểu 44 px và
đệm dọc 8 px bên trong tiêu đề. Khi có cảnh báo xen giữa, giữ khoảng cách
riêng quanh cảnh báo. Giữ đệm riêng của khung
con CAPA, phần thông báo trống và biểu đồ ngoại kiểm ở cửa sổ thấp.
Lề ngang của biểu mẫu Thông tin đánh giá thẳng với tiêu đề và Chọn hoá chất
ở 20 px. Khoảng từ nhãn đến ô nhập là `--field-label-gap` (6 px).

Trong Ngoại kiểm, ô tìm xét nghiệm cách tiêu đề 8 px. Khi cửa sổ hẹp,
ô chọn và tiêu đề nằm cùng hàng. Khung “So với nhóm đồng đẳng” nối bảng
sát tiêu đề khi có dữ liệu. Khi thiếu số liệu, dòng thông báo cách tiêu đề
16 px. Với hộp thông báo có nền riêng ở Tổng quan và Cài đặt, đo 16 px
đến mép hộp, không tính phần đệm từ mép hộp đến chữ.

Tại Nhập QC, bảng nhập và hai khung bên dưới dùng lề ngang 20 px
(`--panel-padding`) và đệm dọc 16 px (`--panel-content-gap`). Trong khung
điểm và khung dải kiểm soát, khối cha tạo đệm và khoảng giữa các phần.
Khi có điểm huỷ hoặc nút hoàn dải, giữ nguyên lề và khoảng cách đáy.
Hàng hôm nay dùng `--qc-today-bg` và `--qc-today-border`. Lô chạy song
song dùng nhóm `--qc-parallel-*` theo màu thông tin, giữ nền biểu đồ
trắng. Điểm bị loại theo lần chạy giữ màu kết luận của chính điểm,
có viền đứt `--qc-excluded-border` hoặc viền cảnh báo nếu điểm có cảnh báo.
Danh mục nội kiểm và khung chờ chọn xét nghiệm có cùng chiều cao, cách
tiêu đề trang và đáy cửa sổ một khoảng bằng `--page-header-gap`. Chỉ danh
sách máy và xét nghiệm cuộn bên trong danh mục. Khi ẩn danh mục, khung
chờ giữ nguyên chiều cao và mở rộng theo chiều ngang.

Ô tìm danh mục cách tiêu đề 8 px (`--panel-header-py`). Trong Bảng điểm QC
của Westgard, bộ lọc nằm bên phải tiêu đề. Từ mép dưới tiêu đề đến khung
từng mức là 16 px (`--panel-content-gap`). Bảng trong mỗi mức nối sát
phần thống kê khi không có cảnh báo xen giữa.

Đăng ký selector và mốc đo trong `panelSpacing` tại
`app/tests/helpers/ui-roles.mjs`. Kiểm thử CSS kiểm tra nguồn token.
`checkPanelSpacing` đo vị trí thực trên Electron sau khi nội dung tải xong.

## Chiều cao và khoảng đệm hàng dữ liệu trên màn hình

Mọi bảng dùng **58 px** làm chiều cao tối thiểu cho hàng dữ liệu. Quy tắc
áp dụng cho cả hàng một dòng, hàng có chú thích, bảng gọn và lưới nhập liệu.
Ô nhập một dòng và ô chọn chuẩn cao 36 px. Nút thao tác gọn cao 32 px.
Nội dung dài tự giãn hàng. **Căn dọc do từng bảng hoặc từng cột quyết định.**
Ví dụ, cột Xét nghiệm · máy ở Ngoại kiểm → Khắc phục có thể căn trên để
tên xét nghiệm luôn bắt đầu cùng dòng với thông tin hồ sơ.

- Bảng HTML kế thừa `tbody tr { height: var(--table-row-h) }` từ `app.css`.
  Mỗi ô dùng `padding: var(--table-cell-py) var(--table-cell-px)`. Khi có
  nhiều nút, chừa đủ độ rộng cột cho các nút, khoảng cách giữa nút và cả hai lề.
- Với lưới dựng bằng `div`, đặt `min-height: var(--table-row-h)` trên hàng
  dữ liệu. Đệm nằm trên hàng của Mean/SD, luật Westgard và cặp mẫu hoặc trên
  từng ô của lưới Sigma. Chỉ áp dụng một lần để tránh cộng dồn.
- Bảng nhiều cột có thể cuộn ngang trong khung. Ở Lịch sử nhập xuất, cột
  ĐVT có độ rộng riêng để cột Mặt hàng nhận phần còn lại.
- Ô ngày trong lịch, mục chọn trong biểu mẫu và mẫu in có quy tắc riêng.

`npm test` kiểm tra token và quy tắc CSS. Danh sách `dataMetrics` trong
`app/tests/helpers/ui-roles.mjs` chỉ kiểm tra kích thước và khoảng đệm.
Sau khi build, chạy
`node --test app/e2e/config-numbering.e2e.mjs app/e2e/typography.e2e.mjs`
để đo các hàng trên Electron và kiểm tra khoảng đệm, ô chọn, cột STT
trong Cấu hình chung.

## Chữ trong mẫu in và báo cáo

Mẫu in/PDF dùng **Arial**, lấy toàn bộ cỡ chữ từ
`app/main/domain/report-typography.ts`. Đơn vị **pt** thể hiện cỡ chữ trên giấy;
không lấy token px của giao diện và không tự đặt cỡ chữ riêng trong từng mẫu.

| Vai trò | Cỡ chữ | Biến CSS bản in |
| --- | --- | --- |
| Tiêu đề báo cáo | 14pt | `--report-size-title` |
| Tiêu đề mục | 11pt, đậm | `--report-size-section` |
| Tiêu đề mục con | 10pt, đậm | `--report-size-subsection` |
| Nội dung | 10pt | `--report-size-body` |
| Bảng thường | 9,5pt | `--report-size-table` |
| Bảng nhiều cột | 8,5pt | `--report-size-dense` |
| Chú thích và thông tin bổ sung | 9pt | `--report-size-note` |
| Mã biểu mẫu, dấu kiểm tra, số trang | 8pt | `--report-size-fine` |
| Chỉ số nổi bật | 16pt | `--report-size-kpi` |

Nội dung dãn dòng 1,4; phiếu ngoại kiểm một trang dùng 1,35. Cỡ bảng gọn
chỉ áp dụng cho bảng thống kê nhiều cột của Sigma và biên bản tháng, không
thu nhỏ toàn bộ báo cáo. Bảng tổng hợp Sigma tối đa hai mức mỗi bảng để
không bẻ số qua nhiều dòng. Đầu cột và ô dữ liệu dùng cùng cỡ. Word ngoại kiểm
lấy cùng giá trị pt, đổi sang đơn vị nửa điểm của OOXML khi xuất.

Màu cấu trúc, trạng thái, chú giải trên giấy và màu bảng Excel khai báo
tại `app/main/domain/report-palette.ts`. Mẫu in lấy màu từ các biến
`--report-*`. Ghi chú, thông tin kỳ, chú thích hình và lý do huỷ điểm
dùng `--report-muted-text`. Mẫu EQA giữ nền tiêu đề mục theo bản xem trước.
Hai đường xuất Excel của Electron và trình duyệt dùng chung `XLSX_COLOR`.
Giữ kiểu tiêu đề riêng của sổ kho và Sigma, màu xếp loại Sigma vẫn lấy
từ thang bậc của Sigma.

Bảng điểm, chú thích khi trỏ vào biểu đồ và PDF nội kiểm, Westgard dùng
`qcZText` để thể hiện đúng phía ngưỡng. Nếu hai chữ số lẻ làm giá trị
trông như đúng biên, tăng dần đến sáu chữ số, sau đó dùng dấu < hoặc >.
Bảng Excel Westgard giữ Z dưới dạng số gốc. Không dùng số đã định dạng
để đánh giá lại điểm.

CSS này chỉ nạp vào tài liệu in, không đưa vào cascade của giao diện.
Biểu đồ ảnh giữ cỡ chữ theo hệ toạ độ của khung vẽ; chú giải bên ngoài ảnh
dùng cỡ chú thích của báo cáo. Khi đổi thang chữ phải kiểm PDF thật để tránh
tràn cột, thiếu dữ liệu hoặc làm phiếu một trang sang trang thứ hai.

## Màu giao diện

- Neo nhận diện: teal thương hiệu `--teal-500` #0b7c83, mực chữ `--gray-900`
  #172b35, nền trang `--canvas` #f5f7f9.
- Thanh điều hướng dùng ảnh `naviva-sidebar-pattern.png` trên nền dự phòng
  `--sidebar-bg` màu xanh navy Naviva #161e4d.
- Chữ: `--text-primary`, `--text-secondary`, `--text-tertiary`,
  `--text-disabled`, cùng các vai trò hẹp `--text-strong`, `--text-accent`,
  `--text-placeholder`…
- Trạng thái: 5 họ `success / info / warning / danger / neutral`, mỗi họ đủ
  các vai trò `-text`, `-surface`, `-border`, `-accent`.
- Viền mặc định của ô biểu mẫu và ô nhập trong bảng dùng
  `--input-border`. Khung Hướng dẫn nhanh luật Westgard dùng `--surface-border`. Đường chia nội bộ dùng `--surface-divider`. Viền ô bị vô hiệu hóa dùng `--control-disabled-border`. Viền đầu cột dùng `--table-head-border`.
- Khi ô ngày bị khoá, khung và vạch chia dùng `--control-disabled-border`.
  Biểu tượng lịch giữ `--text-disabled` trên nền `--surface-page` cả khi rê chuột.
- Số ngày trong lưới nhập QC là dữ liệu nhấn mạnh, dùng `--text-strong`.
  Nhãn hôm nay dùng `--accent-text`.
- Nút thu gọn thanh điều hướng dùng `--focus-ring-on-dark` khi nằm trên
  nền tối. Khi thanh đã thu gọn, nút có nền sáng và dùng `--focus-ring`.
- Khi bấm vào ô, viền lấy nét dùng teal `--focus-ring`. Khi dùng bàn phím,
  vòng lấy nét dùng cùng màu. Dùng `--focus-ring-offset-inset` khi vẽ vào trong.
  Viền lỗi ô chọn và nhóm dùng `--invalid-ring-width` và `--invalid-ring-offset`.
  Ô có lỗi dùng `--danger-accent`. Các dấu hiệu
  lấy nét và báo lỗi đạt tối thiểu **3:1** trên nền liền kề.
- Chữ thông thường, kể cả chữ mô tả và chữ gợi ý, đạt tối thiểu **4,5:1**
  trên nền đang hiển thị. Dùng `--text-tertiary` cho mô tả và
  `--text-placeholder` cho chữ gợi ý. Nhãn và thông tin phụ trên thẻ Sigma
  dùng màu `--on-accent` ở độ đục đầy đủ.
- Điểm cảnh báo Levey–Jennings và chú giải dùng cùng màu
  `--warning-accent`. Điểm đạt tối thiểu **3:1** trên các dải nền và có
  hình tam giác để nhận biết trạng thái. Chữ thông báo trong biểu đồ dùng
  màu tương đương `--text-tertiary`.
- Biểu đồ canvas/SVG (Levey–Jennings, CUSUM, So sánh hoá chất) lấy màu từ
  `app/renderer/lib/chart-colors.ts`; mỗi màu ghi token nó trùng và test đối
  chiếu giá trị. Dải nền theo quy ước Westgard dùng nhóm token riêng, đậm hơn
  nền trạng thái của giao diện: `--chart-band-ok` trong ±2SD,
  `--chart-band-warn` 2–3SD, `--chart-band-reject` ngoài 3SD; điểm loại bỏ
  và chú giải tương ứng dùng `--chart-point-reject`. Điểm ngoại kiểm chưa có
  đối chiếu TEa và chú giải dùng `--chart-point-neutral`, độc lập với màu chữ
  của ô bị khoá. Đổi màu biểu đồ thì sửa nhóm `--chart-*` trong
  tokens.css và giá trị tương ứng trong chart-colors.ts — test bắt lệch.
  Biểu đồ không tự viết mã màu, trừ màu trắng.
- Sáu màu `--chart-level-1` đến `--chart-level-6` gắn với số mức QC. Biểu đồ
  nhiều mức và chú giải lấy màu bằng `chartLevelColor(level)`, kể cả khi
  thiếu mức hoặc đổi thứ tự. Sigma, MDC và Levey–Jennings dùng kiểu nét
  theo mức. Biểu đồ Sigma và MDC trong Excel, PDF dùng cùng bảng màu.
  Trên MDC, thay đổi kích thước điểm để nhấn kỳ mới, giữ độ đục đầy đủ
  cho các điểm và đường nối của những kỳ trước.
  Điểm MDC trùng toạ độ chia màu theo mức. Bấm điểm hoặc nhấn Enter
  để xem tất cả các kỳ. Excel và PDF ghi chú các mức trùng dưới biểu đồ.
  Chú giải MDC dùng cùng kiểu nét với đường dữ liệu. Chỉ cắt đường nối
  trong khung vẽ, giữ điểm ở biên nguyên hình. Nhãn σ xếp so le khi thiếu chỗ.
  Khi hai điểm MDC khác giá trị nhưng sát nhau, vòng ngoài thể hiện các mức
  liên quan. Giữ từng toạ độ gốc, liệt kê riêng các kết quả trong tooltip
  và phân biệt ghi chú “Điểm gần nhau” với “Điểm trùng” khi xuất.
- Xu hướng Sigma chia màu theo mức tại mỗi điểm trùng trong cùng kỳ.
  Nhãn ngưỡng 3σ và 6σ có đường dẫn riêng khi thang dọc rộng.
- Trên màn hình, Levey–Jennings và CUSUM tổng hợp dùng vòng màu khi các
  mức trùng vị trí. Tâm điểm giữ ký hiệu kết luận. Tooltip Levey–Jennings
  liệt kê từng mức và lô của lần chạy.
- PDF và Excel của Westgard và Báo cáo nội kiểm dùng chung biểu đồ
  Levey–Jennings tổng hợp. Căn giữa tiêu đề, đặt nhãn mức và lô ở góc
  trên bên trái. Đo nhãn bằng phông thực tế và tăng chiều cao ảnh theo
  số dòng. Bản xuất bỏ vòng màu ở điểm trùng. Mỗi biểu đồ có chú giải
  Đạt, Cảnh báo, Loại bỏ và Không tính thống kê ngay bên dưới. Chỉ thêm
  Sự kiện máy khi biểu đồ có vạch sự kiện.
- Trên biểu đồ so sánh hoá chất và bản in, đường y=x và các giới hạn
  Bland–Altman cùng chú giải đều dùng nét đứt 5/4. Đường hồi quy và
  độ lệch trung bình dùng nét liền.
- Biểu đồ Z-score trên Tổng quan dùng `--chart-zero-line` cho 0 SD,
  `--chart-warning-line` cho ±2 SD và `--chart-limit-line` cho ±3 SD.
  Các đường này giữ tương phản ít nhất 3:1 trên nền cột đang xem
  `--chart-column-hover-bg`.
- CUSUM tổng hợp dùng cùng màu cho hai nhánh của một mức. Nhánh dương
  dùng nét liền, nhánh âm dùng nét đứt. Chú giải căn trái phía trên vùng vẽ,
  cùng hàng với tiêu đề giữa biểu đồ nếu đủ chỗ. Khi xuống dòng, hai nhánh
  của mỗi mức vẫn nằm cạnh nhau. Đường giới hạn ±h dùng `--chart-limit-line`, tương phản
  ít nhất 3:1 trên nền trắng. Cả hai chế độ CUSUM chừa khoảng trống cho
  ký hiệu cực trị ở hai đầu trục và thông báo khi hai nhánh cùng bằng 0.
  Tam giác vàng báo vượt h, độc lập với kết luận của điểm theo Westgard.
- Biểu đồ nhỏ ngoại kiểm tô điểm loại bỏ bằng `--chart-point-reject`
  như biểu đồ chi tiết. Vẽ điểm loại sau các mẫu khác, giữ vành màu của
  mẫu bị che và không dời tâm theo z. Dùng `teaDisplay` cho cặp độ lệch
  và TEa để nhãn ở hai phía ngưỡng không bị làm tròn thành cùng một số.
  Vượt TEa nội bộ dùng nhãn cảnh báo ở chi tiết đợt và chuỗi xét nghiệm,
  tam giác vàng trên biểu đồ phần trăm, vạch ±TEa dùng `--chart-limit-line`.
  Phân loại z vẫn theo quy tắc riêng của ngoại kiểm.
- Trên Bland–Altman, chữ Bias dùng `--warning-text`,
  đường Bias và điểm dữ liệu dùng `--warning-accent` ở độ đục đầy đủ.
  Nhãn nằm bên phải vùng đo, có đoạn nối về đường tương ứng. Khi hai
  giới hạn trùng Bias, dùng chung một đường và một nhãn trên hình.
- Thang bậc Sigma (Không đạt, Cận biên, Tốt, Xuất sắc, Đẳng cấp thế giới) là
  thang hiệu năng có thứ tự, không dùng họ trạng thái `success/danger…`.
  Ngưỡng, nhãn và màu chỉ khai ở `app/renderer/lib/sigma-scale.ts`; thẻ,
  biểu đồ, Excel và bản in cùng đọc từ đó. Đường ngưỡng nσ trên biểu đồ lấy
  màu của bậc bắt đầu tại n.
- Phân bậc theo Sigma gốc. Dùng `formatSigma` và `sigmaPresentation` để
  tăng từ 2 lên 3–4 chữ số thập phân khi làm tròn chạm ngưỡng 0, 3, 4, 5, 6.
  Kiểm tra cả nửa bước thập phân như 2,9995 và 3,9995 bằng cùng quy tắc
  làm tròn của Intl trên giao diện và bản xuất.
  Nếu còn trùng ngưỡng, thêm dấu < hoặc > và giữ giá trị số gốc trong Excel.
  Bias từng vòng là số đo dùng `--text-primary`. Cảnh báo về độ không đảm bảo
  và đổi dấu được trình bày riêng.
- Dùng `formatMuRatio` trên bảng MU và phụ lục PDF để phân biệt hai phía
  ngưỡng 100%. Thiếu thành phần dùng `--warning-text`. Chỉ dùng
  `--danger-text` cho kết luận đã vượt TEa. Nhãn trạng thái phải vừa
  trong cột và cột thành phần thiếu hiện dấu gạch ngang khi đã đủ.
- Ghi chú PDF Sigma, Westgard và chú thích hình dùng `--report-muted-text`.
  Khi ngắt trang phải giữ ghi chú đầu tiên của MDC cùng hình.
- Trong Excel và PDF Sigma, chữ trên nền từng bậc và trạng thái thiếu dữ liệu
  phải đạt tối thiểu **4,5:1**. Ba vùng tiêu đề của Excel dùng chung màu
  `REPORT_TEAL` với chữ trắng. Nhãn số hai trục MDC dùng `CHART_MUTED_TEXT`
  tương ứng với `--text-tertiary` trên màn hình.
- Dải nền Sigma, màu trục và lưới MDC lấy từ `SIGMA_CHART_COLORS`.
  Excel và PDF chia biểu đồ theo độ rộng nhãn đo được. Mỗi nhóm giữ cùng
  thang dọc, vị trí từng mức và mốc 0. Nhãn âm nằm dưới cột, phía trên hàng tháng.
- Trong PDF nội kiểm, cả dòng đã huỷ dùng `--report-muted-text` trên nền
  trắng với tương phản từ 4,5:1. Giữ lý do huỷ ở ô cuối không gạch ngang.
- CSS trang không viết hex, `rgb()`/`hsl()` hay `!important`. Ngưỡng
  tương phản theo [WCAG 2.2 về chữ](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
  và [tín hiệu phi văn bản](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).

## Component dùng chung

| Component | Cách dùng | Không được |
| --- | --- | --- |
| `EmptyState` (`components/EmptyState.tsx`) | Mọi thông báo trống, đang tải, lỗi tải của một khối. Một hình thức: `title` + nội dung + `action`; `size="page"` thay cả panel, `size="compact"` trong danh sách/bộ chọn | Tự dựng `.empty*`; đè viền/nền/chữ; thêm icon |
| `.hint-inline` | Chữ "Chưa có./Chưa ghi nhận." nằm giữa nội dung hồ sơ | Dùng cho cả khối trống |
| `Modal` | Chọn cỡ bằng `size="sm|md|lg|xl"` (mặc định md) | Truyền `width`/`style`; CSS trang đặt width cho modal |
| `.field` | Mọi cặp nhãn + ô nhập bọc trong `<div className="field">`. Nhãn cách ô `--field-label-gap`; khối cha tạo khoảng cách giữa các field bằng `gap:var(--field-gap)` | Nhãn tự thêm margin-top; rule trang chỉ để đặt `margin-top:0` cho nhãn |
| Ô tìm kiếm | Dùng `type="search"` hoặc lớp `.search-input` cho ô lọc kiểu text. Cách trình bày chung đặt kính lúp 16 px bên trái, kể cả trong `SearchSelect` | Tự thêm icon hoặc dùng hai nút xóa trong cùng ô |
| Danh sách chọn | Dùng `select` cho danh sách có sẵn và `SearchSelect` khi cần tìm kiếm. Dùng `SuggestionField` cho ô trong hộp thoại có thể nhập giá trị mới. | Dùng `datalist`, ghi đè màu tại trang hoặc đặt `appearance:auto` để đổi kiểu ở màn hình hẹp |
| Menu thao tác xổ xuống | Dùng `.dropdown-actions` bao các nút. Biểu tượng theo màu chữ. | Gắn kiểu `.btn` cho từng mục hoặc tô màu như một giá trị đang chọn |
| In PDF | Dùng `<PrintIcon />` từ `components/PrintIcon.tsx` trước nhãn của nút, kể cả nút in bản đã ký và chưa ký. Trong menu, đặt `icon: <PrintIcon />`. Icon dùng `--icon` (16 px), nét 1.8 và màu chữ của nút. | Vẽ máy in riêng, thay màu hoặc bỏ icon trên nút in. |
| Xuất Excel | Dùng `<SpreadsheetIcon />` từ `components/BtnIcons.tsx` trước nhãn của nút hoặc trong `icon` của mục menu. Mũi tên xuống dùng chung với Xuất CSV nhật ký, cỡ `--icon` (16 px), nét 1.8 và màu chữ của nút. | Dùng hình tệp chữ X, `DownloadIcon` hoặc tự vẽ mũi tên. |
| `.tag` + `ok|warn|rej|none` | Badge trạng thái | Tạo lớp `*-chip`, `*-pill`, `*-badge`; đổi kích thước/chữ/màu ở CSS trang |
| `.pill` | Nhãn thông tin trung tính | Như trên |
| `.count` | Bộ đếm trong tab/nút lọc. Tab `.on` đổi sang nền teal. | Đổi kích thước, chữ hay màu ở CSS trang |
| Thanh lọc nhanh `.dayseg` | Nút lọc trực tiếp, nút đang chọn mang `.on`. Số đếm theo kết luận đặt `data-count-tone`. | Đếm theo những dòng còn lại sau khi lọc |
| `.step-number` | Số thứ tự bước, tròn 28px | Đổi kích thước/chữ; chỉ được đổi màu nền theo khối chứa |
| `BackButton` | Nút quay lại hoặc về danh sách dùng mũi tên trái, cạnh `--control-h` (36 px), bo góc `--control-radius`. Dùng `label` cho tên đích và chú thích, dùng `cancelAsBack: true` trong `confirmDialog`. | Tự vẽ mũi tên, dùng ký tự ← hoặc thay nút Huỷ, Đóng, phân trang bằng nút quay lại |
| `RowActionButton` | Nút sửa/xoá vuông trong hàng | Nút danger có chữ riêng cho cùng thao tác |
| `.btn.ghost.sm.restore.compact` + `RestoreIcon` | Nút Khôi phục bo tròn tại Westgard và bảng TEa, cao bằng nhãn bên cạnh (`--badge-h`) | Tự đặt lại kích thước hoặc bo góc ở CSS trang |
| Vòng focus | Một vòng `--focus-ring` cho cả app | Tạo viền focus thứ hai |

### Màu của danh sách xổ xuống

Danh sách mở dùng nền trắng `--dropdown-bg`, viền 1 px `--surface-border`
và không đổ bóng. Ô tìm kiếm, gợi ý và menu thao tác dùng chung `Dropdown`
để neo danh sách vào ô mở, tránh bị khung cuộn cắt mất đáy. Riêng ô
**Tên xét nghiệm** trong phần **Thiết lập xét nghiệm** mở xuống dưới,
hiển thị tối đa sáu dòng và cuộn bên trong. Rê chuột lên tên dài để xem đầy đủ.

Với `base-select`, giới hạn phần vẽ trong ô đóng bằng `contain:paint`.
Chừa `--select-indicator-space` cho mũi tên, kế thừa đệm phải từ ô chọn
để giữ đúng lề kể cả ở bộ lọc gọn. Danh sách mở cho phép tên dài xuống
dòng. Kiểm thử với tên chương trình ngoại kiểm và tên Panel QC dài.

| Trạng thái của từng mục | Nền | Chữ, chú thích và biểu tượng |
| --- | --- | --- |
| Bình thường | `--dropdown-bg` | `--dropdown-ink` |
| Rê chuột hoặc di chuyển bằng bàn phím | `--dropdown-hover-bg` | `--dropdown-hover-ink` |
| Giá trị đang chọn | `--dropdown-selected-bg` | `--dropdown-selected-ink` |
| Không khả dụng | `--dropdown-bg` | `--dropdown-disabled-ink` |

Mục đang chọn giữ màu khi rê chuột qua. Dùng `:checked` cho `option` và `aria-selected="true"` cho gợi ý đang chọn. Chỉ dòng đang được điều hướng mới dùng `.is-active`. Menu thao tác không lưu lựa chọn. Với ô nhập tự do, đóng gợi ý bằng Esc hoặc Tab vẫn giữ nội dung vừa nhập.

### Lề trang và khoảng cách giữa các khung

Tiêu đề và nội dung cùng dùng `--page-gutter` cho lề trái và phải.
Lề là **24 px** trên desktop và thu dần tới **20 px** ở cửa sổ hẹp.

Các khung nội dung cùng cấp xếp dọc trên trang cách nhau **16 px** theo
`--panel-stack-gap`. Luồng thông thường dùng lề dưới mặc định của `.panel`.
Với lưới hoặc flex xếp dọc, khối cha có thể dùng token đó cho khoảng cách
giữa các hàng và đặt lề dưới của khung con về 0 để tránh cộng dồn.

## Thêm một giá trị mới

1. Kiểm tra thang hiện có trước — đa số trường hợp là làm tròn về bậc gần nhất.
2. Nếu thật sự thiếu, thêm token ở đúng lớp trong `tokens.css`, kèm chú thích
   nói **nó dùng để làm gì** và vì sao thang cũ không đủ. Màu mới thêm vào
   lớp 1 rồi đặt tên vai trò ở lớp 2; không viết hex tại trang.
3. Nếu là thang có test khoá hình dạng (z-index, icon, control…), cập nhật
   danh sách trong test cùng lúc.
4. Chạy `npm test`, `npm run typecheck`, `npm run build`,
   `npm run app:css-parity`.

## Bảng trong khung hẹp

Đo theo chiều rộng khung chứa bảng để thích ứng cả khi mở và thu gọn thanh điều hướng.
Giữ nguyên cỡ chữ, chiều cao hàng và vùng bấm khi giảm đệm ngang.

| Khung | Đệm ngang mỗi bên |
|---|---|
| `qc-table` | 6 px khi rộng tối đa 1060 px, 4 px khi rộng tối đa 860 px |
| `qc-wide-table` cho lịch sử nhập xuất và biên bản QC tháng | 6 px khi rộng tối đa 1260 px |

## Kiểm soát chữ và màu trên màn hình

1. **Độ đậm lấy từ token.** Chỉ thang gốc và `@font-face` ghi số. CSS,
   JSX và SVG dùng `var(--weight-…)` hoặc token độ đậm của thành phần.
   Khai báo `font` viết tắt chỉ được kế thừa bằng `font: inherit`. Canvas QC
   đọc cỡ chữ, độ đậm và phông từ `:root` mỗi lần vẽ qua `chartFonts()`.
2. **Chọn token theo vai trò.** Ví dụ, cỡ chữ tên cột dùng
   `--table-head-size`, tiêu đề thẻ nhỏ dùng `--title-card`. Cả hai hiện
   là 13,5 px và có thể thay đổi độc lập. Khi thêm biến thể, khai báo
   selector và các token cần kiểm trong `app/tests/helpers/ui-roles.mjs`.
   CSS trang chỉ được đổi `--focus-ring` sang `--danger-accent` cho trường
   không hợp lệ. Bảng lô dùng chung `--table-cell-px`. Độ rộng người dùng
   kéo được truyền qua `--lot-columns`.
3. **Đo sau khi CSS đã áp dụng.** `npm test` kiểm tra mã nguồn.
   Sau khi build, chạy `node --test app/e2e/typography.e2e.mjs` để đối chiếu
   cỡ chữ, độ đậm, màu chữ và nền với token gốc trên Electron. Ca này duyệt
   các trang điều hướng, tám thẻ Cấu hình chung, bốn chế độ ngoại kiểm và
   một số hộp thoại ở các độ rộng 1.050, 1.366 và 1.680 px. Ca này cũng
   đo cả trạng thái có điểm đã huỷ, bảng lọc trống, hồ sơ NCE và nhóm IQC đã rà soát.
   Bộ đo trong `app/e2e/ui-roles.mjs` kiểm tra giá trị mặc định rồi tạm tách
   các token trùng giá trị ngay trong phiên thử. Mỗi selector phải được đo
   trong ca điều hướng hoặc một ca nghiệp vụ có dữ liệu tương ứng. Chạy
   `npm run test:e2e` hoặc `npm run verify-release` để bao gồm nhập PDF, lịch sử
   ký, chi tiết và bộ lọc EQA, LIS, kho, NCE, CUSUM và so sánh hoá chất.

Chữ phụ trong ô dùng `--table-note-size` và `--table-note-weight`. Tiêu đề
bảng ưu tiên `--table-title-bg` khi nằm ở đầu panel. Thanh phạm vi ngoại kiểm
dùng `--surface` ở Tổng quan, Báo cáo và Khắc phục. Khoảng cách trong thanh
dùng `--toolbar-gap`.
Giữ đệm, lề và khoảng cách trên thang chung, kể cả khi dùng `calc()`.
Trang hướng dẫn Firebase mở riêng và nạp trực tiếp `tokens.css` cùng
`styles/firebase-guide.css`.

Thang chữ báo cáo in và định dạng tệp xuất được quản lý riêng.

## Test khoá từng quy tắc

Các quy tắc dưới đây nằm trong `app/tests/design-system.test.mjs`.
CSS và JSX dùng chung bộ kiểm tra vai trò trong `app/tests/helpers/css-roles.mjs`.
Khoảng cách, màu, giãn dòng và bo góc dùng token theo thuộc tính. Ô màu chú giải
dùng `--radius-marker`, ô nhập QC dùng `--leading-qc-input`. Thẻ bảng có thể dùng
kích thước đầu bảng làm khoảng cuộn để tránh che dòng đang chọn.

`app/tests/jsx-design-values.test.mjs` kiểm tra cả biểu thức trực tiếp và các hằng
cục bộ trong cùng tệp, gồm bí danh, thuộc tính rút gọn và đối tượng trải.
Giá trị tính lúc chạy và dữ liệu từ mô-đun khác cần kiểm tra trên giao diện. Đối chiếu class JSX với CSS chạy qua
`app/tests/css-parity.test.mjs` và `npm run app:css-parity`.

`app/tests/print-icon.test.mjs` kiểm tra từng nút và mục menu xuất Excel, in PDF
khi chạy `npm test`. Trên Electron, `app/e2e/export-icons.mjs` kiểm tra kích thước,
nét, màu theo nút và mẫu mũi tên dùng chung với Xuất CSV nhật ký.

| Quy tắc | Test |
| --- | --- |
| Neo màu, 4 bậc mỗi họ | bảng màu Clinical Precision giữ đúng các neo nhận diện |
| Viền bề mặt / đường chia | viền bề mặt mảnh được tách khỏi đường chia và trạng thái active |
| Thang chữ, độ đậm, dãn dòng, khoảng cách, bo góc | thang chữ, độ đậm, dãn dòng, khoảng cách, bo góc đúng hình dạng |
| Tiêu đề, header bảng | tiêu đề và header bảng đi theo thang, không tự đặt cỡ |
| Cỡ chữ trong CSS giao diện | phân tích toàn bộ giá trị khai báo `font-size`, kể cả rule lồng. Dùng token cỡ chữ đã định. `0` dành riêng cho ký tự ẩn của nút mở rộng trong Cấu hình chung |
| Control 28/32/36 | mật độ control dùng token component, không viết lại số chuẩn tại trang |
| Mọi `var()` có định nghĩa (CSS và TSX) | mọi var() trong CSS đều có định nghĩa và không tham chiếu vòng |
| WCAG AA | mọi cặp màu chữ/nền đạt WCAG AA |
| Thang Sigma một nguồn | thang màu Sigma chỉ có một nguồn, thẻ/biểu đồ/file xuất dùng chung |
| Màu biểu đồ trùng token | màu biểu đồ trùng token, biểu đồ không tự viết mã màu |
| Màu trạng thái bản in trùng màn hình | bản in dùng đúng màu trạng thái của màn hình |
| Chữ gợi ý và nhãn Sigma | chữ gợi ý và nhãn Sigma giữ màu đủ đậm khi hiển thị |
| Độ đậm | bắt buộc dùng token và có tệp phông tương ứng với 400, 500, 600 hoặc 700 |
| Chữ và màu tương tác | kiểm tra Tab tới nút thêm lần chạy, ô gộp, thẻ lọc, màu nhắc hạn, đường chia và chân hộp thoại. Kiểm tra tương phản của trang LAN độc lập ở chế độ sáng và tối |
| Màu hàng và tiêu đề khung trượt | kiểm tra token trong CSS và đo nền thực trên Electron khi rê chuột, chọn hàng, mở khung và phóng to khung ngoại kiểm |
| Chữ và màu từng thành phần | kiểm tra tên token trong CSS và giá trị hiển thị trên Electron theo cùng danh sách vai trò |
| Không dùng màu primitive (xác định theo vị trí trong Lớp 1, không theo tên) | CSS trang không được đụng thẳng vào lớp primitive |
| Lớp 2/3 không viết hex/`rgba()` thô — màu có độ đục dùng `color-mix()` trên primitive | lớp vai trò và component không viết màu thô |
| Không để token thừa | mọi token đều có chỗ dùng |
| Lưới khoảng cách | khoảng cách và giãn chữ chỉ dùng token, kể cả giá trị dự phòng và thuộc tính logic |
| Chữ, màu và khoảng cách trong JSX | kiểm giá trị viết tại chỗ trong `style` và thuộc tính SVG, kể cả nhánh điều kiện và giá trị dự phòng. Tọa độ và kích thước tính theo dữ liệu có quy tắc riêng |
| Class JSX có CSS | kiểm tên viết trực tiếp, nhánh điều kiện, chuỗi ghép và biến thể TypeScript xác định được. Đối chiếu với selector có khai báo trong CSS được nạp. Tên thiếu CSS báo theo tệp và dòng |
| Khung xếp dọc cách nhau 16 px | các khung xếp dọc dùng khoảng cách 16 px |
| Một vòng focus | chỉ có một vòng focus dùng chung; focus chuột và bàn phím không tạo hai viền accent |
| Màu, giãn dòng và bo góc trong CSS trang | PostCSS kiểm tra từng khai báo, kể cả màu theo tên, hàm màu, giá trị dự phòng, bo từng góc và các cách viết `!important` |
| Tham chiếu token | Kiểm tra tên biến cả khi có khoảng trắng, xuống dòng hoặc chú thích trong `var()` |
| Bố cục màn hình | `app/e2e/responsive-layout.e2e.mjs` đo 14 trang ở 1050 × 768, 1366 × 768 và 1920 × 1080, gồm trạng thái mở và thu gọn menu ở hai cỡ lớn. Cho phép cuộn cục bộ trong bảng, kiểm tra tràn trang và nút bị cắt hoặc chồng lên nhau trên thanh công cụ |
| EmptyState | thông báo trống chỉ dựng qua EmptyState, CSS trang không đè viền/nền |
| Chiều cao control, hàng bảng | chiều cao control và hàng bảng nằm trên thang, không tự đặt số |
| Nhãn → ô nhập | nhãn → ô nhập: một khoảng cách, một nguồn, trong khối .field |
| Nhãn không có margin-top thừa | nhãn đứng trên control dùng thang form chung |
| Comment không nuốt rule | không comment nào nuốt mất rule CSS |
| Giữa các field | khoảng cách giữa các field: một token, do khối cha tạo |
| Badge | badge: hai kiểu .tag/.pill, một chiều cao, trang không đổi hình dạng |
| Modal | modal: bốn cỡ qua prop size, trang không tự đặt độ rộng |
| Thứ tự lớp | z-index: thang theo vai trò, không số thô |
| Cỡ icon | cỡ icon: năm bậc theo khung chứa, không số thô |
| Bóng đổ, chuyển động | bóng đổ và chuyển động chỉ dùng token |
| Bộ đếm, số thứ tự bước | bộ đếm và số thứ tự bước: hai kiểu dùng chung, một kích thước |
| Không bí danh | không còn lớp bí danh: tên đồng nghĩa cũ không được định nghĩa lại |

Các móc dùng riêng cho truy vấn DOM và kiểm thử dùng thuộc tính `data-*`.
CSS in nạp qua `?raw` được tính cho tệp JSX dùng stylesheet đó.

Các test còn lại trong tệp khoá quyết định giao diện riêng của từng trang
(Sigma, Nhập QC, Westgard…), ghi lý do ngay trong thông báo lỗi.
Các tab Tổng quan, Lịch, Báo cáo và Khắc phục của Ngoại kiểm dùng cùng
quy tắc giao diện. Kiểm thử thang chữ trên Electron cũng mở từng tab này
ở các độ rộng cửa sổ dùng chung của ứng dụng.
