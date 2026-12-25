# Khắc phục sự cố NCE và CAPA

Ngày 24/12/2026 · Rà soát mã nguồn và thử tình huống với SQLite trong bộ nhớ

**16 phát hiện tái hiện được, gồm 11 P1, 4 P2 và 1 P3.** Ba việc cần ưu tiên là giữ mọi lần QC bị loại trong quy trình xử lý, tính đủ khoảng cần rà soát và kiểm lại điều kiện trước khi đóng hồ sơ. Dữ liệu bên dưới đều là dữ liệu thử. Chưa có căn cứ kết luận điểm QC hay kết quả bệnh nhân thật đã bị ảnh hưởng.

| Mức | Mã | Tiêu chí ưu tiên |
|---|---|---|
| P1 | N01, N02, N03, N04, N05, N07, N09, N10, N11, N13, N15 | Có thể bỏ sót việc, chấp nhận hồ sơ thiếu căn cứ, thay đổi kết luận kỳ đã khoá hoặc chặn việc xác minh đúng |
| P2 | N06, N08, N12, N14 | Sai tín hiệu, mốc thời gian, số liệu trong hồ sơ hoặc việc quá hạn |
| P3 | N16 | Thứ tự hiển thị gây khó tìm lần chạy mới nhất |

## Phạm vi và cách kiểm

Đã đọc luồng từ `app/renderer/pages/ActionsPage.tsx`, các biểu mẫu, hàng chờ, các bước xử lý và phiên sửa trong `app/renderer/pages/actions/`, qua `app/renderer/store/nce-store.ts` đến `app/main/ipc/nce-handlers.ts`, `app/main/domain/nce/` và các tệp `app/main/db/nce-*.ts`. Kiểm tra các đoạn liên quan đến Westgard, lô song song, nguồn EQA, khoá kỳ và dữ liệu đã xử lý cho Sigma. Ở phần xuất báo cáo chỉ đối chiếu dữ liệu liên quan đến NCE và mã dựng phụ lục IQC, chưa kiểm bản in thực tế.

Đối chiếu với [kế hoạch ứng dụng](../../APP-PLAN.md), [thiết kế NCE](<../../Nghiệp vụ/NCE-REDESIGN-2026-10-12.md>), [căn cứ NCE/CAPA](<../../Nghiệp vụ/NCE-PLAN-2026-09-27.md>) và [thiết kế ngoại kiểm](<../../Nghiệp vụ/EQA-REVIEW-2026-10-28.md>). Các mức ưu tiên là đánh giá kỹ thuật phục vụ sửa lỗi. Việc duyệt quy trình chuyên môn thuộc phòng xét nghiệm.

Chạy [16 tình huống chẩn đoán](./khac-phuc.mjs) từ thư mục gốc sau khi đã biên dịch phần main. Đã chạy bằng Node.js 26.5.0. Mỗi ca mở một cơ sở dữ liệu `:memory:` riêng, dựng hai tài khoản, dùng máy và Glucose giả lập với hai mức QC có Mean 100 và SD 2. Người duyệt đóng khác người lập. N16 gọi thêm hàm chia trang của giao diện. Node có thể cảnh báo về kiểu module khi đọc tệp TypeScript này. Mỗi dòng đầu ra ghi mã tình huống và dữ liệu quan sát được. Mã thoát 0 cho biết chương trình chẩn đoán chạy xong, không xác nhận ứng dụng hết lỗi.

```powershell
node "docs/Lịch sử/2026-12-24-kiem-tra/khac-phuc.mjs"
```

Các đường dẫn mã bên dưới tính từ gốc dự án. Các ngày trong ví dụ thuộc năm 2026.

## P1 · Phạm vi rà soát và lần chạy xác minh

### N01 · Luật 2 trong 3 bỏ sót lần đầu vượt ngưỡng khi có điểm đạt xen giữa

**Vị trí** — `app/main/domain/westgard-engine.ts:116–139`, `app/main/domain/nce/patient-impact.ts:44–67`, `app/main/ipc/nce-handlers.ts:71–74`.

**Tái hiện** — Bật `2of3-2s` trong mức. Từ 01 đến 04/09, M1 lần lượt là 100, 105, 100, 105. M2 đều là 100. Lần cuối bị loại bởi hai lần vượt cùng phía ngày 02 và 04. Hồ sơ trả `last_accepted=03/09`, `onset=04/09` và danh sách chỉ có ngày 04.

