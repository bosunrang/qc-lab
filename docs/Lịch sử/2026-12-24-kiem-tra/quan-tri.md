# Người dùng và Nhật ký hoạt động

Ngày 24/12/2026 · **12 phát hiện, gồm 2 P1, 6 P2 và 4 P3.** Ưu tiên bảo toàn tên người nhận việc khi xoá tài khoản và giữ dữ liệu gốc trước khi gỡ nhật ký cũ.

| Thẻ | P1 | P2 | P3 |
| --- | --- | --- | --- |
| Người dùng | ND01 | ND02, ND03 | ND04, ND05 |
| Nhật ký hoạt động | NK01 | NK02, NK03, NK04, NK05 | NK06, NK07 |

P1 có nguy cơ mất thông tin cần truy nguyên sau thao tác xoá. P2 ảnh hưởng phân công, mô tả công việc hoặc diễn giải lịch sử. P3 gồm vướng mắc tra cứu, bản ghi thừa và rủi ro có điều kiện ở hợp đồng IPC. Mức ưu tiên phục vụ sửa phần mềm. Phòng xét nghiệm cần quyết định quy trình bàn giao, phạm vi ký và yêu cầu lưu trữ theo SOP của đơn vị.

## Phạm vi và cách đọc kết quả

Đã đối chiếu [kiến trúc ứng dụng](../../APP-PLAN.md), nhất là dòng 456–461, 770 và 862, với [thiết kế NCE](<../../Nghiệp vụ/NCE-REDESIGN-2026-10-12.md>) và [biên bản trước](<../2026-12-24 - Rà soát QC Lab 1.1.9.md>). Đọc luồng từ biểu mẫu, danh sách, bộ lọc và kho trạng thái qua `app/shared/qc-api.d.ts:230–267,1110–1118,1198–1202`, `app/main/preload.ts:18–22,63–67` đến xử lý nghiệp vụ và SQLite. Thao tác quản trị người dùng và nhật ký chỉ có trên máy chính theo `app/main/ipc/operations.ts:184–189,231–235`.

Chạy [chương trình chẩn đoán](./quan-tri.mjs) từ thư mục gốc với Node.js 26.5.0 và phần main đã biên dịch trong `app-dist`.

```powershell
node "docs/Lịch sử/2026-12-24-kiem-tra/quan-tri.mjs"
```

**12/12 ca xác nhận hiện tượng trước sửa.** Mỗi ca dùng SQLite `:memory:` riêng với tài khoản giả, giờ giả lập trong tiến trình thử. Các ca dùng hàm thật của ứng dụng. Phần giao diện chỉ chạy riêng hàm tóm tắt quyền, lập thay đổi, đối chiếu CSV và kho trạng thái nhật ký. Chưa thao tác trong cửa sổ Electron, hộp thoại tệp hay hệ thống thật. Không kết luận có dữ liệu thực tế đã mất. ND03 kiểm điều kiện hiển thị, ND05 mô phỏng hai lệnh nối tiếp, NK04 dựng bản ghi theo mẫu ứng dụng, NK07 dùng IPC giả nối vào truy vấn thật.

## Người dùng

### ND01 · P1 · Xoá tài khoản làm mất tên người phụ trách việc đang mở

**Bằng chứng.** Tạo hồ sơ nguồn khác và một hành động khắc phục, cùng giao cho “Kỹ thuật viên thử”. Sau khi xoá tài khoản qua `deleteUser`, đọc lại cả hai vẫn có `status=open`, `owner_user_id=ktv-cu` nhưng `owner_name` đều rỗng. Hộp xác nhận chỉ nhắc giữ nhật ký. Phần đọc hồ sơ tra tên từ bảng tài khoản hiện tại. Giao diện chuyển thành “Chưa ghi nhận” và dấu gạch ngang.

