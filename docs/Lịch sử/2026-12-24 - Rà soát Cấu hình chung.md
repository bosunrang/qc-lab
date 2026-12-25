# Rà soát Cấu hình chung ngày 24/12/2026

## Kết quả khắc phục

Đã sửa 13 lỗi trong mã nguồn và kiểm tra bằng dữ liệu thử. Chưa truy cập hoặc hiệu chỉnh hồ sơ thực tế. Quy tắc bổ sung về máy ngừng hoạt động đã được xác nhận và triển khai sau đợt sửa này.

| Mục | Hành vi sau sửa |
| --- | --- |
| 1–3 | Mỗi lô giữ số NSX dự phòng riêng. Khi duyệt chuyển tiếp, ứng dụng đối chiếu lại danh sách xét nghiệm và chặn nếu còn xét nghiệm ngoài phạm vi đang dùng lô cũ. |
| 4–6 | Gán thêm máy giữ nguyên cấu hình máy cũ. Đổi tên nhóm lưu trữ giữ nguyên thành viên đang chạy. Chặn xoá lô hoặc dùng lại cặp số lô và mức đã có điểm, kể cả điểm đã huỷ. |
| 7–8 | Chọn rõ lô khi có nhiều lô cùng mức. Lưu dự kiến giữ nguyên cấu hình hiện hành, kể cả với xét nghiệm chưa gán. Chỉ áp các bản đã chọn. |
| 9–11 | Kiểm tra phiên bản trước khi ghi, giữ nháp và báo số mới nếu có xung đột. Duyệt chuyển tiếp dọn đúng dự kiến đã áp. Chặn đổi mức khi còn liên kết. |
| 12–13 | Giữ đủ các mốc lịch sử và dùng ngày hiệu lực đã lưu. Chặn ngày không hợp lệ, hạn dùng trước ngày mở và danh sách nhóm có mã lô không tồn tại. |

Đã đạt 1.174/1.174 kiểm thử qua `npm test`, cùng các bước kiểm tra kiểu, lint và build. Qua các lượt chạy Electron, 28 ca khác nhau đã đạt. Cả 5 ca mới đều được chạy lại trên bản dựng cuối. Xem [kiểm thử nghiệp vụ](../../app/tests/config-integrity.test.mjs) và [kiểm thử Electron](../../app/e2e/config-review.e2e.mjs).

## Ghi nhận trước khi sửa

Các bước tái hiện, số dòng trong mã và đề xuất dưới đây mô tả thời điểm phát hiện lỗi.

Đối chiếu [kế hoạch ứng dụng](../APP-PLAN.md) với mã nguồn tại `249ba1a0` và các thay đổi đang có trong thư mục làm việc về định dạng Mean/SD và phím Enter. Dùng bản dựng Electron với thư mục dữ liệu tạm riêng và các cơ sở SQLite trong bộ nhớ. Mỗi tình huống dưới đây dùng dữ liệu thử độc lập. Chưa kiểm tra hồ sơ thực tế của phòng xét nghiệm. Đây là kết quả rà soát trước sửa.

## Các tình huống ưu tiên khi rà soát

### 1. Hoàn dải đưa số của lô cũ sang lô mới

**Thử qua các hàm nghiệp vụ với SQLite.** Gán lô A với Mean 10, SD 1. Nhập đủ 20 ngày QC và áp dải phòng xét nghiệm. Chuyển sang lô B với Mean 20, SD 2 từ bảng Mean/SD. Lô B vẫn mang nguồn PXN và cho phép hoàn dải ngay. Bấm hoàn dải trả về 10 và 1 trong khi mã lô vẫn là B.

Khi kích hoạt nhóm hoặc chấp nhận chuyển tiếp, nguồn đổi sang NSX nhưng hai trường dự phòng `mfg_mean`, `mfg_sd` vẫn giữ số của A. Trong lần thử kích hoạt, Mean hiện hành bằng 20 và Mean NSX dự phòng bằng 10.

**Cần kiểm tra sau sửa** — Cả ba đường chuyển lô phải thiết lập đúng nguồn và mốc dự phòng của lô đích. Áp dải PXN rồi hoàn dải ở B phải trở về số NSX của B. Lịch sử A vẫn giữ nguồn và số cũ.

