# QC Lab · Rà soát 7 bước Khắc phục sự cố

> Đây là báo cáo **trước khi sửa**. Kết quả ở đây và tập lệnh khảo sát gắn với phiên bản cũ của biểu mẫu và giao tiếp nội bộ. Xem [báo cáo sau sửa và các kiểm thử chính thức](sau-khi-sua.md) để kiểm tra phiên bản hiện hành.

**Ngày 26/12/2026 · Phiên bản 1.2.0 · Đề xuất chưa nghiệm thu nghiệp vụ.**

Có **21 phát hiện**. Trong đó 7 mục cần ưu tiên trước nghiệm thu, 11 mục cần siết kiểm soát hoặc thống nhất quy trình và 3 mục liên quan hạn xử lý, kế hoạch và truy vết. Hai câu hỏi SOP ở cuối tài liệu được tách riêng. Các mục ghi “cần quy định” là hành vi đã quan sát nhưng cách xử lý cuối cùng phụ thuộc quy trình của đơn vị.

Nguy cơ lớn nhất là **dùng một quyết định đúng ở thời điểm ghi để xác nhận một bộ bằng chứng đã khác**. Cần giữ nguyên lịch sử quyết định cũ, chỉ ra điều gì đã thay đổi và yêu cầu người có thẩm quyền đánh giá lại khi thay đổi ảnh hưởng tới quyết định. Không tự động sửa hồ sơ đã ký.

| Ưu tiên | Mã | Khuyến nghị |
|---|---|---|
| A · Trước nghiệm thu | 05, 07, 10, 12, 13, 16, 18 | Thử lại từng tình huống trên cả máy chính và máy trạm trước khi dựa vào phần mềm để xác nhận đủ điều kiện. |
| B · Kiểm soát nghiệp vụ | 01, 03, 04, 06, 08, 09, 11, 14, 15, 17, 20 | Sửa logic có kết quả sai, chốt cơ chế xác nhận nếu có ngoại lệ chuyên môn. |
| C · Kế hoạch và truy vết | 02, 19, 21 | Sửa xung đột bản nháp, mốc thời gian và khả năng đọc lại bằng chứng. |

## Phạm vi và cách kiểm tra