**Vị trí** · `app/renderer/pages/UsersPage.tsx:37–40`, `app/main/ipc/auth-handlers.ts:374–390`, `app/main/db/nce-repository.ts:27–30,51–56,67–74`, `app/renderer/pages/actions/DossierPage.tsx:182`, `app/renderer/pages/actions/DossierActions.tsx:81`.

**Tác động và xử lý.** Người theo dõi không thể phân biệt chưa giao việc với đã giao cho tài khoản bị xoá. Khi còn việc, hiển thị danh sách cần bàn giao trước khi xoá. Giữ tên ở thời điểm phân công và lịch sử bàn giao. Với dữ liệu đã thiếu tên, hiển thị mã còn lại và yêu cầu đối chiếu. Tránh tự nối bằng tên đăng nhập có thể cấp lại.

### ND02 · P2 · Có thể giao hồ sơ và hành động cho KTV không mở được thẻ xử lý

**Bằng chứng.** Chỉ chọn Tổng quan cho KTV. Hàm `canUserAccessPage('actions', user)` trả về `false`. KTV vẫn có trong `listNceUsers()` và hai lệnh tạo hồ sơ, thêm hành động đều nhận mã KTV đó. Danh sách và bước kiểm tra chỉ xét tình trạng hoạt động cùng vai trò ghi.

**Vị trí** · `app/renderer/pages/users/UserEditorModal.tsx:52–75`, `app/main/domain/page-roles.ts:39,83–90,102–104`, `app/main/ipc/access-gate.ts:58–60,92–97`, `app/main/ipc/nce-handlers.ts:224–237,340,437`, `app/renderer/pages/actions/CreateNceModal.tsx:192`.

**Tác động và xử lý.** Người được giao không tự mở hồ sơ trong ứng dụng. Người báo cáo vẫn có thể nộp duyệt nếu đáp ứng điều kiện. Cảnh báo khi phân công hoặc thu thẻ của người còn việc. Nếu SOP yêu cầu người nhận tự xử lý trong ứng dụng, kiểm điều kiện mở thẻ ở cả danh sách và lúc lưu. Nếu có người ghi thay, ghi nhận riêng trách nhiệm đó.

### ND03 · P2 · Mô tả ba quyền nghiệp vụ thiếu phạm vi ký và đánh giá

**Bằng chứng.** KTV có các thẻ Khắc phục sự cố, Ngoại kiểm và Báo cáo. Chọn đủ ba quyền. Hàm tóm tắt dùng chung với biểu mẫu không nhắc ký tháng, ký ngoại kiểm hoặc đánh giá ảnh hưởng bệnh nhân. Các điều kiện tương ứng đều đúng trong ca thử. Chưa ký báo cáo hoặc ghi quyết định chuyên môn.

| Quyền | Nội dung quản trị viên thấy | Tác vụ dùng chung điều kiện |
| --- | --- | --- |
| `qc.config` | Cấu hình Mean/SD và TEa | Ký xem xét nội kiểm tháng trên máy chính |
| `nce.approve` | Duyệt đóng hồ sơ NCE | Ký xem xét ngoại kiểm |
| `nce.release` | Cho phép hoạt động trở lại | Quyết định ảnh hưởng bệnh nhân |

**Vị trí** · `app/renderer/pages/users/user-access.ts:6–19`, `app/renderer/pages/users/UserEditorModal.tsx:169–179`, `app/renderer/pages/report/MonthlyReviewPanel.tsx:74`, `app/main/ipc/report-handlers.ts:275–278`, `app/renderer/pages/eqa/EqaReports.tsx:51`, `app/main/ipc/eqa-report-handlers.ts:174–182`, `app/main/ipc/nce-handlers.ts:93–100`.

**Tác động và xử lý.** Khi phân công theo mô tả, quản trị viên dễ hiểu thiếu các trách nhiệm đi kèm. Liệt kê đủ tác vụ và điều kiện cần thẻ tương ứng tại cả biểu mẫu và danh sách. Việc tách riêng thẩm quyền ký cần căn cứ SOP. Các kiểm tra chuyên môn khác của từng báo cáo vẫn áp dụng.