**Tác động và sửa** — Ngày 03 bình thường khiến hàm lần ngược dừng trước khi gặp bằng chứng ngày 02. Theo D-22, mốc đạt cuối phải là 01/09. Cần lấy trực tiếp tập điểm góp phần vào lần vi phạm, kể cả các điểm cách nhau, rồi dùng cùng tập đó khi tính khoảng và gợi ý số liệu kỹ thuật.

### N10 · Lần chạy thiếu mức được dùng làm mốc đạt cuối

**Vị trí** — `app/main/db/nce-evaluation.ts:43–54,130–148,234–250`, `app/main/ipc/nce-handlers.ts:71–74`. Đối chiếu thiết kế NCE dòng 662–665 và `app/tests/nce-hardening.test.mjs:174–180`.

**Tái hiện** — Ngày 01/09 cả M1 và M2 đạt. Ngày 02 chỉ M1 có kết quả 100. Ngày 03 chỉ M1 có kết quả 107 và bị loại. Kết quả chung của ngày 02 là `complete=false`, hồ sơ lại ghi ngày 02 là mốc đạt cuối. Số điểm nền gợi ý là 2.

**Tác động và sửa** — Hàm tính lại dựng danh sách mức từ chính lần gây sự cố vốn thiếu M2. Mốc bị thu hẹp từ sau ngày 01 thành sau ngày 02. Lưu hoặc khôi phục đủ các mức cần đánh giá theo cấu hình tại thời điểm chạy. Thử cả đường đọc hồ sơ thật có truyền ảnh chụp. Tách điều kiện này khỏi quy định số mức bắt buộc chạy lại theo D-04.

### N07 · Điểm lô song song chặn lần xác minh của lô chính

**Vị trí** — `app/main/db/nce-evaluation.ts:64–90`, `app/main/domain/nce/rerun.ts:69–88`, `app/main/domain/nce/presentation.ts:62–85`.

**Tái hiện** — Lập chuyển lô A1 sang B1. Cùng ngày và mã chạy, ngày 02/09 A1 là 107 và B1 là 100, ngày 03 cả hai là 100. Xem trước lần 03 để xác minh A1. A1 có kết luận `ok`. B1 không thuộc luồng đang đánh giá, mang `none`. Hệ thống trả cả `rerun-unassessed` và `rerun-lot-change`.

**Tác động và sửa** — Nhân viên bị chặn và bị yêu cầu giải thích đổi lô dù A1 không đổi. Chọn riêng ngữ cảnh chạy và lô khi dựng ứng viên, giữ các điểm của luồng khác để tra cứu. Khớp lô và mức theo đúng luồng đã chọn ở cả bước xem trước và kiểm lại.

### N05 · Mốc khôi phục tháng sau đổi kết luận trong kỳ đã khoá

**Vị trí** — `app/main/ipc/nce-handlers.ts:556–574`, `app/main/domain/westgard-engine.ts:116–139`, `app/main/db/nce-evaluation.ts:105–120`.

**Tái hiện** — Bật `2of3-2s` trong mức, tắt `2-2s`. Ngày 29 và 30/09 đều nhập 105, ngày 01/10 nhập 100. Ngày 30 bị loại. Lập NCE, xác nhận khoá tháng 9, sau đó cho hoạt động trở lại bằng lần 01/10. Đọc lại bằng `queryPoints`, ngày 30 chuyển từ `rej` thành `warn`. Hàng chờ vẫn giữ luật loại từ ảnh chụp.

**Tác động và sửa** — Giá trị QC gốc không thay đổi, nhưng kết luận tính lại của tháng đã khoá khác bằng chứng trong hồ sơ. Luật có thể gắn cờ vào một điểm trước điểm kết thúc cửa sổ. So sánh kết luận trước và sau khi giả lập mốc cắt, kể cả các điểm phía trước thuộc kỳ khoá. Chặn giao dịch khi mốc dự kiến làm thay đổi kết luận đã khoá.

## P1 · Thất lạc lần QC bị loại

### N11 · Huỷ hồ sơ sau khi tắt Panel khiến lần bị loại biến mất

**Vị trí** — `app/main/ipc/nce-handlers.ts:628–638`, `app/main/db/nce-evaluation.ts:94–122,198–219`.

**Tái hiện** — Nhập 107 ở M1 và 100 ở M2. Tắt Panel bị chặn với `pending-rejected-runs`. Lập NCE, tắt Panel, rồi huỷ hồ sơ vì lập nhầm. Hàng chờ từ 1 về 0, biên bản tháng có `pending_runs=[]` và `open_items` rỗng. Điểm 107 vẫn có `voided=0`.

