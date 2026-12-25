# Ngoại kiểm · Rà soát ngày 24/12/2026

Có **15 phát hiện**, gồm **4 P1**, **9 P2** và **2 P3**. Các tình huống này cho biết phần mềm có thể làm sai điều gì. Chưa kiểm tra dữ liệu vận hành của phòng xét nghiệm để xác định sự cố đã xảy ra hay chưa.

- P1 có khả năng làm sai nguồn số liệu, xếp loại hoặc căn cứ ký duyệt. Ưu tiên sửa trước khi sử dụng các luồng tương ứng.
- P2 làm sai thông tin hỗ trợ, trạng thái nghiệp vụ hoặc xảy ra khi gặp điều kiện đặc biệt. Nên sửa trong đợt tiếp theo.
- P3 gây nhầm lẫn khi đọc thông tin hoặc in phiếu, có phạm vi ảnh hưởng hẹp.

**Cách kiểm tra.** Đối chiếu [kế hoạch ứng dụng](../../APP-PLAN.md), [quyết định nghiệp vụ EQA N-01 đến N-16](../../Nghiệp%20vụ/EQA-REVIEW-2026-10-28.md) và [thiết kế nhập tệp](../../Nghiệp%20vụ/EQA-PLAN-2026-10-28.md) với mã trong `app/main/domain/eqa`, các handler `eqa-*`, phần dung nạp EQA của Sigma, NCE và cấu hình xét nghiệm. Ở giao diện, tập trung vào nhập đơn và hàng loạt, duyệt phiếu, bản nháp, tổng kết năm, thông tin biểu đồ, lịch, nộp kết quả và lập hồ sơ khắc phục. Số dòng bên dưới tính từ đầu từng tệp trong thư mục `app/`. Đây là kiểm tra tính nhất quán của phần mềm theo quy ước dự án.

**Tái hiện.** Chạy [ngoai-kiem.mjs](ngoai-kiem.mjs) từ thư mục gốc khi đã có `app-dist/main`.

```powershell
node "docs/Lịch sử/2026-12-24-kiem-tra/ngoai-kiem.mjs"
```

Các số dòng ghi sau chữ “ca” trỏ đến script. Chương trình in kết quả thực tế, không thay đổi mã sản phẩm hay dữ liệu đang dùng. Dữ liệu được tạo riêng trong SQLite bộ nhớ. Các ca PDF chỉnh bản sao lớp chữ và tọa độ ở `app/tests/fixtures`, không thay đổi tệp gốc. Hai phiên làm việc được mô phỏng bằng thứ tự gọi handler. Các ca giao diện dựa vào mã và dữ liệu trả về, chưa thao tác trên Electron hoặc kiểm tra tệp PDF/Word xuất thực tế. Các ca thử dưới đây đã chạy với bản main biên dịch sẵn tại thời điểm rà soát.

## P1 · Ưu tiên cao

### E01 · Thêm mẫu sau làm thay đổi kỳ Bias của mẫu trước

**Ca 145.** M1 có ngày báo cáo 28/02/2026 và được chọn khi tính Bias tháng 2 với cửa sổ một tháng. Thêm M2 cùng máy và đợt, báo cáo ngày 01/03. Chuỗi EQA vẫn giữ đúng hai ngày. Sigma trả về 0 mẫu tháng 2 và ghi lý do `after-period` cho cả hai, cùng mang ngày 01/03. Người lập kỳ có thể chọn thiếu hoặc thừa mẫu khi áp dụng Bias.

**Vị trí.** `main/ipc/eqa-handlers.ts:274–277,303–309` cập nhật ngày chung của đợt theo lần nhập. `main/ipc/sigma-handlers.ts:665–692` dùng ngày chung cho tất cả mẫu.

**Đề xuất.** Tra theo đúng máy và mẫu bằng `createEqaSourceLookup` trong `main/domain/eqa/report-source.ts:87–103`. Chỉ dùng ngày chung cho dữ liệu cũ thiếu nguồn chi tiết. Kiểm tra hai thứ tự nhập, hai máy khác nhau và trường hợp nhập lại đúng một mẫu. Kiểm tra lại các kỳ Sigma đã lấy EQA ở ranh giới tháng trước khi kết luận sai lệch thực tế.