### ND04 · P3 · Bấm lưu khi chưa sửa vẫn tạo sự kiện thay đổi

**Bằng chứng.** Giữ nguyên tên, vai trò, các thẻ và quyền. Hàm lập thay đổi bỏ qua các lựa chọn không đổi. Toàn bộ dòng `users` trước và sau giống nhau, nhưng nhật ký ghi “Sửa người dùng” và phát thông báo đổi cả `activity` và `users`.

**Vị trí** · `app/renderer/pages/users/user-access.ts:26–34`, `app/renderer/pages/users/UserEditorModal.tsx:111–123`, `app/main/ipc/auth-handlers.ts:251–265`.

**Tác động và xử lý.** Làm tăng số lần sửa khi tra soát. Đối chiếu phiên bản và giá trị chuẩn hoá trước khi ghi. Dùng `w.noChange` nếu giống nhau. Nếu SOP cần ghi cả hành động xác nhận lại, dùng nhãn riêng cho hành động này.

### ND05 · P3 · Thao tác xoá chưa đối chiếu phiên bản đã xem

**Bằng chứng.** Đọc tài khoản, đổi thẻ sang Nhập QC, rồi xử lý lệnh theo bản đã đọc. Lệnh khoá báo `stale`. Lệnh xoá chỉ mang `id` nên vẫn xoá được bản đã thay đổi. Đã tái hiện ở mức hợp đồng giữa các hàm. Chưa chứng minh hai thao tác có thể xen nhau trong cửa sổ Electron duy nhất.

**Vị trí** · `app/renderer/pages/UsersPage.tsx:32–40`, `app/renderer/store/users-store.ts:35–36`, `app/shared/qc-api.d.ts:1115–1118`, `app/main/ipc/auth-handlers.ts:252–254,374–390`.

**Tác động và xử lý.** Nếu danh sách cũ hơn dữ liệu thực tế, xác nhận xoá có thể áp dụng cho hồ sơ vừa đổi. Gửi thêm `expectedVersion`, đọc lại trong giao dịch, yêu cầu đối chiếu khi có thay đổi. Kiểm việc cần bàn giao theo ND01 riêng vì phiên bản tài khoản không bao quát hồ sơ được giao.

## Nhật ký hoạt động

### NK01 · P1 · CSV lưu trữ thiếu dữ liệu nhận diện và thời điểm gốc của dòng bị gỡ

**Bằng chứng.** Ghi một sự kiện lúc `2020-10-25T03:04:05.678Z` với mã tài khoản `ktv-cu` và máy `may-thu`. Xem trước lưu trữ 12 tháng vào ngày 24/12/2026. CSV chỉ có giờ `10:04 25/10/2020` ở môi trường thử. Tệp thiếu mã dòng, mã tài khoản, mã máy và thời điểm đầy đủ. Cả CSV toàn bộ và CSV của đoạn lưu trữ đều dùng cùng phép chuyển đổi. Hàm đối chiếu từ chối tệp thêm một khoảng trắng và nhận bản đúng từng byte trong bộ nhớ. Khi gọi lệnh lưu trữ với bản xem trước này, dòng cũ đã được gỡ khỏi SQLite thử.

**Vị trí** · `app/main/ipc/shared.ts:128–143`, `app/main/db/audit-row.ts:5–12`, `app/main/domain/audit-format.ts:7–14`, `app/main/ipc/audit-handlers.ts:50–57,158–171,199–215`, `app/renderer/lib/export.ts:32–41`, `app/renderer/pages/AuditPage.tsx:226–237`.