**Tác động và sửa** — Việc chưa xử lý không còn trong danh sách theo dõi vì Panel đã dừng và hồ sơ đã huỷ cũng không còn được dùng để khôi phục việc. Khi huỷ phải bảo đảm lần QC còn hiệu lực quay lại hàng chờ theo dữ liệu lịch sử, hoặc chuyển sang hồ sơ thay thế trong cùng giao dịch.

### N13 · Hai mã chạy khác nhau có thể bị coi là cùng một hồ sơ

**Vị trí** — `app/main/domain/sort-order.ts:13–31`, `app/main/domain/nce/queue.ts:35–41`, `app/main/ipc/nce-handlers.ts:256–263`, `app/main/db/nce-repository.ts:211–215`.

**Tái hiện** — Cùng ngày 02/09, nhập 107 với mã `1` và 108 với mã `01`. SQLite giữ hai mã riêng. Lập hồ sơ cho `1`. Hàng chờ gắn cả hai vào cùng hồ sơ, trong khi `recordOfRun` tìm mã `01` không thấy hồ sơ. Xác minh ngày 03 và đóng hồ sơ cho `1` khiến hàng chờ rỗng.

**Tác động và sửa** — Mã `01` bị bỏ qua do phép so thứ tự tự nhiên trả về bằng nhau. So khớp định danh theo ngày và mã gốc chính xác như SQL. Khi sắp thứ tự, dùng mã gốc để phân định nếu bộ so số trả về bằng nhau. Kiểm thử cả trường hợp mã do LIS cấp.

### N15 · Điểm nhập bổ sung vào lần chạy đã đóng không lập được hồ sơ

**Vị trí** — `app/main/domain/nce/queue.ts:35–41`, `app/main/db/nce-repository.ts:211–239`, `app/main/ipc/nce-handlers.ts:343–349`.

**Tái hiện** — Ngày 02/09 M1 là 107. Xác minh ngày 03 rồi duyệt đóng. Sau đó bổ sung M2 bằng 108 vào đúng ngày và mã ngày 02. M2 bị loại, không nằm trong danh sách điểm đã xử lý của `nceResolvedPointIds`. Hàng chờ vẫn trống và lập NCE cho điểm bổ sung bị chặn bởi `run-has-record`.

**Tác động và sửa** — Hồ sơ cũ không chứa bằng chứng M2, nhưng ngăn mọi xử lý mới cùng mã. Kiểm tra độ bao phủ theo định danh từng điểm đã được đánh giá trong ảnh chụp. Cho phép lập hồ sơ bổ sung có liên kết và giữ nguyên lịch sử hồ sơ đã ký.

## P1 · Điều kiện nộp, duyệt và đóng

### N02 · Có thể xoá căn cứ dừng và giữ kết quả sau khi cho hoạt động trở lại

**Vị trí** — `app/main/domain/nce/gates.ts:89–95,113–123,133–148`, `app/main/domain/nce/update.ts:39–41`, `app/main/domain/nce/state.ts:29–30`, `app/renderer/pages/actions/DossierContent.tsx:100–115,125–140,164–186`.

**Tái hiện** — Cho hoạt động trở lại trên hồ sơ IQC đủ điều kiện. Quay về bước ghi nhận, chọn chưa dừng, xoá ghi chú phạm vi và dùng nút Lưu. Nộp và duyệt bằng người khác. Kết quả là `closed`, `hold_results=0`, `containment_note=""`.

**Tác động và sửa** — Hồ sơ cuối thiếu hai căn cứ vốn là điều kiện cho phép hoạt động trở lại. Nút Lưu đi qua nhánh lưu nháp. Cần kiểm lại `iqcContainmentMissing` khi nộp và duyệt, đồng thời yêu cầu xác nhận lại nếu sửa căn cứ của quyết định đã ghi.

### N03 · Bổ sung lần hỏng trước ngày xác minh vẫn đóng được hồ sơ xử lý nhanh

**Vị trí** — `app/main/ipc/nce-handlers.ts:249–271,584–595,607`, `app/main/domain/nce/state.ts:33`.

**Tái hiện** — Ngày 02/09 có 107, ngày 04 đạt 100 và được dùng để cho chạy lại. Sau đó bổ sung 107 ngày 03. Hồ sơ ngày 02 vẫn đóng ở tầng `low`. Hàng chờ còn lần 03 chưa có hồ sơ.