### E02 · Xét nghiệm được ghi có thể khác xét nghiệm đã xem trước

**Ca 71.** Đợt 1 đã ghi ánh xạ mã Na của máy A vào xét nghiệm X. Người thứ nhất xem trước đợt 2 và thấy X. Người thứ hai ghi đợt 3, đổi ánh xạ đó sang Y trên cùng máy. Khi người thứ nhất nhấn ghi, kết quả đợt 2 gắn với Y dù người này không hề đổi lựa chọn. Có thể đưa kết quả vào sai chuỗi, sai hồ sơ khắc phục và sai nguồn Bias.

**Vị trí.** `renderer/pages/eqa/import-model.ts:8–18` chỉ gửi lựa chọn nháp. `main/ipc/eqa-handlers.ts:112–120,140–145,236–252,271–273` đọc lại bảng ánh xạ chung của chương trình nhưng chỉ kiểm tra phiên bản đợt.

**Đề xuất.** Gửi kèm mã kiểm tra của toàn bộ ánh xạ đã hiển thị. Khi ghi phải đối chiếu lại từng cặp mã và máy. Yêu cầu xem trước lại nếu ánh xạ thay đổi. Áp dụng cả nhập hàng loạt.

### E03 · Phiếu hiện tại ghép kết luận sơ khởi mới với phân tích đã ký trước đó

**Ca 47.** Ký sơ khởi A rồi ký phân tích A với mã CAR `NCE-001`. Dùng bản nháp sơ khởi cũ, thay nhận định thành B và để CAR ở trạng thái chờ. Phần mềm nhận chữ ký, phiếu hiện tại hiển thị sơ khởi B cùng phân tích A đều đã ký, mã CAR thành dấu gạch ngang. Hàng chờ vẫn ghi `analysis`. Lần ký cũ còn nguyên trong lịch sử nhưng người đọc phiếu hiện tại dễ hiểu nhầm người phân tích đã xem B.

**Vị trí.** `main/ipc/eqa-report-handlers.ts:47–80,185–221` nhận diện chữ ký qua dữ liệu kết quả và cho phép dùng bất kỳ sơ khởi nào còn khớp. `main/domain/eqa/report-form.ts:23–31,56–59` lấy từng bước độc lập và thông tin chung từ lần ký mới nhất.

**Đề xuất.** Gắn quyết định phân tích vào đúng mã lần ký sơ khởi. Kiểm tra phiên bản lần ký gần nhất khi lưu. Khi sơ khởi đổi nội dung, yêu cầu phân tích lại hoặc thể hiện rõ phân tích trước đang thuộc sơ khởi cũ. Giữ nguyên mọi bản chụp đã ký.

### E04 · VEQAS bỏ qua z còn đọc được ở bảng tổng hợp

**Ca 86 và 154.** Xóa riêng chữ số z trên trang chi tiết ALT ở bản sao dữ liệu mẫu. Bảng tổng hợp còn −0,01 nhưng bộ đọc trả `zProvider=null`, không báo thiếu z. Trong biến thể sát ngưỡng, bảng tổng hợp ghi 3,00, kết quả 169,236, giá trị ấn định 141,069 và σp 9,405. Ứng dụng tự tính 2,994896 rồi xếp cảnh báo. Theo N-04, z chính thức 3,00 thuộc nhóm không chấp nhận. Có nguy cơ bỏ sót yêu cầu điều tra của một kết quả đơn lẻ.

**Vị trí.** `main/domain/eqa/pdf-report.ts:155–156,226–254` chỉ so khi trang chi tiết có z. `main/domain/eqa/import.ts:273–275` dùng z tự tính khi thiếu điểm nhà cung cấp.

**Đề xuất.** Khi thông số, đơn vị và ba giá trị còn lại khớp duy nhất, lấy z của bảng tổng hợp kèm dấu vết nguồn. Nếu không đủ căn cứ, chặn để kiểm tra trước khi ghi. Giữ kiểm tra chênh lệch và ngược dấu.

## P2 · Cần sửa

### E05 · Đơn vị trong PDF và danh mục có thể bị trộn khi tính TEa và hiện biểu đồ