- Đọc bản làm việc hiện tại, có thay đổi chưa commit trên nền `18493f75`. Đối chiếu [kế hoạch ứng dụng](../../APP-PLAN.md), [thiết kế NCE](../../Nghiệp%20vụ/NCE-REDESIGN-2026-10-12.md) và [nguyên tắc NCE/CAPA](../../Nghiệp%20vụ/NCE-PLAN-2026-09-27.md). Các mốc dòng bên dưới áp dụng cho bản được kiểm.
- Thử nghiệm với SQLite trong bộ nhớ, hai tài khoản mô phỏng và các phiên Electron có thư mục dữ liệu riêng. Dữ liệu mặc định cho ca nội kiểm là Mean 100, SD 2, mức M1 và M2, ngày trong tháng 9/2026. Không đọc hoặc ghi hồ sơ bệnh nhân thật. Kết quả cho biết ứng dụng cho phép chuyển trạng thái gì, không chứng minh máy xét nghiệm đã vận hành hay LIS đã phát hành kết quả.
- [Tập lệnh tái hiện](tai-hien.mjs) chạy bằng Node sau khi build, từ thư mục gốc dùng `node "docs/Lịch sử/2026-12-26-ra-soat-nce/tai-hien.mjs"`. [Kết quả lần kiểm tra](ket-qua.txt) gồm 25 ca. 07b và 16b là biến thể, S1 và S2 là câu hỏi SOP. Lệnh in kết quả quan sát, mã thoát 0 chỉ có nghĩa là chạy xong. Ca 02 mô phỏng dữ liệu biểu mẫu gửi đi. Ca 08 kiểm hàm tính thuần. Ca 18 dùng thông tin báo cáo mô phỏng sau khâu đọc PDF. Các ca biên không phải tất cả đều đã được bấm tay qua giao diện.
- Mốc đối chiếu chuyên môn là [TCVN ISO 15189:2025 trong danh mục VSQI](https://tieuchuan.vsqi.gov.vn/tieuchuan/view?sohieu=TCVN+ISO+15189%3A2025) và [bảng đánh giá ISO 15189:2022 của NATA](https://nata.com.au/files/2023/06/15189-Assessment-Worksheet-2022.pdf). Tập trung vào theo dõi IQC và rà kết quả từ lần đạt cuối (7.3.7.2), xử lý công việc không phù hợp và thẩm quyền cho hoạt động lại (7.5), truy vết sửa đổi (8.4.2), nguyên nhân và hiệu lực khắc phục (8.7). Đây là rà soát phần mềm, chưa có SOP đã ký của đơn vị để chứng nhận sự phù hợp. Không coi công thức, ngưỡng số điểm, thời gian chờ hoặc số người ký riêng của QC Lab là yêu cầu chung của ISO.
- Đường dẫn rút gọn dưới đây dùng **miền** = `app/main/domain/nce/`, **DB** = `app/main/db/`, **IPC** = `app/main/ipc/`, **UI** = `app/renderer/pages/actions/`.

## 1. Ghi nhận sự cố

### 01 · B · Mẫu kiểm soát còn trống vẫn qua bước cho hoạt động trở lại

Chọn điền sẵn rồi xóa hai dấu `[cần ghi]`, giữ nguyên các nhãn “Đã giữ kết quả từ” và “Đã báo cho” không có nội dung. Phần mô tả tự tạo đủ dài nên hồ sơ vẫn sang `released` sau khi hoàn tất các phần khác.

**Cần kiểm lại**

Khi dùng mẫu này, yêu cầu điền mốc giữ và thông tin báo hoặc ghi rõ lý do theo SOP. Kiểm chính dữ liệu, tránh phụ thuộc vào việc chuỗi giữ chỗ còn hay mất. Không phán đoán tính đúng đắn của tường trình chỉ bằng độ dài.

*Vị trí* · miền `containment-draft.ts:17–29`, `gates.ts:88–95`.

### 02 · C · Bản nháp cũ có thể ghi đè hạn CAPA

Mở sửa ghi nhận với hạn 08/09. Chuyển sang CAPA ở bước 6, hệ thống tự dời hạn tới 01/10. Mô phỏng gửi lại bản nháp cũ khi chỉ định sửa mô tả, hạn trở lại 08/09. Đã kiểm ở hàm ghi và đối chiếu cách UI gửi toàn biểu mẫu với phiên bản được nâng trong cùng phiên.

**Cần kiểm lại**

Chỉ gửi trường thực sự sửa. Nếu người dùng cũng sửa hạn, cho họ đối chiếu hạn hiện tại trước khi lưu. Kiểm đủ hai hướng chuyển bước.

*Vị trí* · UI `DossierContent.tsx:76–89,134–138`, `dossier-session.ts:48–49`, IPC `nce-handlers.ts:457–480`.

## 2. Kiểm tra nhanh

### 03 · B · Lô trùng số ở mức khác làm mất cảnh báo hạn dùng

Lô A1 mức 1 còn 8 ngày. Khi thêm A1 mức 2 có hạn xa hơn, cảnh báo của mức 1 biến mất. Truy vấn chọn hạn xa nhất theo số lô. Truy vấn ngày dùng đầu còn chưa lọc mức và điểm huỷ. Ảnh hưởng trực tiếp là gợi ý kiểm tra vật liệu, chưa chứng minh ứng dụng cho nhập QC hết hạn.

**Cần kiểm lại**

Tra theo định danh lô gắn với mức sự cố và thời điểm chạy. Nếu dữ liệu cũ không đủ để phân biệt, yêu cầu đối chiếu thay vì chọn lô có hạn xa nhất.

*Vị trí* · DB `nce-evaluation.ts:364–373`, IPC `config-lot-handlers.ts:195–197`, UI `DossierContent.tsx:306–311`.

### 04 · B · Thêm bất thường sau khi hoạt động lại chưa buộc rà soát kết luận

Sau khi cho chạy lại, đổi mục Máy phân tích từ Đạt sang Bất thường và ghi “Kim hút lỗi, chưa xử lý”. Hồ sơ vẫn nộp và đóng được. Người sửa mục này cũng là người duyệt trong ca thử. Có ghi chú giúp hoàn tất checklist nhưng chưa thể hiện bất thường này đã được xử lý hay đánh giá tác động.

**Cần quy định**

Nếu phát hiện mới có thể thay đổi quyết định, yêu cầu phân loại ảnh hưởng, người xác nhận và căn cứ tiếp tục vận hành hoặc đánh giá lại. Không chặn máy móc mọi mục Bất thường đã có bằng chứng xử lý.

*Vị trí* · IPC `nce-handlers.ts:469–479`, miền `checklist.ts:81–90`, `permissions.ts:60–70`.

## 3. Xác minh kỹ thuật

### 05 · A · Hai vi phạm 1-3s riêng lẻ bị gộp, triệt tiêu Bias

M1 lần lượt 100, 93, 107 và M2 đều 100. Lập hồ sơ cho lần thứ ba. App kéo ngược lần thứ hai cùng tên luật, tính n = 2, Bias = 0% và độ phân tán = 9,899%. Riêng lần khởi đầu có độ lệch +7%. Theo [định nghĩa Westgard](https://www.westgard.com/lessons/westgard-rules/westgard-rules/mltirule.html), 1-3s xét một kết quả. Việc có hai lần liên tiếp cùng vi phạm chưa đủ chứng minh đó là một chuỗi đếm. Một điểm không đủ để tính [SD mẫu](https://www.itl.nist.gov/div898/handbook/eda/section3/eda356.htm).

**Cần kiểm lại**

Dùng danh sách điểm bằng chứng thực của từng luật, mức, lô và lần chạy. Với ca này chỉ một điểm ở lần khởi đầu, để cỡ mẫu xác minh và độ phân tán tự động ở trạng thái chưa đủ dữ liệu. Vẫn giữ phạm vi rà soát bệnh nhân thích hợp từ lần đạt cuối, không thu hẹp chỉ vì sửa nhóm tính Bias.

*Vị trí* · DB `nce-evaluation.ts:239–250,337–356`, miền `patient-impact.ts:55–80`, `technical-prefill.ts:56–94`.

### 06 · B · Hồ sơ bổ sung mức 2 lại tự điền số liệu của mức 1 đã đóng

Đã đóng M1 = 111. Nhập bù M2 = 107 cùng ngày và mã lần chạy. Hàng chờ chỉ còn M2, nhưng biểu mẫu chọn M1 vì độ lớn z cao hơn. Căn cứ đề xuất thành +11% thay vì +7% của mức mới.

**Cần kiểm lại**

Gắn hồ sơ bổ sung với ID các điểm chưa xử lý. Hiển thị rõ mức đang đánh giá và buộc ghi nhận các mức bị ảnh hưởng khác khi thích hợp. Giữ nguyên quyết định đã ký trước đó.

*Vị trí* · IPC `nce-handlers.ts:375–393`, DB `nce-evaluation.ts:330–335`.

### 07 · A · Dữ liệu nền đã huỷ vẫn dùng được cho bản nháp và kết luận cũ

- **07** · Nền 102 và 100, sự cố 105 và 105, chạy lại 100. Huỷ điểm 102 sau khi ghi đánh giá làm Bias nền tính lại giảm từ 1% xuống 0%. Hồ sơ vẫn được đóng bằng đánh giá cũ.
- **07b** · Lưu nháp với duy nhất một điểm nền 101, huỷ điểm nền rồi mở lại. Nguồn hiện tại không còn Bias nền, nháp vẫn giữ 1%. Ghi chính thức rồi cho hoạt động lại thành công. Việc lưu nháp riêng vẫn đúng, thiếu ở khâu đối chiếu khi sử dụng lại.

**Cần kiểm lại**

Lưu tập ID điểm, đích áp dụng, nguồn và giá trị tự tính. Khi ghi hoặc xét điều kiện tiếp theo, chỉ yêu cầu xác minh lại nếu dữ liệu liên quan thay đổi. Xử lý riêng số liệu nhập tay có bằng chứng. Không âm thầm viết lại kết luận lịch sử.

*Vị trí* · UI `DossierDecisions.tsx:133–160`, miền `technical-assessment.ts:107–116,151–160`, IPC `nce-handlers.ts:560–583`.

### 08 · B · Làm tròn trước phép so ngưỡng có thể đổi tín hiệu

Mean 56, SD 1,37, hai điểm nền 56, hai điểm sự cố 58,78, TEa 9%. Với Bias nền bằng 0, phép so tương đương so Bias sự cố + 1,65 × SD quy đổi với TEa. Giá trị đầy đủ 9,000892857% vượt ngưỡng. Sau khi làm tròn đầu vào còn 8,9999%, app báo dưới ngưỡng. Đây là tín hiệu hỗ trợ kỹ thuật, không tự quyết định ảnh hưởng bệnh nhân.

**Cần kiểm lại**

Giữ đủ độ chính xác qua khâu điền sẵn, lưu và tính. Chỉ làm tròn để hiển thị. Kiểm ở hai phía và đúng ngưỡng qua cả chuỗi điền sẵn, không chỉ kiểm hàm cuối.

*Vị trí* · miền `technical-prefill.ts:28,85–95`, `technical-assessment.ts:120–126`.

### 09 · B · Chưa phân biệt rõ đã ghi đánh giá và đã kiểm soát được sự cố

Ca 2-2s được gợi ý SE. Đổi sang ngẫu nhiên, chọn không áp dụng định lượng có lý do và ghi kết luận “Chưa kiểm soát được sự cố, chưa đề nghị hoạt động trở lại”. Hồ sơ vẫn có thể sang hoạt động lại và đóng khi các điều kiện khác đủ. App có chặn không áp dụng định lượng nếu vẫn chọn sai số hệ thống. Việc chuyên viên đổi nhận định ban đầu có thể hợp lý.

**Cần quy định**

Tách kết quả xác minh thành lựa chọn rõ ràng như chưa đủ bằng chứng, chưa kiểm soát, đã kiểm soát. Quy định quyền xác nhận và lý do nếu thay đổi nhận định. Không dùng tìm từ khoá trong văn bản hoặc suy rằng mọi tín hiệu vượt ngưỡng đều phải khoá.

*Vị trí* · miền `technical-assessment.ts:67–74,97–100,151–160`, UI `DossierDecisions.tsx:134–146,219–229,264–270`.

## 4. Ảnh hưởng bệnh nhân

### 10 · A · Khoảng cần rà soát mở rộng về trước nhưng quyết định cũ vẫn đủ để đóng hồ sơ

Chưa có lần QC đạt đủ mức trước sự cố ngày 03/09. Sau khi đánh giá và cho hoạt động lại ngày 04/09, nhập hồi cứu ngày 02/09 chỉ M1 = 100. Lần này thiếu M2 nên không làm mốc đạt. Khoảng hiển thị mở rộng từ một lần chạy ngày 03 sang hai lần ngày 02 và 03. App vẫn cho đóng hồ sơ. Nhánh `!coverage.lastAccepted` mặc nhiên coi phần đầu đã được bao phủ khi chưa biết mốc đạt cuối.

**Cần kiểm lại**

Lưu lần chạy đầu thực sự đã rà soát cùng phạm vi và các lần chạy liên quan. Nếu khoảng mở rộng, yêu cầu bổ sung đánh giá trước khi duyệt. Trường hợp người có thẩm quyền đã ghi rõ khoảng rộng hơn, đối chiếu với khoảng đó. Số lần QC và số kết quả bệnh nhân là hai đại lượng riêng.

*Vị trí* · miền `patient-impact.ts:84–120`, `gates.ts:123–126,151`.

### 11 · B · Ghi lại quyết định có thể gỡ yêu cầu CAPA do ảnh hưởng bệnh nhân

Trên cùng phạm vi sau khi hoạt động lại, ghi có 3 kết quả đã trả cần sửa, có mã tham chiếu và thông tin báo. Hệ thống yêu cầu CAPA. Ghi tiếp “Chưa trả kết quả nào” với số lượng 0 làm yêu cầu biến mất. Hồ sơ đóng được theo xử lý nhanh. Lịch sử vẫn còn quyết định trước.

**Cần quy định**

Cho phép đính chính có liên kết với bản bị thay thế, lý do và thẩm quyền. Phân biệt nhập nhầm với việc đã hoàn tất sửa báo cáo. Trường hợp sau vẫn từng có kết quả bị ảnh hưởng. Không tự gỡ yêu cầu chỉ vì thay nội dung bản mới nhất.

*Vị trí* · miền `tier.ts:20–30`, IPC `nce-handlers.ts:585–597`.

## 5. Cho hoạt động trở lại

### 12 · A · Mức bị loại nhập thêm vào chính lần khởi đầu bị bỏ sót khi xác minh

Ngày 01/09 M1 = 107 bị loại, lập hồ sơ. Trước khi hoạt động lại, nhập thêm M2 = 109 cũng bị loại vào cùng lần chạy. Hàng chờ coi cả hai mức đã có hồ sơ. Ngày 02/09 chỉ chạy lại M1 = 100. Xem trước có cảnh báo thiếu mức vận hành, danh sách lỗi chặn trống. Hồ sơ qua bước cho hoạt động lại, nộp và được tài khoản thứ hai duyệt đóng. Lúc này M2 mới xuất hiện lại ở hàng chờ chưa xử lý.

**Cần kiểm lại**

Đối chiếu ID điểm bị loại thực tế của cùng lần chạy và nhóm lô với các điểm đã gắn, khi xem trước, quyết định, nộp và duyệt. Nếu có mức bị loại mới, yêu cầu xử lý bổ sung và xác minh đủ mức liên quan. Phân biệt với một mức chỉ có trong cấu hình nhưng chưa từng chạy trong sự cố. Thử cả hai thứ tự M1/M2, nhập từ máy trạm khác, sau khi nộp và sau khi đóng.

*Vị trí* · DB `nce-repository.ts:253–261`, `nce-evaluation.ts:227–230`, miền `rerun.ts:89–99`, IPC `nce-handlers.ts:275–298`. Đối chiếu D-04.

### 13 · A · Huỷ một điểm trong bằng chứng đã ký nhưng hồ sơ vẫn đóng được

Sự cố chỉ có M1. Lần chạy xác minh có cả M1 và M2 cùng đạt 100. Sau quyết định cho hoạt động lại, huỷ M2 của lần chạy xác minh. ID điểm bị huỷ thực sự thuộc bộ bằng chứng đã ký. Khi kiểm lại chỉ còn M1 thuộc mức bắt buộc ban đầu, nên hồ sơ vẫn qua duyệt.

**Cần kiểm lại**

Phát hiện thay đổi của mọi điểm đã tham gia quyết định. Nếu một điểm bị huỷ, nêu rõ điểm nào, yêu cầu xác nhận lại giá trị của bằng chứng còn lại hoặc chọn lần thay thế. Giữ nguyên bản đã ký. Việc có phải đo lại mọi mức hay không do SOP quyết định.

*Vị trí* · miền `rerun.ts:89–99`, IPC `nce-handlers.ts:275–298,670–684`, `entry-handlers.ts:669–673`. Đối chiếu D-04 và thiết kế NCE dòng 668–669.

### 14 · B · Thêm mức vận hành mới khiến bằng chứng hiệu chuẩn cũ bị kẹt

Hồ sơ hiệu chuẩn dùng một lần xác minh hợp lệ có M1 và M2. Sau khi cho chạy lại, cấu hình thêm M3 và nhập cả M3 vào đúng lần đó. Vẫn báo `recheck-rerun-missing-level`. Khi dựng lại dữ liệu, app lọc theo cấu hình lưu lúc ký, nhưng khi đòi mức bắt buộc lại lấy cấu hình hiện tại.

**Cần kiểm lại**

Dùng nhất quán cấu hình tại thời điểm ký để đánh giá bằng chứng cũ. Nếu cần đáp ứng cấu hình mới, cho phép lập lượt xác minh mới có liên kết. Không hướng dẫn nhập bù vào một lần mà bộ lọc không nhận mức mới.

*Vị trí* · IPC `nce-handlers.ts:275–295`, DB `nce-evaluation.ts:49,100–116`.

### 15 · B · Mốc xác minh hiệu chuẩn có thể làm biến mất vi phạm IQC đang chờ

Hai ngày liên tiếp M1 = 105 và M2 = 100. Ngày thứ hai có 2-2s, hàng chờ có một lần bị loại. Dùng chính ngày thứ hai để xác minh hồ sơ hiệu chuẩn. Sau khi bắt đầu giai đoạn mới, M1 chỉ còn cảnh báo, hàng chờ về 0. Ca thử không có quyết định riêng về lần IQC bị loại trước đó.

**Cần quy định**

Thiết kế D-15 cho phép bắt đầu lại chuỗi sau khắc phục. Cần hiện kết quả trước và sau khi đặt mốc, liên kết vi phạm đã có với hồ sơ xử lý, lưu lý do và người xác nhận. Giữ khả năng truy vết ngay cả khi kết quả đánh giá thuộc giai đoạn mới thay đổi.

*Vị trí* · IPC `nce-handlers.ts:276–286,637–652`, DB `nce-evaluation.ts:296–317`.

## 6. Điều tra và CAPA

### 16 · A · Đổi từ CAPA sang xử lý nhanh làm mất yêu cầu đánh giá lại hiệu lực

- **16** · Đã mở CAPA, hoàn thành hành động và kết luận “Cần theo dõi thêm”. Đổi sang xử lý nhanh với lý do và nguy cơ thấp. Nếu không còn điều kiện bắt buộc CAPA khác, hai tài khoản vẫn nộp và đóng được.
- **16b** · Đã kết luận hiệu quả, sau đó đổi nguyên nhân. App ban đầu chặn đúng với mã `effectiveness-basis-changed`. Chuyển sang xử lý nhanh lại đóng được.

**Cần kiểm lại**

Theo dõi nghĩa vụ chưa hoàn thành độc lập với giá trị tầng hiện tại. Yêu cầu đánh giá lại khi còn theo dõi hoặc căn cứ đã đổi. Trường hợp mở CAPA nhầm cần một quyết định huỷ hoặc đính chính có thẩm quyền, lý do và lịch sử riêng. Kiểm ở cả bước đổi tầng, nộp và duyệt. Đối chiếu D-08 và nguyên tắc đánh giá hiệu lực trong [mục 8.7 của bảng NATA](https://nata.com.au/files/2023/06/15189-Assessment-Worksheet-2022.pdf#page=47).

*Vị trí* · miền `tier.ts:20–30`, `gates.ts:158–178`, IPC `nce-handlers.ts:465–468`.

### 17 · B · Nguy cơ còn lại ghi “Nghiêm trọng” vẫn đóng với kết luận hiệu quả

Ban đầu nguy cơ thấp 1 × 1. Sau khắc phục chọn mức nghiêm trọng, vẫn 1 × 1. App chỉ so tích điểm, chấp nhận kết luận hiệu quả và đóng. Việc phần mềm cho chọn mức theo SOP là hợp lý, nhưng chưa phát hiện mâu thuẫn giữa mức do người dùng chọn và kết luận.

**Cần quy định**

Đối chiếu cả mức phân loại và điểm theo ma trận đã phê duyệt. Khi mức tăng hoặc không tương thích với kết luận, yêu cầu giải trình và phê duyệt phù hợp. Không tự đặt một ngưỡng số chung cho mọi đơn vị.

*Vị trí* · miền `actions.ts:111–119`, `gates.ts:176–178`, `tier.ts:3–15`.

### 18 · A · Ngày báo cáo ngoại kiểm trước ngày chạy mẫu vẫn được dùng để đóng CAPA

Hoàn thành khắc phục ngày 02/09. Đợt kế tiếp có mẫu đạt, ngày chạy trong lịch là 03/09, nội kiểm cùng ngày đạt. Ngày báo cáo của mẫu M1 được ghi rõ là 02/09, còn ngày tạo tệp là 04/09. Đánh giá ngày 04/09, hồ sơ vẫn đóng. Hệ thống có kiểm ngày đánh giá so với ngày chạy và ngày báo cáo, nhưng để lọt thứ tự mâu thuẫn giữa ngày báo cáo và ngày chạy. Đã thử qua hàm nhập ngoại kiểm và lưu lịch với dữ liệu mô phỏng sau bước đọc tệp.

**Cần kiểm lại**

Kiểm theo từng mẫu và máy. Yêu cầu đối chiếu khi ngày phát hành thực tế sớm hơn ngày chạy. Tách rõ ngày tạo tệp, ngày phát hành, ngày chạy thực tế và ngày dự kiến. Nếu thiếu ngày đáng tin cậy, cần xác nhận nguồn trước khi dùng làm bằng chứng hiệu lực. Kiểm thêm một đợt gồm nhiều tệp và các mẫu khác ngày.

*Vị trí* · IPC `nce-handlers.ts:163–165,185–208,605–608`.

### 19 · C · Lưu được hạn dự kiến đánh giá hiệu lực trước ngày phát hiện sự cố

Hồ sơ phát hiện 02/09, nhập ngày dự kiến đánh giá hiệu lực là 01/08 cùng năm vẫn lưu và đóng được. Đây là lỗi dữ liệu kế hoạch. Ngày đánh giá thực tế trong ca thử vẫn sau ngày hoàn thành hành động.

**Cần kiểm lại**

Áp dụng cùng quy tắc thứ tự ngày khi sửa hạn và khi đính chính ngày phát hiện, kể cả bản nháp cũ. Không tự sửa lịch sử ngày thực tế.

*Vị trí* · miền `update.ts:65–68,99–109`, UI `DossierDecisions.tsx:733`.

## 7. Phê duyệt và lịch sử

### 20 · B · Người từng phụ trách và nộp hồ sơ vẫn có thể duyệt sau bàn giao

B phụ trách và nộp hồ sơ. A trả lại, nhận trách nhiệm, nộp lần nữa. B duyệt thành công, quyết định lưu `usedException = false` và `conflicts = []`. Trường hợp này B chỉ từng phụ trách và nộp, không giữ các vai trò khác bị cấm duyệt. Cơ chế hiện tại kiểm người phụ trách đang được gán.

**Cần quy định**

D-09 nêu yêu cầu độc lập nhưng cần xác định trách nhiệm ở các phiên bản trước có tính hay không. Đề xuất hiển thị lịch sử tham gia, xét cả người đã nộp và từng phụ trách nội dung nếu SOP yêu cầu, ghi rõ căn cứ ngoại lệ nếu được phép. Phân biệt chuyển giao hành chính với tham gia ra quyết định thực chất.

*Vị trí* · miền `permissions.ts:60–70,81–90`, IPC `nce-handlers.ts:679–699`.

### 21 · C · Dòng lịch sử xác minh kỹ thuật thiếu nội dung để đối chiếu

Lưu nháp, ghi chính thức, rồi ghi kết luận lần hai. Hai dòng “Xác minh kỹ thuật IQC” đều có phần chi tiết trống, hai dòng khác hiện “sửa technicalDraft”. Giao diện xác minh ưu tiên hiển thị bản mới nhất. Nội dung quyết định cũ vẫn lưu trong cơ sở dữ liệu.

**Cần kiểm lại**

Cho mở từng phiên bản với người ghi, thời điểm, kết luận, nguồn số liệu và nội dung thay đổi. Phân biệt rõ lưu nháp, thay thế nháp và ghi chính thức. Dùng bản được lưu tại thời điểm đó để đối chiếu. Xem nguyên tắc lưu sửa đổi tại [mục 8.4.2 của bảng NATA](https://nata.com.au/files/2023/06/15189-Assessment-Worksheet-2022.pdf#page=37).

*Vị trí* · miền `presentation.ts:113–159`, UI `DossierDecisions.tsx:125,182–213`, `DossierTimeline.tsx:53`.

## Hai điểm cần chốt bằng SOP, tách khỏi 21 phát hiện

- **S1 · Đánh giá hiệu lực cùng ngày hoàn tất hành động.** Ca thử hoàn tất và đánh giá ngày 05/09, hồ sơ đóng được. Thiết kế mục 5.4 ghi “sau ngày”, code cho phép cùng ngày. Cần thống nhất khi nào đủ bằng chứng ngay trong ngày, trường hợp nào phải có thời gian theo dõi và cách chứng minh thứ tự. Không mặc định bắt chờ một số ngày chung. Xem miền `actions.ts:106`, `gates.ts:175`.
- **S2 · Người nộp có quyền duyệt có được tự trả lại hồ sơ để sửa?** Ca thử tự trả lại có lý do, hồ sơ trở về `released`. Đây là thao tác trả về xử lý. Không phát hiện tự duyệt đóng bằng đường này. Cần thống nhất có tách thao tác rút hồ sơ và trả hồ sơ hay không. Xem miền `permissions.ts:54–57`, IPC `nce-handlers.ts:692–702`.

## Kết quả kiểm thử và thứ tự xử lý

| Phép kiểm | Kết quả |
|---|---|
| 21 tệp `app/tests/nce-*.test.mjs` | 182/182 đạt. Có kiểm soát các ca thông thường như thiếu mức bắt buộc, xung đột phiên bản và người duyệt đang giữ vai trò xung đột. |
| 12 tệp Electron liên quan NCE | Lượt đầu 23/24 đạt, 1 ca danh sách `nce-overview.e2e.mjs` quá hạn 90 giây. Chạy lại riêng đạt sau khoảng 11 giây. Chưa xác định nguyên nhân lần hết hạn. |
| 25 ca khảo sát bổ sung | Đã chạy và lưu kết quả ở [ket-qua.txt](ket-qua.txt). Cần chuyển thành kiểm thử có điều kiện đạt cụ thể sau khi chốt quy tắc. |

1. **Chặn việc đóng hoặc cho hoạt động trở lại dựa trên căn cứ đã thay đổi.** Ưu tiên 12, 13, 10, 07. Dùng chung một phép đối chiếu tại máy chính cho các bước xem trước, ghi, nộp và duyệt. Kiểm tra ngay trong giao dịch ghi để xử lý cả trường hợp máy trạm khác vừa thêm hoặc huỷ điểm.
2. **Sửa khâu tính và đánh giá hiệu lực.** Ưu tiên 05, 16, 18, sau đó xử lý 06, 08, 14. Kiểm cả ca vẫn phải được phép tiếp tục, nhất là lưu nháp khi thiếu dữ liệu, đổi cấu hình sau khi ký và đính chính có căn cứ.
3. **Hoàn thiện các kiểm soát còn lại.** Chốt cách xử lý ngoại lệ với người phụ trách chuyên môn, bổ sung hồi quy ở tầng nghiệp vụ, giao tiếp máy trạm và Electron. Chỉ rà soát lại hồ sơ cũ có điều kiện liên quan trên bản sao được phép sử dụng. Giữ nguyên nội dung đã ký và ghi mọi đính chính thành phiên bản mới.

Đợt này chỉ tạo tài liệu và tập lệnh khảo sát. Chưa sửa mã sản phẩm, chưa áp dụng quy tắc mới và chưa kiểm chứng mức độ xảy ra trên hồ sơ vận hành thực tế.