Vị trí trong mã gồm [lưu mức](../../app/main/ipc/config-catalog-handlers.ts#L355), [kích hoạt](../../app/main/db/lot-activation.ts#L77), [chuyển tiếp](../../app/main/db/lot-transition.ts#L30) và [hoàn dải](../../app/main/ipc/entry-handlers.ts#L447).

### 2. Xét nghiệm đã rời Panel vẫn chuyển lô dù chưa chạy song song

**Thử với SQLite.** Lập hồ sơ cho hai xét nghiệm X, Y đang dùng A. Lưu số ứng viên cho cả hai, chỉ tạo đủ dữ liệu song song cho X. Chuyển Y ra khỏi Panel, giữ Y ở Panel khác. Duyệt hồ sơ cũ với danh sách ứng viên đã lưu. Cả X và Y đều chuyển sang B.

Khâu duyệt chỉ kiểm tra danh sách hiện tại của Panel. Khâu ghi lại duyệt toàn bộ danh sách ứng viên cũ. Giao diện giữ các dòng cũ khi sửa hồ sơ.

**Cần kiểm tra sau sửa** — Phát hiện thay đổi danh sách và yêu cầu đối chiếu trước khi duyệt. Chỉ áp đúng tập xét nghiệm đã qua kiểm tra và ghi đúng số lượng vào nhật ký.

Xem [danh sách ứng viên](../../app/renderer/pages/manage/TransitionsTab.tsx#L168), [điều kiện duyệt](../../app/main/ipc/config-lot-handlers.ts#L348) và [vòng lặp cập nhật](../../app/main/db/lot-transition.ts#L18).

### 3. Chuyển một Panel làm Panel khác mất quyền nhập QC

**Thử với SQLite.** Hai Panel có hai xét nghiệm riêng cùng dùng lô A. Chấp nhận A sang B chỉ cho Panel thứ nhất. Xét nghiệm ở Panel thứ hai vẫn trỏ đến A nhưng A đã bị đánh dấu hết dùng và đưa vào nhóm lưu trữ. Lần nhập tiếp theo bị từ chối với mã `level-not-operational`.

**Cần kiểm tra sau sửa** — Trước khi dừng lô cho toàn hệ thống, kiểm tra các xét nghiệm còn dùng lô đó. Nếu không hỗ trợ chuyển từng phần, chặn trước khi ghi và nêu rõ các xét nghiệm còn liên quan.

Xem [đánh dấu lô cũ](../../app/main/db/lot-transition.ts#L40) và [điều kiện vận hành](../../app/main/db/operational-levels.ts#L19).

### 4. Thêm xét nghiệm cho máy B ghi đè thông số máy A

**Thử trên Electron.** Máy A đã có Glucose E2E, đơn vị mmol/L, phương pháp M-A, hoá chất R-A và 3 chữ số thập phân. Vào **Thêm xét nghiệm**, nhập lại cùng tên và đơn vị, chỉ chọn máy B, nhập R-B và giữ mặc định 2 chữ số. Máy A mất phương pháp, đổi sang R-B và 2 chữ số. Quy trình **Gán thêm máy** có cơ chế giữ các máy cũ.

**Cần kiểm tra sau sửa** — Thêm xét nghiệm chỉ ghi máy được chọn. Nếu trùng trên máy đã có, yêu cầu sửa rõ ràng. Kiểm tra riêng phương pháp, hoá chất, độ chính xác, trạng thái và nguồn TEa từng máy.

Xem [dữ liệu biểu mẫu](../../app/renderer/pages/manage/TestsTab.tsx#L235) và [tự ghép danh mục](../../app/main/ipc/config-catalog-handlers.ts#L124).

### 5. Đổi tên nhóm lưu trữ có thể kéo lô đang chạy ra khỏi nhóm

**Thử với SQLite.** Nhóm A gồm M1 và M2. Chuyển tiếp riêng M1. Nhóm lưu trữ giữ ảnh chụp gồm cả M2, trong khi M2 vẫn vận hành và nhận điểm bình thường. Gửi lại các thành viên hiển thị khi chỉ sửa tên nhóm lưu trữ. M2 bị gán về nhóm lưu trữ và lần nhập sau trả `level-not-operational`.

**Cần kiểm tra sau sửa** — Giữ riêng danh sách chụp lịch sử và liên kết đang chạy. Sửa thông tin nhóm lưu trữ không được đổi thành viên đang vận hành.

Xem [đọc ảnh chụp](../../app/main/ipc/config-lot-handlers.ts#L222), [gán lại lô](../../app/main/ipc/config-lot-handlers.ts#L285) và [menu nhóm](../../app/renderer/pages/manage/LotsTab.tsx#L331).

### 6. Tái sử dụng số lô có thể làm đổi nhãn trên điểm QC cũ

**Thử với SQLite.** Ghi một điểm ở lô A, chuyển thủ công qua B rồi xoá A. Tạo một lô khác cùng số A, cùng mức và đổi tên thành C. Điểm gốc thuộc A cũng đổi thành C. Giá trị đo còn nguyên nhưng nhãn truy vết đã sai.

**Cần kiểm tra sau sửa** — Giữ định danh lô ổn định cho điểm lịch sử. Trước khi có định danh này, cần ngăn tình huống hai lô khác nhau dùng chung khoá số lô và mức trong lịch sử. Kiểm tra cả điểm đã huỷ và kỳ đã khoá.

Xem [xoá lô](../../app/main/ipc/config-lot-handlers.ts#L423), [đổi số lô](../../app/main/ipc/config-lot-handlers.ts#L195) và [bảng điểm QC](../../app/main/db/schema.ts#L265).

### 7. Kích hoạt nhóm ghi hai bộ Mean/SD vào cùng một mức

**Thử với SQLite.** Chuẩn bị hai lô B và C cùng mức 1 trong một nhóm. Lưu hai bộ dự kiến cho cùng xét nghiệm với Mean 20 và 50. Kích hoạt nhóm báo áp 2 mức, nhưng chỉ có một dòng mức 1. Mean cuối là 50 và cả hai mục dự kiến đã bị xoá.

**Cần kiểm tra sau sửa** — Nếu có nhiều đích cho một cặp xét nghiệm và mức, yêu cầu chọn lô trước khi ghi. Lần bị chặn phải giữ cả hai mục dự kiến.

Xem [tìm các mức ứng viên](../../app/main/db/lot-activation.ts#L20) và [áp nhóm](../../app/main/db/lot-activation.ts#L68).

### 8. Chọn Dự kiến nhưng một dòng đã được gán vào cấu hình hiện hành

**Thử trên Electron.** Trong một Panel, X đang dùng A và Y chưa có lô. Chọn nhóm mới, nhập số cho X và Y, chọn **Dự kiến** và xác thực. Hộp thoại báo lưu dự kiến một xét nghiệm. X vào bảng dự kiến, Y đã có lô mới trong `test_levels`. Việc gán vào bảng hiện hành chưa đồng nghĩa với việc nhóm đã được kích hoạt.

**Cần kiểm tra sau sửa** — Trước khi xác thực, nêu số dòng sẽ áp ngay, số dự kiến và số sẽ gỡ. Nếu lựa chọn Dự kiến áp dụng cho cả lần lưu thì không được thay đổi dòng hiện hành nào.

Xem [phân loại từng dòng](../../app/renderer/pages/manage/TargetsTab.tsx#L138) và [dữ liệu gửi đi](../../app/renderer/pages/manage/TargetsTab.tsx#L158).

## Các điểm còn lại

### 9. Hai lần lưu cùng lô có thể ghi đè thay đổi của nhau

**Thử với SQLite.** Chuẩn bị hai bản nháp từ cùng một mức và một lô, Mean ban đầu 10. Lưu bản thứ nhất thành 14 rồi gửi bản cũ với Mean 12. Lần ghi thứ hai vẫn thành công. [Kiểm tra trước lưu](../../app/main/ipc/config-catalog-handlers.ts#L407) chỉ so mã lô. Đây là mô phỏng hai bản nháp ở tầng xử lý, chưa thử trên hai máy LAN thật.

Đề xuất kiểm tra phiên bản của từng dòng trong giao dịch lưu. Khi có xung đột, giữ nháp và hiển thị cả giá trị mới để đối chiếu.

### 10. Số dự kiến cũ còn tồn tại sau khi duyệt chuyển tiếp

**Thử với SQLite.** Lưu dự kiến cho B với Mean 20, sau đó chấp nhận hồ sơ chạy song song sang B với Mean 21. Mức hiện hành nhận 21 nhưng dự kiến cho cùng xét nghiệm, mức và lô vẫn còn 20. [Bảng Mean/SD](../../app/renderer/pages/manage/TargetsTab.tsx#L243) ưu tiên số dự kiến, nên có thể hiển thị số khác với số đang áp dụng.

Đề xuất xử lý mục dự kiến đúng cặp trong [giao dịch chuyển tiếp](../../app/main/db/lot-transition.ts#L30), tương tự khi gán trực tiếp. Khi đọc, ưu tiên số đã duyệt của lô đang chạy và cảnh báo nếu phát hiện hai bản khác nhau.

### 11. Đổi mức làm mất liên kết với bản dự kiến

**Thử với SQLite.** Lưu dự kiến cho B ở mức 1 rồi sửa B thành mức 3. Bản dự kiến vẫn gắn mức 1. Kích hoạt nhóm trả `unready`. [Kiểm tra đổi mức](../../app/main/ipc/config-lot-handlers.ts#L166) chỉ nhìn vào cấu hình hiện hành.

Đề xuất kiểm tra cả dự kiến, hồ sơ chuyển tiếp và điểm lịch sử trước khi đổi mức. Báo rõ liên kết cần xử lý, tránh tự chuyển số giữa các mức.

### 12. Lịch sử ẩn mốc cũ và hiển thị sai ngày bắt đầu

**Thử trên Electron.** Đổi Mean trong cùng lô theo thứ tự 5 → 6 → 5, giữ SD và giới hạn. SQLite giữ hai mốc cũ và một mốc hiện hành. Bảng chỉ hiện 5 và 6. Sau khi khai ngày mở lô 01/01/2026, bảng dùng ngày đó cho mốc hiện hành dù ngày hiệu lực lưu là 24/12/2026.

Đề xuất giữ các mốc riêng theo phiên bản hoặc thời điểm. Đối chiếu ngày hiệu lực đã chốt khi đổi dải trong cùng lô. Xem [lọc trùng](../../app/renderer/pages/manage/HistoryTab.tsx#L81) và [xác định khoảng hiệu lực](../../app/renderer/pages/manage/HistoryTab.tsx#L179).

### 13. Ngày lô và danh sách thành viên thiếu kiểm tra

**Thử với SQLite.** Hàm lưu chấp nhận ngày mở 09/09/2026 sau hạn 01/01/2026. Khi gọi trực tiếp, ngày 31/02/2026 cũng được lưu. Yêu cầu tạo nhóm gồm hai mã lô hợp lệ và một mã không tồn tại thành công với hai lô, dù danh sách đã thay đổi.

Đề xuất kiểm tra ngày thực theo lịch và thứ tự hai ngày khi có đủ dữ liệu. Từ chối toàn bộ lần lưu nhóm nếu một lô đã mất. Xem [kiểm tra ngày](../../app/main/domain/manage-validation.ts#L273) và [lọc thành viên](../../app/main/ipc/config-lot-handlers.ts#L257).

## Quy tắc bổ sung đã xác nhận về máy ngừng hoạt động

Trước khi sửa, máy **Ngừng hoạt động** vẫn nhận điểm nếu xét nghiệm, Panel và nhóm lô còn vận hành. Theo quy tắc đã xác nhận, [hàm nhập điểm](../../app/main/ipc/entry-handlers.ts) kiểm tra máy tại thời điểm ghi và chặn mọi kết quả mới, kể cả nhập lùi ngày, chạy song song và nhận từ LIS. Bản tin LIS chưa nhận vẫn nằm trong hàng chờ. Bảng nhập giữ lịch sử và biểu đồ, ẩn các ô nhập và nút thêm lần chạy cho đến khi máy hoạt động trở lại. Quy tắc này được bổ sung riêng sau 13 phát hiện trên.

## Phạm vi kiểm tra trước khi sửa

| Thẻ | Nội dung đã đối chiếu |
| --- | --- |
| Máy xét nghiệm | Trùng tên, phiên bản sửa, chặn xoá khi còn liên kết, ngừng hoạt động |
| Danh mục xét nghiệm | Thêm, gán nhiều máy, giữ cấu hình từng máy, nguồn TEa |
| Panel QC | Máy sở hữu, thứ tự xét nghiệm, thay đổi thành viên trong khi chạy song song |
| Lô & Nhóm QC | Đổi số, đổi mức, hạn dùng, chuyển nhóm, lưu trữ và kích hoạt |
| Mean/SD | Định dạng, số nhỏ, giới hạn, xác thực bằng Enter, lưu nhiều dòng, xử lý hai bản nháp |
| Chuyển tiếp lô | Dữ liệu chạy song song, phạm vi duyệt, lô dùng chung, quan hệ với dự kiến |
| Lịch sử dữ liệu | Mốc hiệu lực, lọc và phân trang, kết luận QC theo lần chạy |
| Bảng TEa tham chiếu | Giá trị mặc định, ghi đè và khôi phục, hồ sơ theo mức, đồng bộ nguồn |

**Kết quả kiểm thử sẵn có** — 64/64 ca trong 24 tệp kiểm thử nghiệp vụ liên quan đã đạt. Lần chạy Electron đầu đạt 22/23 ca, một ca bố cục tám thẻ hết thời gian sau 120 giây. Chạy riêng ca này đạt cả khi tăng thời gian chờ và khi chạy lại tệp gốc với giới hạn 120 giây (9,75 giây). Các tình huống thử thêm trong báo cáo không nằm trong số ca đạt này. Chưa thẩm định độc lập các công thức Westgard hay Six Sigma.

**Thứ tự đề xuất** — Ưu tiên các mục 1–8 vì có thể đổi cấu hình đang chạy, ảnh hưởng nhập điểm hoặc làm sai nhãn truy vết. Tiếp theo xử lý xung đột khi lưu, bản dự kiến và lịch sử. Kiểm tra dữ liệu cũ bằng báo cáo chỉ đọc trước khi cân nhắc hiệu chỉnh bất kỳ hồ sơ nào.