**Ca 65.** Danh mục Na dùng mmol/L, giới hạn tuyệt đối ±4 mmol/L. Nạp cặp 142000 và 140000 µmol/L, tương ứng 142 và 140 mmol/L. Phần mềm không cảnh báo, tính TEa 0,002857% và đánh giá vượt. Quy đổi đúng cho TEa 2,857% và độ lệch 1,429% nằm trong giới hạn. Chuỗi còn gắn nhãn mmol/L cho số liệu gốc µmol/L. Xếp loại z chính thức của ca này vẫn đúng.

**Vị trí.** `main/ipc/eqa-handlers.ts:61–68,382–399,425–451`, `renderer/pages/eqa/EqaTestDetail.tsx:182` và `EqaSeriesChart.tsx:57–58`.

**Đề xuất.** Giữ đơn vị từng kết quả trên chuỗi, so với đơn vị giới hạn khi giải TEa. Chỉ tự quy đổi nếu đã định nghĩa được phép đổi cho xét nghiệm đó. Nếu chưa quy đổi được thì ghi rõ không đánh giá được TEa tuyệt đối.

### E06 · RIQAS chọn nhầm SDPA khi giá trị so sánh thuộc nhóm phương pháp

**Ca 92.** Ở bản sao lớp chữ RIQAS, đổi đồng nhất chi tiết và tổng hợp để Mean for Comparison là 110,125, SDI là 0,37. Tên nhóm phương pháp có trung bình 110,125 và SDPA 2,88. Bộ đọc trả SDPA 2,94 của nhóm thiết bị có trung bình 112,325, không báo lỗi. z tự đối chiếu và đánh giá độ chắc chắn có thể sai, dù điểm SDI nhà cung cấp còn nguyên.

**Vị trí.** `main/domain/eqa/pdf-report.ts:310–323,409–411` luôn lấy hàng thiết bị hoặc hàng thiết bị cuối và ghi cấp nhóm thiết bị.

**Đề xuất.** Chọn đúng nhóm theo giá trị ấn định, xét cả nhóm phương pháp và tất cả phương pháp. Nếu không nhận diện được nhóm thì yêu cầu kiểm tra. Đây là ca giả lập biến thể bố cục, chưa kết luận tần suất xảy ra trên báo cáo thật.

### E07 · RIQAS đếm một đợt hai lần khi số mẫu có thêm số 0 đầu

**Ca 115.** Dùng hai cách viết `CYCLE 23 SAMPLE 7` và `CYCLE 23 SAMPLE 07` qua bộ đọc, rồi nạp cùng một kết quả z = 2,4 cho các tên đợt đó. Có hai bản ghi cùng số 2307, J tăng từ 4 lên 8, phát sinh cả tín hiệu 2/3 và J. Điều này có thể tạo yêu cầu điều tra giả theo N-07 và N-16.

**Vị trí.** `main/domain/eqa/pdf-report.ts:353–355,409–411`, `main/domain/eqa/import.ts:58–61`, `main/ipc/eqa-handlers.ts:105–108`, `main/domain/eqa/evaluation.ts:157–161`.

**Đề xuất.** Với định dạng RIQAS có số chu kỳ và số mẫu rõ ràng, chuẩn hóa từng số trước khi nhóm tệp và tìm đợt. Giữ nguyên nhãn gốc để truy xuất. Đánh dấu các cặp trùng để kiểm tra thủ công trước khi hợp nhất.

### E08 · Sai số tính z tại ranh giới có thể làm mất yêu cầu điều tra

**Ca 60.** Khi không có z nhà cung cấp, (140,599 − 140) / 0,2 bằng 2,995. Hàm tính được 2,9949999999999477 rồi làm tròn thành 2,99. Kết quả `warn` với `required=false` trong khi quy tắc làm tròn hai chữ số của ứng dụng cho 3,00 và `rej`. Lỗi này độc lập với việc mất z trong E04.

**Vị trí.** `main/domain/eqa/evaluation.ts:33–36,46–52,66–74`, `main/domain/eqa/import.ts:273–275`.

