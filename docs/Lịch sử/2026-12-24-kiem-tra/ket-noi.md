# Cài đặt & Kết nối, phục hồi dữ liệu, Firebase, LIS và LAN

Ngày 24/12/2026 · 16 phát hiện · 5 P1, 9 P2, 2 P3. Ưu tiên xử lý các trường hợp ghi sai đích, quyết định mâu thuẫn và thay dữ liệu thiếu xác nhận.

## Cách kiểm chứng

Chạy từ gốc dự án với Node.js 26.5.0 và bản dựng `app-dist/main` tương ứng. [Mã tái hiện](ket-noi.mjs) dùng SQLite trong bộ nhớ, thư mục tạm riêng, GatewayStore thật và lớp truyền giả. Phần LAN chạy mã TypeScript của máy trạm với nguồn sự kiện giả. Không mở dịch vụ mạng, không dùng tài khoản hay dữ liệu thật.

```powershell
node "docs/Lịch sử/2026-12-24-kiem-tra/ket-noi.mjs"
```

**14/14 ca KN01–KN14 quan sát được hành vi mô tả.** Ca đạt ở đây xác nhận tái hiện được lỗi hoặc tình huống biên. Sau sửa cần đảo kỳ vọng và đưa vào hồi quy. KN15–KN16 là kết luận đọc mã, chưa thao tác cửa sổ Electron. Đối chiếu [kế hoạch ứng dụng](../../APP-PLAN.md), [hướng dẫn Gateway](<../../Vận hành/LIS Gateway - Hướng dẫn vận hành.md>) và [hướng dẫn kho](<../../Vận hành/Kho vật tư và hoá chất.md>). Đường dẫn mã dưới đây tính từ gốc dự án.

## Sao lưu và Firebase

### KN01 · P1 · Tự tải đè máy có phiếu kho và lịch ngoại kiểm đã nộp

- `app/main/ipc/firebase-handlers.ts:177–189,237–263,317–329` chỉ dò một số bảng, so sánh hoá chất và tên đơn vị để xác định máy trống.
- Khi chưa bật chế độ vận hành, chưa đặt tên đơn vị hay thêm máy, lập một phiếu nhập 3 hộp và một lịch EQA chung rồi đánh dấu đã nộp. Kết nối kho Firebase mẫu có dữ liệu khác. Kết quả là `in-sync`, số phiếu và số lịch đã nộp cùng từ 1 xuống 0, tự ghi lại đám mây một lần. Có bản SQLite an toàn. Người dùng phải tìm và phục hồi bản này để lấy lại dữ liệu.
- So sánh với trạng thái khởi tạo chuẩn của mọi phân hệ. Khi có dữ liệu do người dùng nhập hoặc chưa xác định được, yêu cầu chọn hướng trước khi thay dữ liệu. Kiểm tra cả trường hợp chỉ có một phiếu kho hoặc chỉ có một lịch.

### KN02 · P1 · Chế độ vận hành vẫn cho lùi dấu nộp EQA

- `app/main/db/table-io.ts:115–142,169–180,285–288`, `app/main/db/schema.ts:572–601`, `app/main/ipc/backup-handlers.ts:237–256`. Danh sách bảo vệ đợt, kết quả, quyết định EQA bỏ qua lịch và dấu nộp.
- Bật vận hành, tạo lịch, xuất SQLite, đánh dấu đã nộp rồi nạp tệp vừa xuất. Phục hồi thành công, cờ vận hành còn bật nhưng `submitted_at` từ có giá trị thành rỗng. Lịch có thể lại hiện là chưa nộp hoặc quá hạn. Bản an toàn và nhật ký vẫn tồn tại.
- So sánh trạng thái nộp, người nộp và phiên bản ở lịch chung và từng cặp lịch–máy trước cả phục hồi tệp lẫn Firebase. Chỉ so mã lịch sẽ bỏ sót ca này. Kiểm thử cả nộp một phần. Việc cho phép hoàn nộp có chủ đích cần quy định riêng theo SOP.

### KN03 · P2 · Đổi thứ tự khoá JSON làm gói hợp lệ bị từ chối