**Tác động và xử lý.** So khớp tệp xác nhận bản đã lưu giống bản đã tạo. Nếu chỉ còn CSV thì không thể đọc lại đầy đủ nguồn thao tác, tài khoản đã cấp lại hoặc thời điểm chính xác. Trước khi gỡ, bổ sung trường gốc và phiên bản định dạng, giữ riêng các cột dễ đọc. Kiểm thử đọc ngược từng trường của đoạn cần gỡ. Thời hạn lưu và loại hồ sơ bắt buộc do đơn vị quy định. Chưa đánh giá các bản sao lưu độc lập.

### NK02 · P2 · Nhật ký chỉ ghi số thẻ khi thay quyền truy cập

**Bằng chứng.** Lần đầu chỉ giữ Nhập QC, lần sau chỉ giữ Six Sigma. Dữ liệu trả về lần lượt là `['entry']` và `['sigma']`. Hai dòng “Sửa người dùng” có nội dung giống hệt nhau là “Cập nhật "ktv-thu": KTV · 1 thẻ, hoạt động”. Nhật ký quyền nghiệp vụ riêng có danh sách trước và sau, nhưng không chứa thay đổi thẻ.

**Vị trí** · `app/renderer/pages/users/user-access.ts:27–33`, `app/main/ipc/auth-handlers.ts:196–201,214–218,251–263`.

**Tác động và xử lý.** Không thể xác định thẻ nào được thêm hoặc bỏ chỉ từ nhật ký. Ghi các mã thẻ trước và sau cùng mã tài khoản được chỉnh. Phân biệt trường hợp mặc định theo vai trò với trường hợp chọn đích danh.

### NK03 · P2 · Hai tài khoản kế tiếp có nhãn lọc giống hệt nhau

**Bằng chứng.** Ghi sự kiện Mẫu A, xoá tài khoản cũ, dựng tài khoản mới có cùng họ tên và tên đăng nhập rồi ghi Mẫu B. Truy vấn trả hai `actor_key` khác nhau. Cả hai lựa chọn đều hiện “Kỹ thuật viên thử · @ktv-thu”. Lọc riêng từng mã trả đúng mẫu khác nhau.

**Vị trí** · `app/main/ipc/audit-handlers.ts:19–21,105–108,137–142`, `app/renderer/pages/AuditPage.tsx:136–141,160–161`, `app/main/ipc/auth-handlers.ts:203–215,385–388`.

**Tác động và xử lý.** Người xem khó chọn đúng lịch sử và dễ bỏ qua một phần khi đối chiếu. Khi phát hiện trùng nhãn, hiển thị thêm mã tài khoản hoặc khoảng hoạt động ở cả bộ lọc và dòng dữ liệu. Giữ cách tách lịch sử theo mã hiện tại.

### NK04 · P2 · Sự kiện không có vai trò bị xếp thành “Chỉ xem”

**Bằng chứng.** Ghi sự kiện thử theo đúng mẫu tác nhân kích hoạt trước đăng nhập, với vai trò rỗng. Truy vấn `chi xem` trả một dòng, hàm dựng nhãn và CSV đều cho “Chỉ xem”. Ca này không kích hoạt phần mềm.

**Vị trí** · `app/main/licensing/license-service.ts:43–49`, `app/main/ipc/software-operations.ts:27`, `app/main/domain/page-roles.ts:50–52,113–116`, `app/main/domain/audit-filter.ts:36–43`, `app/main/ipc/audit-handlers.ts:54`, `app/renderer/pages/AuditPage.tsx:161`.

**Tác động và xử lý.** Sự kiện hệ thống xuất hiện như thao tác của một người chỉ xem. Dùng hàm dựng nhãn riêng cho nhật ký. Hiển thị “Hệ thống” nếu xác định rõ nguồn, còn lại ghi “Chưa xác định” khi thiếu vai trò. Dùng cùng nhãn cho bảng, tìm kiếm và CSV.

### NK05 · P2 · Bộ định dạng ngày viết lại cả mã máy trong chi tiết