**Đề xuất.** Dùng phép tính thập phân từ các toán hạng gốc cho bước làm tròn z suy ra. Kiểm tra hai phía của ±2,005 và ±2,995, cả khi có và không có điểm nhà cung cấp.

### E09 · Lập NCE từ căn cứ đã đổi sau khi nhập bổ sung đợt trước

**Ca 102.** Đợt 2 ban đầu chỉ có cảnh báo đơn lẻ z = 2,4. Mở lập hồ sơ rồi nhập bù đợt 1 cũng z = 2,4. Trạng thái đổi sang bắt buộc điều tra với tín hiệu 2/3 và J, nhưng dấu kiểm tra của màn hình cũ vẫn hợp lệ. Hồ sơ lưu mô tả “Cảnh báo đơn lẻ” cùng bản chụp ghi hai tín hiệu bắt buộc.

**Vị trí.** `main/ipc/eqa-corrective-reader.ts:26–28,85–92`, `main/ipc/nce-handlers.ts:325–335`, `renderer/pages/actions/CreateNceModal.tsx:68–69,108–112`.

**Đề xuất.** Giữ khóa chống lập trùng theo nội dung kết quả. Dùng dấu kiểm tra riêng cho căn cứ mà người lập đã xem, có mức bắt buộc và lý do hiện tại. Nếu thay đổi, giữ bản nháp và yêu cầu xác nhận lại căn cứ.

### E10 · Đổi máy của xét nghiệm qua IPC chuyển cả lịch sử ngoại kiểm

**Ca 33.** Sau khi có báo cáo máy A, gọi `saveTest` giữ mã xét nghiệm, đổi sang máy B. Kết quả cũ được trả về dưới tên máy B, lịch máy A đổi từ đã báo cáo thành quá hạn. Chỉ tái hiện qua handler. Biểu mẫu sửa đơn lẻ hiện giữ nguyên mã máy tại `renderer/pages/manage/TestsTab.tsx:235–245`.

**Vị trí.** `main/ipc/config-catalog-handlers.ts:246–258`, `main/ipc/eqa-handlers.ts:92–102,382–386,635`.

**Đề xuất.** Chặn đổi máy trên cùng mã xét nghiệm đã có lịch sử hoặc tạo liên kết mới cho máy mới. Nếu cho phép di chuyển, cần lưu cố định máy gốc của từng kết quả.

### E11 · Lịch chung có báo cáo vẫn chuyển sang đợt khác rồi bị xóa

**Ca 38.** Tạo lịch đợt 1 chưa chỉ định máy, không đánh dấu nộp, nhập báo cáo. Xóa trực tiếp bị từ chối với `locked`. Sửa lịch sang đợt 2 lại thành công, sau đó xóa được. Báo cáo EQA vẫn còn nhưng đợt 1 mất liên kết ngày chạy dùng để tra nội kiểm.

**Vị trí.** `main/ipc/eqa-handlers.ts:777–785,866–871`, `main/ipc/eqa-corrective-reader.ts:31–37`, `renderer/pages/eqa/EqaScheduleModal.tsx:139`.

**Đề xuất.** Dùng chung một điều kiện khóa khi xóa hoặc đổi chương trình, năm, đợt. Kiểm tra cả trạng thái đã báo cáo ở cấp lịch khi chưa khai máy.

### E12 · Hai người đánh dấu hai máy có thể xóa trạng thái nộp của nhau

**Ca 43.** Cả hai người cùng mở lịch A và B chưa nộp. Người đầu đánh dấu A. Người thứ hai đánh dấu B trên biểu mẫu đã mở. Máy A trở lại chưa nộp vì lần lưu sau gửi toàn bộ danh sách. Nhật ký còn có thể ghi thao tác bỏ dấu mà người thứ hai không chủ ý thực hiện.

**Vị trí.** `renderer/pages/eqa/EqaSubmitModal.tsx:14–18`, `main/ipc/eqa-handlers.ts:826–859`.

**Đề xuất.** Gửi thay đổi theo từng máy và phiên bản lúc mở biểu mẫu. Khi có xung đột trên cùng máy, tải lại trước khi ghi. Kiểm thử hai phiên nộp độc lập và một phiên bỏ dấu có chủ ý.

### E13 · Một dấu nộp đã bỏ có thể tự xuất hiện lại

