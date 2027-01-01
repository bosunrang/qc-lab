# Rà soát nghiệp vụ Phân tích Westgard

Ngày 01/01/2027 · QC Lab 1.2.2 · Bản làm việc trên nền `be511cd8`, gồm các thay đổi Westgard chưa commit.

## Kết luận cho phòng xét nghiệm

Ba lỗi có thể ảnh hưởng trực tiếp đến quyết định đọc kết quả. Cả ba đã được tái hiện và sửa trên dữ liệu thử.

- **Loại nhầm khi thiếu mức.** Luật đếm chuỗi liên mức chạy khi chưa đủ số mức. Lỗi xảy ra cả với cấu hình mặc định của xét nghiệm 3 mức (WG-A).
- **Bỏ sót khi thiếu mức.** Xét nghiệm 3 mức có hai mức cùng vượt 2SD chỉ bị cảnh báo cho tới khi nhập mức thứ ba (WG-I).
- **CUSUM mang tổng cũ** qua một dải Mean/SD trung gian chỉ có điểm bị loại (WG-C).

**Cấu hình luật chung đã bỏ.** Khi mở dữ liệu cũ, bước nâng cấp 33 gỡ cấu hình luật dùng chung. Luật PXN từng bật, tắt ở đó không còn áp cho lần chạy mới. Nhật ký ghi lại danh sách luật này. Nếu vẫn cần, quản trị viên đặt lại cho từng xét nghiệm. Luật riêng của xét nghiệm và luật dùng cho lần chạy đã có được giữ nguyên.

Không ghi lại điểm QC, thay đổi phạm vi luật đã lưu hay thay thế hồ sơ đã ký. **Khi tính lại**, kết luận và tập điểm dùng thống kê có thể khác ở các ca bên dưới. Với WG-I, lần chạy cũ thiếu mức có thể chuyển từ Cảnh báo sang Loại bỏ và vào danh sách chờ lập hồ sơ sự cố. Chưa kiểm đếm số hồ sơ thực tế chịu ảnh hưởng. Khi đối chiếu kỳ đã ký, cần giữ bản đã ký và kiểm tra theo máy, xét nghiệm, mức, lô, ngày, lần chạy và phiên bản luật của lần đó.

## Phát hiện và kết quả sau sửa