**Bằng chứng.** Lưu máy tên `X-2026-13-40-A` qua xử lý cấu hình. Đối tượng và mô tả SQLite giữ nguyên. Mô tả trên bảng và trong CSV lại ghi `X-40/13/2026-A`. Tìm theo mã bị đổi cũng ra kết quả. Biểu thức thay thế áp dụng cho mọi chuỗi giống mẫu ngày, kể cả giá trị không phải ngày có thật.

**Vị trí** · `app/main/ipc/config-catalog-handlers.ts:69–74`, `app/main/domain/audit-format.ts:16–21`, `app/main/domain/audit-filter.ts:36–43`, `app/renderer/pages/AuditPage.tsx:163–164`, `app/main/ipc/audit-handlers.ts:54`.

**Tác động và xử lý.** Một sự kiện có thể nêu hai tên khác nhau cho cùng máy. Chỉ định dạng trường đã xác định là ngày. Giữ nguyên mô tả tự do và mã định danh trong dữ liệu lưu trữ. Thử thêm mã trùng ngày hợp lệ để tránh tái phát.

### NK06 · P3 · Sao chép mã dòng hoặc tên đăng nhập từ bảng để tìm không ra kết quả

**Bằng chứng.** Với một dòng duy nhất, gõ `#1` hoặc `@ktv-thu` trả về 0. Bỏ ký tự đầu thì cả hai đều trả về 1. Tìm không dấu `nhan mau` cũng trả đúng 1. Hàm tìm kiếm đưa vào số thứ tự và tên đăng nhập thuần, còn bảng thêm ký tự đầu.

**Vị trí** · `app/renderer/pages/AuditPage.tsx:143–144,160–161`, `app/main/domain/audit-filter.ts:33–44`, `app/main/ipc/audit-handlers.ts:119–121`.

**Tác động và xử lý.** Người tra cứu dễ hiểu nhầm dòng đã biến mất. Cho phép tìm đúng số thứ tự với `#` và tên đăng nhập với `@`. Duy trì tìm không dấu như hiện tại.

### NK07 · P3 · Bảng còn hiển thị dòng ngoài từ khoá mới trong khi chờ truy vấn

**Bằng chứng.** Nạp “Mẫu A” ca sáng và “Mẫu B” ca chiều. Gọi `setQuery('Ca sáng')` trên kho trạng thái thật. Từ khoá đổi ngay, danh sách vẫn có hai mẫu. Sau khi chạy `load()` chỉ còn Mẫu A. Kho trạng thái hẹn 220 ms trước khi tự truy vấn. Ca thử gọi tải chủ động để quan sát hai trạng thái, chưa đo thời gian chờ thực tế trên giao diện.

**Vị trí** · `app/renderer/store/audit-store.ts:53–69,76–83`, `app/renderer/pages/AuditPage.tsx:143–144,158–174`.

**Tác động và xử lý.** Có thể đọc nhầm dòng hoặc tổng số khi vừa thay bộ lọc, đặc biệt với nhật ký nhiều dòng. Hiện trạng thái đang lọc và đánh dấu kết quả trước đang chờ thay thế cho đến khi truy vấn mới nhất hoàn tất.

## Các hành vi cần giữ khi sửa

- ND05 xác nhận thao tác khoá từ phiên bản cũ đã bị chặn. NK01 xác nhận hàm đối chiếu nhận đúng nội dung tệp và phát hiện khác biệt một byte.
- NK03 xác nhận lọc theo mã tài khoản tách đúng hai lịch sử. NK06 xác nhận tìm không dấu vẫn hoạt động.
- Xuất CSV toàn bộ theo thứ tự ghi, dù có bộ lọc trên bảng, là chủ đích ở `app/main/ipc/audit-handlers.ts:146–153` và `app/renderer/pages/AuditPage.tsx:147–149`. Khi kiểm thử sau sửa cần giữ phạm vi này.