**Ca 126.** Đánh dấu nộp lịch chung, thêm máy A, bỏ dấu nộp của A, sau đó gỡ A khỏi lịch. Trạng thái lần lượt là đã nộp, đã nộp, quá hạn, đã nộp. Lịch có thể ngừng nhắc hạn dù người dùng đã bỏ dấu.

**Vị trí.** `main/ipc/eqa-handlers.ts:807–814,834–856` sao chép dấu chung xuống máy nhưng thao tác bỏ dấu theo máy không xử lý dấu chung ban đầu.

**Đề xuất.** Khi chuyển từ quản lý chung sang quản lý từng máy, chuyển hẳn dấu nộp xuống các máy và xóa giá trị chung trong cùng giao dịch. Quy định rõ trạng thái sau khi gỡ máy cuối.

## P3 · Thông tin hiển thị

### E14 · Mã CAR đã ẩn vẫn lên phiếu

**Ca 132.** Nhập `NCE-001` ở lựa chọn đã ghi nhận hồ sơ, sau đó chuyển sang không đề xuất CAR. Ô mã biến mất nhưng giá trị trong bản nháp vẫn còn. Mô hình dùng cho bản xem trước, PDF và Word trả cả “Không đề xuất CAR” lẫn `NCE-001`.

**Vị trí.** `renderer/pages/eqa/EqaReviewEditor.tsx:57–58`, `main/ipc/eqa-report-handlers.ts:192–195,213–214`, `main/domain/eqa/report-form.ts:59`, `renderer/lib/eqa-report-document.ts:39,63`.

**Đề xuất.** Xóa mã khi đổi sang lựa chọn không dùng mã, chuẩn hóa lại tại main trước khi ký và chỉ hiện mã với lựa chọn tương ứng.

### E15 · Nộp đầu ngày có thể hiện ngày hôm trước

**Ca 141.** Thời điểm 01 giờ sáng ngày 24/12/2026 ở Việt Nam được lưu thành `2026-12-23T18:00:00.000Z`. Cắt 10 ký tự đầu trả ngày 23/12. Mã hiện tại dùng cách cắt này cho cả lịch chung và máy riêng. Đây là lỗi hiển thị, chưa có bằng chứng làm sai phép tính số ngày trễ.

**Vị trí.** `main/ipc/shared.ts:19`, `main/ipc/eqa-handlers.ts:838,852–854`, `renderer/pages/eqa/EqaSchedule.tsx:40` và `EqaSubmitModal.tsx:35`.

**Đề xuất.** Đổi thời điểm UTC sang ngày theo múi giờ nghiệp vụ trước khi hiện. Thêm kiểm thử ngay trước và sau nửa đêm.

## Các quy ước cần chốt riêng với phòng xét nghiệm

Các điểm sau không nằm trong 15 phát hiện trên.

- **Điều kiện ký phân tích.** Ca 47 còn cho thấy kết quả bắt buộc điều tra có thể ký phân tích khi CAR và đánh giá vẫn chờ. Hàng chờ khắc phục vẫn đếm riêng. `main/ipc/eqa-report-handlers.ts:191–200` chỉ chặn “Không đề xuất CAR” ở tình huống này. Cần xác định mốc bắt buộc có hồ sơ NCE, trường hợp chấp nhận CAR ngoài hệ thống và cách biểu thị trạng thái chưa kết thúc điều tra.
- **Điểm J khi hai mẫu trái dấu cùng mức điểm.** N-07 nêu mẫu lệch xa nhất. `main/domain/eqa/series.ts:78–83` và kiểm thử `tests/eqa-series.test.mjs:107` chủ động triệt tiêu hai điểm trái dấu cùng bậc, kể cả khi trị tuyệt đối z khác nhau. Nên chốt dùng độ lớn z hay bậc điểm khi chọn mẫu đại diện.
- **Đợt không có kết quả của một xét nghiệm.** `main/domain/eqa/series.ts:88–142` tính tín hiệu trên các đợt thực sự có kết quả của xét nghiệm. Cần thống nhất đợt trống có làm ngắt chuỗi hay không và phân biệt không đăng ký với thiếu báo cáo.