**Tác động và sửa** — Khi kiểm lại, cờ `alreadyCut` bỏ toàn bộ bước tìm lần hỏng xen giữa. Hồ sơ đã qua bước cho chạy lại cũng không cho gắn thêm. Kiểm lại các lần hỏng trong khoảng từ lần khởi đầu đến trước lần xác minh lúc nộp và lúc duyệt. Có quy trình bổ sung bằng chứng và đánh giá lại. Giữ các sự kiện xảy ra sau mốc khôi phục ở luồng riêng.

### N04 · Đánh giá nhập sau nhưng đề ngày cũ hơn vẫn thay thế kết luận không hiệu quả

**Vị trí** — `app/main/domain/nce/actions.ts:72–99`, `app/main/db/nce-repository.ts:74`, `app/main/domain/nce/gates.ts:161–167`, `app/renderer/pages/actions/DossierDecisions.tsx:642–656`.

**Tái hiện** — Hoàn thành hành động ngày 05/09. Đánh giá không hiệu quả ngày 09/09. Ghi thêm đánh giá hiệu quả đề ngày 07/09, vẫn chỉ có một hành động. Hồ sơ đóng thành công ở tầng CAPA.

**Tác động và sửa** — Hệ thống sắp theo thời điểm nhập rồi dùng bản cuối, chỉ kiểm ngày đánh giá với ngày xong hành động. Cần bảo đảm thứ tự ngày đánh giá có ý nghĩa nghiệp vụ. Sau kết luận không hiệu quả phải có hành động bổ sung và đánh giá mới theo D-08. Tách việc đính chính có lý do khỏi việc đánh giá mới.

### N09 · Hạ tầng xử lý làm mất điều kiện đánh giá lại CAPA

**Vị trí** — `app/main/domain/nce/tier.ts:18–35`, `app/main/domain/nce/gates.ts:154–170`, `app/renderer/pages/actions/DossierContent.tsx:211–235`.

**Tái hiện** — Cũng có một hành động đã hoàn thành và kết luận không hiệu quả ngày 09/09. Lần này không nhập đánh giá thứ hai. Đổi từ CAPA sang xử lý nhanh, ghi lý do và nguy cơ thấp. Hồ sơ được duyệt với `closed`, `low`, lịch sử hiệu lực chỉ có `ineffective`.

**Tác động và sửa** — Kiểm tra ngày của N04 chưa đủ để xử lý tình huống này. Cổng hiệu lực chỉ chạy khi tầng hiện tại là CAPA. Đưa kết luận không hiệu quả chưa khắc phục vào điều kiện bắt buộc tiếp tục CAPA, kiểm tra cả khi thay tầng và duyệt.

## P2 · Sai tín hiệu, dữ liệu và cảnh báo

### N06 · Làm tròn trước khi phân loại tín hiệu kỹ thuật

**Vị trí** — `app/main/domain/nce/technical-assessment.ts:81–85`, `app/renderer/pages/actions/DossierDecisions.tsx:188–196`.

**Tái hiện** — TEa 10%, Bias nền 0%, Bias sự cố 6,69998%, SD 2%, độ phân tán 1%. SEobs bằng 3,34999, dưới ngưỡng 3,35. REobs bằng 0,5 cũng dưới ngưỡng. Hai giá trị SE được làm tròn thành 3,35 và máy trả `exceeds_threshold`.

**Tác động và sửa** — Sai nhãn tín hiệu ở biên. Tín hiệu này không tự đưa ra quyết định lâm sàng. So sánh giá trị chưa làm tròn và chỉ làm tròn khi trình bày. Thêm thử nghiệm ngay dưới, bằng và trên ngưỡng.

### N08 · Có thể đính chính ngày phát hiện EQA về trước ngày chạy mẫu

**Vị trí** — `app/main/ipc/nce-handlers.ts:326–333,391–402`, `app/main/domain/nce/update.ts:92–103`, `app/renderer/pages/actions/DetectedAtCorrection.tsx:19–33`.

**Tái hiện** — Mẫu ngoại kiểm chạy ngày 03/09. Tạo hồ sơ phát hiện ngày 02 bị chặn bởi `eqa-run-date`. Tạo ngày 04, sau đó đính chính về ngày 02 với lý do hợp lệ thì thành công.