| Mã | Tình huống tái hiện | Trước sửa | Sau sửa |
| --- | --- | --- | --- |
| WG-A | Hai mức đã khai báo, chỉ bật 4-1s ở kênh liên mức. M1 có bốn lần Z = +1,2. M2 chưa chạy. | Điểm thứ tư bị loại dù chỉ có M1. | Bốn điểm được chấp nhận. Thêm M2 cùng phía ở lần 4 thì cả hai điểm lần 4 vi phạm. Hai điểm M1 ở lần 2 và 3 là bằng chứng. |
| WG-A, cấu hình mặc định | Xét nghiệm 3 mức. Hai lần chạy liên tiếp chỉ có M2 và M3, đều Z = +1,2. | Lần thứ hai bị loại theo 3-1s. | Cả hai lần được chấp nhận vì cửa sổ chưa đủ ba mức. |
| WG-B | Có hai lô M1, một M2 và một M3 trong dữ liệu lưu trữ. Hai lô M1 và M2 cùng trên +1 SD, M3 ở Mean. | 3-1s đếm ba giá trị như ba mức. | Cần ba mức phân biệt cùng vượt biên. Kênh từng mức vẫn xét ba điểm liên tiếp thuộc cùng mức. |
| WG-C | Cùng lô, Mean/SD lần lượt là 100/2, 110/2 và 100/2. Z lần lượt là +1,75, +4 và +1,25. k = 0,5 và h = 2. Điểm giữa bị loại. | C+ lần lượt là 1,25 → 1,25 → 2, phát cảnh báo ở lần cuối. | C+ là 1,25 → 0 → 0,75. MA ở lần cuối là 1,25. Bảng điểm và Tổng quan cùng hết cảnh báo sai. |
| WG-D | C− đang ở −1. Sau mốc khắc phục theo ngày, điểm thứ nhất bị loại và điểm tiếp theo có Z = −1,25. | Điểm bị loại còn hiển thị C− và MA của giai đoạn cũ. | Đặt lại C− về 0, MA chưa có giá trị. Sau điểm đạt, C− = −0,75. Khi không có mốc cắt, điểm bị loại vẫn giữ trạng thái cũ. |
| WG-E | k = 0,5, h = 1. Ba Z bằng +1,75 rồi một Z bằng −1,75. | C+ = 1,50 và C− = −1,25 nhưng chỉ ghi CUSUM +h. | Bảng điểm và Tổng quan ghi CUSUM ±h. Điểm vẫn được chấp nhận nếu Westgard không loại. |
| WG-F | Mô phỏng bản ghi cũ k = −2, h = −1, Z = +1,5. | Bộ tính lấy trị tuyệt đối thành 2 và 1. C+ = 0. | Dùng cùng quy ước dự phòng với Danh mục, k = 0,5 và h = 4. C+ = 1. Không ghi đè cấu hình cũ. |
| WG-G | SD bằng 0 ở cả lô và điểm, không tính được Z. | Lịch sử hiện Đạt đồng thời ghi lần chạy bị loại, trái với thẻ đang vận hành. | Cùng trả Chưa đánh giá, không dùng thống kê, không suy ra bị loại chỉ vì thiếu SD. |
| WG-H | C+ bằng h, độ lớn C− thấp hơn h 0,0000000005. Thử k = 0,125 và h = 1,125. | Cả hai nhánh có tam giác. Tiêu đề làm tròn tham số thành 0,13 và 1,13. | Chỉ đánh dấu nhánh đạt h. Tiêu đề giữ đúng k và h. Khi rê chuột vào điểm bị loại, ghi rõ điểm không tham gia tính CUSUM. |
| WG-I | Xét nghiệm 3 mức. M1 và M2 cùng Z = +2,5, chưa nhập M3. | Chỉ cảnh báo 1-2s. Nếu M3 không được chạy thì lần chạy không bao giờ bị loại. | Loại theo 2of3-2s ngay khi có mức thứ hai. Nhập M3 không đổi kết luận. Hai lô cùng mức không tính là hai mức. |
| WG-J | Một mức đã đổi lô A → B → C, chọn Xem lô cũ. | Biểu đồ có lô A và B, còn bảng điểm, Excel và PDF chỉ có lô B. | Bảng điểm, Excel và PDF có đủ lô A và B. |
| WG-K | Form Xét nghiệm đổi nhiều luật, một luật không lưu được hoặc người khác vừa đổi luật. | Lưu từng luật nên có thể lưu dở dang hoặc ghi đè. | Xét nghiệm và luật ghi trong một giao dịch. Lỗi hoặc xung đột thì không ghi gì. |
| WG-L | Xét nghiệm 1 mức có R4s đang bật. | Luật áp dụng vẫn liệt kê R4s dù không thể vi phạm. | Không liệt kê. Bảng sửa luật và hướng dẫn ghi Không chạy được với số mức hiện tại. |

## Phạm vi đối chiếu

| Nội dung | Cách kiểm |
| --- | --- |
| Z và thống kê | Kiểm Z = (giá trị − Mean)/SD theo cặp Mean/SD tại thời điểm nhập. Đối chiếu SD mẫu, CV, số điểm được chấp nhận và trường hợp thiếu dữ liệu. Giá trị hiển thị đã làm tròn không dùng để xét biên. |
| 13 luật | Đối chiếu 1-2s, 1-3s, 2-2s, R4s, 2of3-2s, 3-1s, 4-1s, 6x, 8x, 9x, 10x, 12x và 7T. Kiểm hai phía, đúng biên, vượt biên, kênh từng mức và liên mức, hành động riêng và bằng chứng. |
| Thứ tự và phạm vi | Ngày rồi đến số lần chạy theo thứ tự tự nhiên, sau đó đến mức. Kiểm hai lần cùng ngày, trùng mã lần khác ngày, lô song song, lô đã dừng, đổi một mức và phiên bản luật theo thời điểm nhập. |
| CUSUM | C+ = max(0, C+ trước + Z − k). C− = min(0, C− trước + Z + k). Xét mốc trước khi xét điểm được chấp nhận. Chỉ điểm được chấp nhận mới cập nhật hai tổng, MA 5 điểm và tín hiệu. Lọc ngày sau khi tính. |
| Liên kết | Đối chiếu Nhập QC, Phân tích Westgard, Tổng quan, lịch sử lô, mốc NCE, tập điểm thống kê, báo cáo PDF và Excel. Kiểm rằng đổi cách xem hoặc khoảng ngày không gọi tính lại luật và không đặt lại tổng. |

### Căn cứ và giới hạn