- `app/main/domain/backup.ts:26–36,56–61`, `app/main/domain/firebase-client.ts:63–76`, `app/main/ipc/firebase-handlers.ts:168–175,295–306`. Mã kiểm tra phụ thuộc chuỗi JSON dựng lại sau truyền.
- Đảo thứ tự thuộc tính của `backup.data`, giữ nguyên mọi giá trị và thứ tự các dòng trong từng bảng. So sánh sâu vẫn bằng nhau nhưng kiểm tra báo `checksum-mismatch`, kết nối báo `invalid-remote`.
- Đây là mô phỏng biến đổi biểu diễn. [Tài liệu Firebase REST](https://firebase.google.com/docs/database/rest/retrieve-data#filtering-data) chỉ nêu rõ thứ tự không xác định với truy vấn có lọc. Ứng dụng đọc toàn bộ nút. Chưa xác nhận tần suất hay cách máy chủ thật trả nút này. Nên lưu bản tuần tự hoá nguyên vẹn có phiên bản, kiểm tra cả trường null và bảng rỗng khi thử bằng trình giả lập RTDB. Giữ kiểm tra toàn vẹn cho bản cũ.

### KN04 · P2 · Báo đồng bộ thất bại khi CSDL đã được thay

- `app/main/ipc/firebase-handlers.ts:250–263,355–365`, `app/renderer/store/settings-store.ts:158–163`, `app/renderer/pages/SettingsPage.tsx:260–263`.
- Chọn tải khi có xung đột, cho đọc thành công rồi giả lập mất mạng lúc đẩy bản gộp. Kết quả trả `sync-failed`, máy tại chỗ đã được thay bằng máy của bản tải, cờ chờ vẫn bật. Cảnh báo lỗi chung dễ khiến người dùng tải lần nữa và mất phần vừa sửa.
- Tách trạng thái đã phục hồi và đang chờ đẩy. Trả đường dẫn bản an toàn, cập nhật toàn màn hình và cho thử lại riêng bước đẩy có kiểm tra phiên bản.

### KN05 · P2 · Lịch thử lại biến mất sau khi khởi động lại

- `app/main/ipc/firebase-handlers.ts:68–78,193–209,399–439`, `app/main/index.ts:251–258`.
- Đẩy thành công lần đầu, thêm máy, cho lần đẩy khi thoát lỗi. Trước khi tái tạo bộ đồng bộ, `hasPendingPush()` là true. Khôi phục phiên trên cùng CSDL, mạng đã tốt, trạng thái kết nối là true nhưng không có lần đẩy chờ. Gọi đẩy phần chờ vẫn không đưa máy mới lên.
- Lưu bền phiên bản thay đổi chưa đẩy, chỉ xoá khi đúng phiên bản đã ghi xong. Lập lại lịch sau khi mở, vẫn tôn trọng trạng thái chờ chọn hướng. Ca thử cô lập bộ đồng bộ, thao tác ghi nhật ký tiếp theo như đăng nhập có thể lập lịch mới.

## LIS Gateway

### KN06 · P1 · Nhận dòng Glucose nhưng ghi điểm Urê

- `app/renderer/pages/SettingsPage.tsx:519–526`, `app/main/ipc/lis-handlers.ts:228–264`, `app/main/gateway/store.ts:140–150`.
- Mở hàng chờ thấy Glucose lô A01. Trước khi bấm Nhận, cập nhật ánh xạ nguồn sang Urê lô B01 cùng đơn vị, cả hai đích hợp lệ. Main chỉ lấy mã từ dòng đã xem rồi ghi vào Urê theo ánh xạ mới. Người dùng chưa duyệt đích này.
- Giữ bước đọc lại từ Gateway. So khớp phiên bản ánh xạ và đích người dùng vừa xem. Nếu đổi, không ghi, yêu cầu đối chiếu lại. Kiểm thử riêng đổi mức, đổi lô và đổi máy.

### KN07 · P1 · Gateway đã Bỏ nhưng QC Lab vẫn có điểm hiệu lực

- `app/main/ipc/lis-handlers.ts:236–266,271–286`, `app/main/gateway/store.ts:192–205`.
- Giữ phản hồi danh sách chờ của thao tác Nhận sau khi Gateway đọc xong. Bỏ cùng bản tin, đợi quyết định hoàn tất rồi trả phản hồi đã giữ. QC Lab ghi một điểm chưa huỷ. Gateway giữ `rejected`, xác nhận nhận bị từ chối, làm mới không thấy dòng. Điểm vẫn tham gia đánh giá.
- Tuần tự hoá Nhận và Bỏ theo mã tại main. Nếu có nhiều tiến trình quyết định, dùng cơ chế giữ bản tin tại Gateway có phiên bản và khôi phục khi gián đoạn. Tách xung đột quyết định khỏi lỗi mạng và hiện việc cần đối chiếu. Giữ nguyên quy trình huỷ QC có nhật ký.

### KN08 · P2 · Mất phản hồi sau khi Gateway đã nhận khiến biên nhận thiếu xác nhận

- `app/main/ipc/lis-handlers.ts:148–159,190–202,245–249`, `app/renderer/store/settings-store.ts:140–149`.
- Cho Gateway ghi `imported` xong mới làm rơi phản hồi. Hai lần làm mới vẫn chỉ có một lần gửi xác nhận, `acknowledged_at` rỗng. Không tạo điểm trùng. Hướng dẫn làm mới để thử lại không hiệu quả vì bản tin đã ra khỏi danh sách chờ.
- Duyệt cả biên nhận cục bộ chưa xác nhận theo lô giới hạn. Kiểm tra đúng nguồn và trạng thái cuối, gửi lại quyết định có thể lặp an toàn. Báo riêng bản tin thiếu hoặc đã bị bỏ.

### KN09 · P1 · Hai bên lưu dấu vết đích khác nhau dù báo thành công

- `app/main/ipc/lis-handlers.ts:153–158,257–266`, `app/main/gateway/store.ts:140–150,199–204`, `app/main/gateway/validation.ts:78–82`.
- Đổi ánh xạ sau khi QC Lab đã lưu Glucose và ngay trước khi Gateway ghi quyết định. `lis_imports.record_json` giữ Glucose, danh sách `imported` của Gateway giữ Urê, không có cảnh báo. Khác KN06, tại thời điểm ghi điểm, đích cục bộ vẫn đúng với dòng đã xem.
- Gắn phiên bản ánh xạ đã dùng vào quyết định. Gateway lưu đích thực nhận theo phiên bản đã phát và ghi riêng thay đổi cấu hình xảy ra sau đó. Giữ khả năng gửi lại khi ánh xạ đã tắt.

### KN10 · P2 · Hai lần đo cùng ngày không phân biệt được khi thiếu mã chạy

- `app/main/gateway/validation.ts:43–50`, `app/main/domain/lis-client.ts:43–56`, `app/main/domain/entry-validation.ts:83–86`, `app/main/ipc/entry-handlers.ts:513–517`, `app/renderer/pages/SettingsPage.tsx:314–317,519–543`.
- Gửi hai mã nguồn khác nhau lúc 07 giờ và 21 giờ cùng ngày Việt Nam, cùng mức, lô, giá trị, thiếu `runId` theo hợp đồng cho phép. Bốn ô trên hai dòng giống hệt. Nhận dòng đầu dùng mã mặc định ngày kèm `-1`, dòng sau báo `duplicate-run`.
- Hiện thời điểm đo theo giờ vận hành, máy, nguồn, mã tin, đơn vị và mã chạy ngay khi đối chiếu và xác nhận Bỏ. Giữ chặn trùng. **Cần SOP** để xác định nguồn phải cấp mã hay người phụ trách xác nhận nhóm chạy, tránh tự ghép hoặc tách các mức chỉ dựa vào thời gian.

## LAN, sao lưu cục bộ và giao diện

### KN11 · P2 · Máy trạm bỏ lỡ dữ liệu trong lúc mất kết nối

- `app/main/lan/http-server.ts:122,179–182`, `app/renderer/lan/http-api.ts:41–55`, `app/renderer/lib/useStoreInvalidation.ts:15–22`, `app/renderer/lib/useCatalog.ts:82–98`.
- Mô phỏng mở SSE, nhận một thông báo, mất kết nối, phát sinh ghi khi không có kết nối rồi mở lại. Máy trạm vẫn chỉ có một thông báo. Máy chủ chỉ gửi dòng chú thích lúc nối lại. Trang đang mở có thể giữ dữ liệu cũ tới lần thay đổi liên quan tiếp theo.
- Khi nối lại, đối chiếu phiên bản dữ liệu và nạp lại các bảng cần thiết, giữ bản nháp kèm cảnh báo nếu nguồn đổi. Cần chạy thêm kiểm thử hai máy thật.

### KN12 · P3 · Mốc sao lưu của máy bị lùi

- `app/main/ipc/backup-handlers.ts:180–196,202–208,255–259`, `app/main/domain/cloud-backup.ts:10–12`, `app/renderer/lib/backup-status.ts:1–3`.
- Xuất tệp lần đầu rồi nạp lại ngay. Mốc sao lưu từ có giá trị về null, kích thước về 0, giao diện suy ra chưa sao lưu trên máy này. Tệp vẫn nguyên vẹn.
- Giữ hai khoá mốc và kích thước riêng tại máy khi phục hồi và đồng bộ. Tách thời điểm tạo bản được nhập khỏi lần xuất gần nhất của máy.

### KN13 · P2 · Phục hồi tệp khác nội dung đã xác nhận

- `app/main/ipc/desktop-operations.ts:58–61,119–143`, `app/main/ipc/backup-handlers.ts:225–231`.
- Chọn bản A, trong lúc đợi xác nhận xuất lại bản B hợp lệ cùng đường dẫn. Bản B có số dòng khác. Bước thực thi kiểm tra lại định dạng nhưng nạp B mà không yêu cầu duyệt lại.
- Dùng bản chụp tạm cố định từ lúc duyệt hoặc đối chiếu nội dung với bản đã xác nhận ngay trước khi ghi. Nếu đổi, mở lại bước xem trước.

### KN14 · P2 · Nhật ký Bỏ tại QC Lab thiếu mã bản tin

- `app/renderer/store/settings-store.ts:147–151`, `app/main/ipc/lis-handlers.ts:275–285`, `app/main/gateway/store.ts:201–204`.
- Bỏ hai bản tin theo đúng giao diện chỉ truyền mã. Gateway có hai bản tin đã bỏ, QC Lab có hai dòng hoạt động với cả `detail` và `target` trống. Không ghép được hai nhật ký theo mã.
- Ghi UUID và mã nguồn trong nhật ký cục bộ. Việc bắt buộc nhập lý do cần SOP. Giữ riêng dấu vết Gateway.

### KN15 · P2 · Biểu mẫu có thể ghi lại tên đơn vị cũ sau phục hồi

- Đọc mã tại `app/renderer/pages/SettingsPage.tsx:124–143,169–177,215–225,361–365`, `app/renderer/store/settings-store.ts:93–103,158–163`.
- Mở trang ở đơn vị A rồi phục hồi đơn vị B và giữ tài khoản, không rời trang. Store nạp lại hồ sơ nhưng cờ `seeded` vẫn bật. Ô tên tiếp tục dùng trạng thái A, trong khi ảnh có thể lấy từ B. Lưu thông tin sẽ gửi lại tên cũ. Có cùng nguy cơ sau xoá dữ liệu thử hoặc tải Firebase.
- Khi thay toàn bộ dữ liệu, xác nhận xử lý nháp, đặt lại biểu mẫu và ảnh chờ theo hồ sơ mới. Nghiệm thu cả trường hợp giữ phiên và phải đăng nhập lại.

### KN16 · P3 · Tự kiểm tra LIS mỗi 5 phút chỉ chạy khi mở Cài đặt

- Đọc mã tại `app/renderer/pages/SettingsPage.tsx:103–121,489`, `app/renderer/router.tsx:80–89`. Bộ hẹn giờ thuộc trang, bị xoá khi chuyển sang Nhập QC. Khi quay lại trang, ứng dụng mới kiểm tra ngay.
- Nếu chỉ cần kiểm tra trong lúc mở trang, ghi rõ phạm vi trên nhãn. Nếu SOP yêu cầu theo dõi cả phiên, đặt một bộ hẹn giờ ở cấp phiên phù hợp quyền, tránh nhiều máy đồng thời gửi lại xác nhận.