**Tác động và sửa** — Hồ sơ có trình tự ngày mâu thuẫn, ảnh hưởng cả mốc chọn lần xác minh. Dùng chung quy tắc kiểm ngày tạo và ngày đính chính, lấy ngày chạy mẫu từ ảnh chụp EQA đã lưu.

### N12 · Chấp nhận đã trả kết quả, đã rà soát nhưng số kết quả bằng 0

**Vị trí** — `app/main/domain/nce/patient-impact.ts:107–133`, `app/renderer/pages/actions/DossierDecisions.tsx:345–346`.

**Tái hiện** — Ghi quyết định mới `reported_no_impact`, nhập 0 kết quả đã rà soát và đủ mô tả. Nộp rồi duyệt. Hồ sơ ghi `closed` với số lượng bằng 0.

**Tác động và sửa** — Số lượng mâu thuẫn với khẳng định đã trả và đã rà soát kết quả. Yêu cầu số nguyên dương cho nhánh đã trả và rà soát. Nếu chưa có kết quả thì dùng nhánh tương ứng. Giữ ý nghĩa riêng của số kết quả phải sửa ở nhánh `reported_corrected`.

### N14 · Hồ sơ đã huỷ vẫn bị đếm là quá hạn vì hành động còn mở

**Vị trí** — `app/main/ipc/nce-handlers.ts:628–638`, `app/main/db/nce-repository.ts:37–58,72–77`, `app/main/domain/nce/presentation.ts:35`.

**Tái hiện** — Thêm hành động hạn 05/09 rồi huỷ hồ sơ lập nhầm trước khi cho hoạt động trở lại. Tại ngày kiểm tra hồ sơ có trạng thái `cancelled`, vẫn đếm một hành động đang mở, một hành động quá hạn và xuất hiện trong bộ lọc Quá hạn.

**Tác động và sửa** — Hồ sơ đã khoá thao tác nên người dùng không thể giải quyết cảnh báo này. Khi huỷ cần chuyển hoặc huỷ hành động có lý do trong cùng giao dịch. Loại hồ sơ đã huỷ khỏi danh sách việc quá hạn đang theo dõi, vẫn lưu lịch sử.

## P3 · Thứ tự hàng chờ

### N16 · Lần thứ 10 bị đẩy sang trang sau lần thứ 9

**Vị trí** — `app/renderer/pages/actions/queue-groups.ts:36–49`, `app/main/domain/sort-order.ts:13–31`.

**Tái hiện** — Tạo mười lần bị loại cùng ngày có hậu tố 1 đến 10. Máy chính trả lần 10 đầu tiên. Sau khi giao diện nhóm và chia trang, trang đầu hiện 9, 8, 7, 6, 5, 4.

**Tác động và sửa** — Người dùng có thể bỏ qua lần mới nhất khi chỉ xem trang đầu. Dùng cùng phép so tự nhiên ở cả bước chọn lần mới nhất của nhóm và sắp xếp các dòng trước khi phân trang.

## Nội dung cần phòng xét nghiệm đối chiếu SOP

- Nhất quán quy định mức QC phải chạy lại cho từng loại sự cố. Thiết kế D-04 hiện buộc các mức của lần khởi đầu, đồng thời cảnh báo khi thiếu mức vận hành. Đây là quyết định khác với N10.
- Xác nhận ma trận phân loại nguy cơ, mức được phép duyệt, ngoại lệ phân tách nhiệm vụ, hạn theo tầng và cửa sổ tái diễn. Chưa dùng giả định về các ngưỡng này để tính lỗi.
- Đối chiếu cách gợi ý độ phân tán khi chỉ có một điểm sự cố trong `app/main/domain/nce/technical-prefill.ts:77–92`. Mã đang lấy trị tuyệt đối chênh lệch Bias, còn cỡ dữ liệu lấy từ nhóm điểm nền. Cần phân biệt rõ hai tập dữ liệu khi nhân viên rà soát đề xuất tự điền.
- Xác nhận cách tiếp nhận hồ sơ EQA tạo thủ công từ nguồn khác, khi nào cần bắt buộc liên kết kết quả đã nhập và bằng chứng của đợt tiếp theo.

## Giới hạn

Đã thử qua hàm nghiệp vụ, handler và SQLite cục bộ. Chưa chạy lại các ca này bằng thao tác chuột trên Electron, luồng đồng thời qua mạng hoặc dữ liệu thật. Chưa sửa mã sản phẩm. Các tình huống là công cụ tái hiện, cần chuyển thành kiểm thử hồi quy có kết quả mong đợi khi thực hiện sửa.