Đối chiếu định nghĩa đa luật, cách áp dụng R4s trong lần chạy và cách kết hợp vật liệu ở [Westgard QC](https://www.westgard.com/westgard-rules.html) và [phần giải thích về đa luật](https://www.westgard.com/lessons/westgard-rules/westgard-rules/quest7.html). Đối chiếu nguyên lý cộng dồn và ngưỡng quyết định với [sổ tay thống kê NIST, mục 6.3.2.3](https://www.itl.nist.gov/div898/handbook/toolaids/pff/pmc.pdf#page=65). NIST báo khi tổng vượt h. QC Lab báo ngay khi tổng bằng h, chặt hơn một chút và là quy ước đã chọn.

Số mức tối thiểu của từng kênh lấy từ `WG_RULE_REGISTRY.scopeMin` của QC Lab. Bộ mặc định dựa trên [quyết định WG-26](WESTGARD-REVIEW-2026-09-22-lan2.md). Không đổi mặc định theo số mức, hành động đặt riêng cho từng xét nghiệm, nguyên tắc không hồi tố khi đổi cấu hình, 7T tuỳ chọn, điều kiện mở lại sau NCE hoặc quy trình ký. Bộ kiểm thử xác minh hành vi phần mềm, chưa đánh giá độ phù hợp của từng cấu hình với phương pháp xét nghiệm tại PXN.

## Dọn mã

- `app/main/domain/westgard-engine.ts` kiểm đủ mức trong từng cửa sổ. Việc bỏ cửa sổ không hợp lệ diễn ra trước khi tối ưu các cửa sổ liên tiếp để tránh bỏ sót bằng chứng của cửa sổ hợp lệ kế tiếp.
- `app/main/ipc/westgard-handlers.ts` dùng trực tiếp tập điểm được chấp nhận. Bỏ bước lọc thành mảng tạm, ép kiểu và ghép kết quả ngược bằng chỉ số. Phần tổng hợp đọc mốc khắc phục một lần cho mỗi xét nghiệm.
- `app/main/domain/cusum-parameters.ts` dùng chung cho cấu hình và tính toán. `app/main/db/westgard-evaluation.ts` dựng kết quả điểm dùng chung cho lô đang chạy và lô lịch sử.
- `app/renderer/components/QcChart.tsx` đồng bộ ký hiệu với ngưỡng tính toán. Giữ bố cục, cách lọc ngày và dữ liệu xuất.
- `app/main/ipc/rule-changes.ts` là đường ghi luật dùng chung cho form Xét nghiệm, bảng sửa luật và lệnh đổi từng luật.

## Kiểm chứng

Bộ thẩm định chạy bằng `runValidation()` trên SQLite tạm, 328 dòng đầu vào. Kết quả gồm 71 ca và 947 phép đối chiếu.

| Nhóm | Ca đạt | Phép đối chiếu |
| --- | ---: | ---: |
| Westgard | 34/34 | 593 |
| Z, Mean, SD, CV | 5/5 | 157 |
| CUSUM | 5/5 | 25 |
| Six Sigma | 27/27 | 172 |

Đối chiếu bổ sung trên dữ liệu sinh với hạt giống 20270101. Với 100 chuỗi × 100 điểm, phép tính độc lập theo đơn vị 0,1 SD khớp C+, C−, MA và tín hiệu khi đổi dải, cắt chuỗi hoặc bỏ điểm. Với 700 chuỗi ba mức có lần chạy thiếu mức, kết quả của bảy luật đếm chuỗi khớp cách duyệt trực tiếp từng cửa sổ. Sau khi sửa WG-I, cả 13 luật khớp phép tính độc lập trên 12.000 chuỗi ngẫu nhiên từ 1 đến 4 mức, một nửa có lần chạy thiếu mức. Đây là phép thử bổ sung, không tính vào 71 ca ở bảng trên.

Các ca hồi quy cố định nằm trong [kiểm thử nghiệp vụ](../../app/tests/westgard-review-regressions.test.mjs), [nhãn sai số](../../app/tests/action-error-class.test.mjs), [kiểm thử biểu đồ](../../app/tests/westgard-view.test.mjs) và [kiểm thử thao tác](../../app/e2e/westgard-date-range.e2e.mjs).

### Kết quả kiểm tra sau cùng

| Phạm vi | Kết quả |
| --- | --- |
| Toàn ứng dụng (`npm test`) | 1.627/1.627 ca đạt, không bỏ qua ca nào. |
| Giao diện Westgard ([lô lưu trữ và lô song song](../../app/e2e/westgard-archived.e2e.mjs), [lọc ngày](../../app/e2e/westgard-date-range.e2e.mjs)) | 7/7 ca đạt. |
| Form Xét nghiệm ([lưu luật và báo xung đột](../../app/e2e/assay-rules.e2e.mjs)) | 1/1 ca đạt. |
| Kiểm tra kiểu dữ liệu và biên dịch (`npm run typecheck`, `npm run build`) | Cả hai thành công. |
