# Rà soát nghiệp vụ và mã nguồn · Nhập QC, Westgard và Six Sigma

**24/12/2026 · QC Lab 1.2.0 · Bản làm việc trên nền `249ba1a0`**

**Sau sửa, cả 21 tình huống đã có kiểm thử đạt.** Xem [kết quả từng mục và giới hạn của dữ liệu cũ](#6-kết-quả-kiểm-tra-sau-sửa-ngày-24122026). Hai quy tắc cần phòng xét nghiệm xác nhận vẫn được giữ nguyên.

Phạm vi gồm các thay đổi cục bộ về Cấu hình chung và máy ngừng hoạt động. Các mục 1–5 giữ lại bằng chứng trước khi sửa để có thể tái hiện. Các số dòng mã trong phần đó thuộc bản cũ. Mục 6 ghi kết quả sau sửa. Kiểm thử dùng cơ sở dữ liệu riêng, không mở hồ sơ thật của phòng xét nghiệm.

## Kết luận trước khi khắc phục

**Chưa nên xác nhận ba phân hệ đã ổn định.** Có thể duyệt một lô chưa có điểm, đổi kết luận của tháng đã khoá, làm mất một lần bị loại khỏi hàng chờ khắc phục hoặc đưa ra gợi ý Sigma dựa trên độ biến thiên không có thật. Những tình huống này tái hiện được trên dữ liệu thử. Chưa có căn cứ nói hồ sơ của phòng xét nghiệm đã bị ảnh hưởng.

| Phạm vi | Cần ưu tiên xử lý (P1) | Cần xử lý tiếp (P2) | Tổng |
| --- | --- | --- | ---: |
| Nhập QC, biểu đồ, dải và dữ liệu chạy song song | Q01, Q02, Q03, Q06, Q08 | Q04, Q05, Q07 | 8 |
| Westgard, CUSUM và lịch sử lần chạy | W01–W05 | — | 5 |
| Six Sigma & Sai số | S01, S02 | S03–S08 | 8 |
| **Tổng** | **12** | **9** | **21** |

P1 là tình huống có thể làm sai quyết định chấp nhận, kết luận, dải, số liệu hoặc khuyến nghị đang sử dụng. P2 gồm sai lệch hiển thị, lưu thiếu, bị chặn thao tác, hoặc lỗi chỉ xác nhận khi gọi giao diện lập trình. Đây là **21 tình huống**, có một số nguyên nhân chung. Hai điểm cần chốt quy trình ở cuối không tính trong 21 tình huống.

### Bằng chứng và giới hạn

- Đã chạy **232/232** kiểm thử đạt trong 53 tệp liên quan và **24/24** ca Electron đạt trong 12 tệp thuộc các nhóm `entry-`, `westgard-`, `sigma-`, `range-` và `qc-color`. Có kiểm tra lưu đồng thời, đổi nguồn TEa, nhập và huỷ điểm, chọn lô cũ, lọc ngày, in và xuất tệp.
- Chạy lại [bộ ca đối chiếu tính toán](../../app/validation/run-validation.mjs) được **71/71 ca đạt với 947 phép kiểm** gồm 34 ca luật Westgard, 5 ca thống kê, 27 ca Sigma và 5 ca CUSUM. Bộ này cũng được gọi trong [kiểm thử hồi quy](../../app/tests/validation-suite.test.mjs), nên không cộng hai số. Các tình huống bổ sung dưới đây mở rộng dữ liệu và thứ tự thao tác ngoài bộ ca sẵn có.
- Dùng SQLite trong bộ nhớ và Electron với thư mục dữ liệu tạm. Các phép thử gọi hàm xử lý thật của ứng dụng, trừ trường hợp ghi rõ đối chiếu mã. Các ca ghi **Electron** có thêm kiểm tra thao tác hoặc số hiển thị trên giao diện. **API** chỉ rõ phạm vi đã xác nhận ở lớp xử lý, không suy ra giao diện luôn cho làm như vậy.
- Đối chiếu [kế hoạch ứng dụng](../APP-PLAN.md), [quy tắc theo số mức và thay đổi lô](../Nghiệp%20vụ/WESTGARD-REVIEW-2026-09-22-lan2.md), [quyết định về Bias](../Nghiệp%20vụ/SIGMA-REVIEW-2026-11-17.md), [chính sách TEa](../Nghiệp%20vụ/SIGMA-REVIEW-2026-09-22-lan2.md), [quy tắc N12 về duyệt lô](APP-REMEDIATION-PLAN-2026-10-31.md#L370) và [các đáp án kiểm thử](../../app/validation/cases.mjs). Ngưỡng và cách phân bậc trong báo cáo là quy tắc đã chọn của QC Lab. Phạm vi này chưa bao gồm thẩm định SOP lâm sàng độc lập.
- Trong các ví dụ, M1–M3 là các mức QC. Cặp số như 100/2 là Mean/SD, trừ khi nêu rõ ý nghĩa khác. NCE là hồ sơ khắc phục sự cố. Một lần chạy có thể bị loại vì mức khác vi phạm.

## 1. Nhập QC & Biểu đồ

### Q01 · P1 · Nhập hoặc huỷ ở tháng mở làm đổi kết luận của tháng đã khoá

**Tái hiện qua API.** Với lô song song Mean 100, SD 2, nhập 105 ngày 01/10 rồi khoá tháng 10. Bổ sung 105 ngày 30/09. Kết quả 01/10 từ cảnh báo 1-2s thành loại 2-2s, nhưng lần lưu báo `retroChanges=[]`. Huỷ điểm 30/09 với loại “Nhập sai dữ liệu” và lý do rỗng lại đổi 01/10 về cảnh báo. Đã kiểm tra được cả trường hợp huỷ điểm của lô cũ sau duyệt. Thử đối chứng trên lô chính, ứng dụng chặn nhập lùi bằng `retro-locked`.

**Nguyên nhân** — [Lúc thêm](../../app/main/ipc/entry-handlers.ts#L533) bỏ qua so sánh trước và sau đối với lô song song. [Lúc huỷ](../../app/main/ipc/entry-handlers.ts#L623) và [kiểm tra sau huỷ](../../app/main/ipc/entry-handlers.ts#L687) chỉ so sánh tập lô đang gán. Kiểm tra riêng ngày của điểm được nhập hoặc huỷ chưa bảo vệ các lần chạy kế tiếp.

**Hướng sửa** — So sánh kết luận trong từng chuỗi bị tác động ngay trong giao dịch. Nếu tháng bị ảnh hưởng đã khoá thì hoàn tác toàn bộ. Nếu còn mở, áp quy tắc giải trình thay đổi hồi tố hiện có. Kiểm tra lại cả báo cáo tháng và nhật ký.

### Q02 · P1 · Có thể dùng 10 ngày của lô B để duyệt lô C chưa có điểm

**Tái hiện qua API.** Hồ sơ A1 → B1 đang chạy, B1 có 10 ngày xen kẽ 99 và 101 với đích 100/2. Trong cùng lần lưu, đổi đích thành C1 và chọn chấp nhận. Lô đang dùng chuyển sang C1 dù số điểm C1 bằng 0. Nhật ký vẫn ghi C1 có 10 kết quả trên 10 ngày.

[Biểu mẫu](../../app/renderer/pages/manage/TransitionsTab.tsx#L274) cho sửa lô đích khi hồ sơ chưa duyệt. [Bước kiểm tra](../../app/main/ipc/config-lot-handlers.ts#L428) đọc cột theo mã hồ sơ cũ, chỉ thay bộ thông số. [Bước áp dụng](../../app/main/ipc/config-lot-handlers.ts#L461) lại ghi lô mới gửi lên.

**Hướng sửa** — Đối chiếu đúng Panel, xét nghiệm, mức, lô nguồn và lô đích trước khi đếm. Khi đổi lô đích, yêu cầu chạy hoặc kiểm tra dữ liệu đúng lô mới. Nếu chưa đủ, giữ nguyên cấu hình cũ và không ghi nhật ký phê duyệt.

### Q03 · P1 · Duyệt Mean/SD mới bằng kết luận của dải cũ

**Tái hiện qua API.** Chạy 10 ngày, mỗi ngày một điểm 100, đích 100/2. Khi duyệt đổi đích thành 120/2. Vẫn đủ 10/10 và được áp dụng. Mỗi điểm ở Z = 0 theo dải đã nhập nhưng Z = −10 theo dải xin duyệt. Lưu thông số mới trước rồi duyệt sau cũng tái hiện được.

[Bước duyệt](../../app/main/ipc/config-lot-handlers.ts#L426) truyền đích mới vào [cột song song](../../app/main/ipc/parallel-columns.ts#L70), nhưng [hàm chọn đích](../../app/main/domain/westgard-engine.ts#L26) ưu tiên Mean/SD đã lưu cùng điểm. Việc ưu tiên này phù hợp khi đọc lịch sử, còn N12 yêu cầu đánh giá đích đang xin duyệt.

**Hướng sửa** — Tách phép thẩm định ứng viên khỏi kết luận lịch sử. Tính lại trên đích xin duyệt và loại các lần chạy không đạt theo đích đó, hoặc yêu cầu thu thập đủ dữ liệu cho đúng phiên bản. Giữ nguyên số đã lưu trên từng điểm.

### Q04 · P2 · Hai hồ sơ cùng mức đều đang chạy nhưng chỉ một lô nhập được

**Electron và API.** Tạo A1 → B1 và A1 → C1 cùng Panel, cùng xét nghiệm, M1. Cả hai mang trạng thái đang chạy. Bảng nhập chỉ hiện B1. Ghi C1 bị trả `invalid-parallel-lot`. Sau duyệt B1, C1 vẫn báo đang chạy dù đã mất cột nhập.

[Kiểm tra trùng](../../app/main/ipc/config-lot-handlers.ts#L381) chỉ xét đúng cặp lô. [Bộ chọn cột](../../app/main/ipc/parallel-columns.ts#L27) giữ hồ sơ đầu tiên mỗi mức và [giao diện](../../app/renderer/pages/EntryPage.tsx#L283) cũng chỉ lấy cột đầu.

**Hướng sửa** — Nếu mỗi mức chỉ hỗ trợ một lô song song, chặn hồ sơ thứ hai có xét nghiệm chồng lấn và chỉ rõ hồ sơ đang chạy. Nếu cho phép nhiều lô, cần chọn lô rõ ràng khi nhập, duyệt và dừng.

### Q05 · P2 · Cùng điểm có hai Z khác nhau trên bảng và biểu đồ

**Electron.** Nhập 105 ở lô song song với 100/2, sau đó sửa ứng viên thành 105/2. Bảng và chi tiết vẫn hiện +2,50 SD, cảnh báo 1-2s. Điểm trên biểu đồ nằm tại đường Mean, thông tin khi rê chuột ghi +0,00 SD và vẫn ghi 1-2s.

[Biểu đồ](../../app/renderer/pages/EntryPage.tsx#L287) lấy đích mới của cột, còn [bảng](../../app/renderer/pages/entry/shared.tsx#L56) ưu tiên đích của điểm. **Hướng sửa** — Dùng chung Z lịch sử được trả về từ bộ tính cho bảng, biểu đồ và thông tin khi rê chuột. Nếu cần mô phỏng đích mới, hiển thị riêng và ghi rõ.

### Q06 · P1 · Hai mươi kết quả giống hệt vẫn tạo được dải PXN

**Tái hiện qua API.** Với 1,17/0,10, nhập đúng 1,17 trong 20 ngày. Độ lệch chuẩn phải bằng 0. Ứng dụng tính Mean = 1,1700000000000004, SD ≈ 4,56 × 10⁻¹⁶, trả `eligible=true` và cho áp dải đề xuất. Kết quả 1,18 sau đó bị loại 1-3s.

[Hàm thống kê](../../app/main/domain/westgard-engine.ts#L11) cộng số thực rồi chia. [Điều kiện lập dải](../../app/main/domain/range-workflow.ts#L34) chỉ kiểm tra SD dương. [Bước ghi](../../app/main/ipc/entry-handlers.ts#L381) dùng thẳng kết quả.

**Hướng sửa** — Tính phương sai ổn định, bảo đảm chuỗi hằng cho SD bằng 0 và chặn áp dải khi không có biến thiên. Kiểm tra lúc đề xuất lẫn lúc ghi. Không làm tròn toàn bộ SD theo số chữ số hiển thị vì có xét nghiệm có biến thiên thật rất nhỏ. Xem thêm S01.

### Q07 · P2 · Thống kê dải hiện 0% khi chưa tính được CV

**Tái hiện qua API và đối chiếu mã hiển thị.** Một điểm có giá trị 1 cho SD = 0, CV = 0 ở thống kê dải. Biểu đồ cùng tập trả cả hai là thiếu. Với 20 điểm xen kẽ +1 và −1, Mean = 0 và SD ≈ 1,026, phần dải vẫn trả CV = 0% trong khi biểu đồ trả thiếu.

[Thống kê dải](../../app/main/domain/westgard-engine.ts#L15) khác [quy tắc thống kê quan sát](../../app/main/domain/observed-stats.ts#L29). [Màn dải](../../app/renderer/pages/entry/EntryRangePanel.tsx#L24) định dạng giá trị thành số.

**Hướng sửa** — Dùng cùng quy tắc về dữ liệu thiếu. Dưới hai điểm chưa có SD mẫu, Mean bằng 0 chưa tính được CV. Hiện “—” và giải thích ngắn, giữ riêng điều kiện 20 ngày của dải.

### Q08 · P1 · Sửa cùng dải PXN qua Mean/SD không cần giải trình chênh lệch

**Tái hiện qua API với quyền quản trị.** Từ 20 ngày xen kẽ 9,8 và 10,2, lập dải PXN được 10/0,2052. Xin chỉnh thành 17/2 qua Thiết lập dải bị từ chối với `justification-required`. Gửi cùng cặp số cho cùng lô qua bảng Mean/SD với phiên bản đúng lại thành công. Nguồn vẫn là PXN. Nhật ký chỉ ghi “Sửa mức QC” và số mới.

[Điều kiện đổi dải](../../app/main/ipc/entry-handlers.ts#L400) không được áp dụng ở [đường lưu cấu hình](../../app/main/ipc/config-catalog-handlers.ts#L361). [Bảng Mean/SD](../../app/renderer/pages/manage/TargetsTab.tsx#L248) không khoá số của dải PXN đang áp. Xác thực mật khẩu vẫn có trên giao diện.

**Hướng sửa** — Với dải PXN đang áp, đưa thao tác thay số về cùng quy trình kiểm tra và lưu lý do. Nếu cho phép thiết lập lại theo NSX, cần ghi rõ đây là đổi nguồn và lưu căn cứ thay đổi.

## 2. Westgard và CUSUM

### W01 · P1 · Sai số tính toán gây cả loại nhầm và bỏ sót tín hiệu

**Tái hiện qua API.** Dùng Mean 3,70 và SD 0,15, từng phép thử độc lập. Căn cứ là [mô tả luật](../../app/main/domain/westgard-rules.ts#L55), [ca WG-02 và ngưỡng CUSUM](../../app/validation/cases.mjs#L44).

| Ca thử | Theo quy tắc của ứng dụng | Thực tế |
| --- | --- | --- |
| Kết quả 4,15 | Đúng +3 SD nên chỉ cảnh báo 1-2s | Z = 3,0000000000000013, loại 1-3s |
| Kết quả 3,40 | Đúng −2 SD, chưa vượt ngưỡng 1-2s | Z = −2,0000000000000018, cảnh báo |
| 8 lần 3,85, k = 0,5 và h = 4 | Z = +1, C+ đạt 4 ở lần 8, có tín hiệu | C+ = 3,9999999999999956, mất tín hiệu |

Đối chứng CUSUM với Mean 4, SD 1, tám kết quả 5 cho đúng tín hiệu +h. [Phép tính Z](../../app/main/domain/westgard-engine.ts#L26), [so sánh trong mức](../../app/main/domain/westgard-engine.ts#L79), [liên mức](../../app/main/domain/westgard-engine.ts#L224) và [CUSUM](../../app/main/domain/westgard-engine.ts#L405) đang so trực tiếp trên số thực nhị phân.

**Hướng sửa** — Dùng phép so sánh nhất quán có xét sai số số học, giữ đúng sự khác nhau giữa “vượt” và “đạt”. Thử từng biên âm, dương, đúng biên và lệch thật một lượng nhỏ ở cả hai phía. Không phân loại theo Z đã làm tròn để hiển thị. Sửa định dạng hai chữ số của Mean/SD không giải quyết lỗi này.

### W02 · P1 · Thêm M3 làm mất lần bị loại đang chờ xử lý

**Tái hiện qua API.** Dùng bộ luật mặc định, M1 và M2 đều có đích 100/2. Nhập 105 ở cả hai mức cùng lần. Ứng dụng loại theo 2-2s và có một lần trong hàng chờ NCE. Gán thêm M3 qua bảng Mean/SD, chưa nhập điểm M3. Hai điểm cũ chuyển sang cảnh báo, được tính vào thống kê và hàng chờ từ 1 về 0. Trong phép thử ngược, ba ngày M1 = 103 trước đó đạt lại bị loại theo 3-1s khi thêm M3.

[Bộ phân giải](../../app/main/db/westgard-evaluation.ts#L41) dùng số mức **hiện tại** cho mọi phiên bản luật. [Điều kiện kiểm tra hàng chờ](../../app/main/ipc/config-catalog-handlers.ts#L342) và [nhánh lưu](../../app/main/ipc/config-catalog-handlers.ts#L454) có thể bỏ qua mức mới chưa có dòng cũ.

**Hướng sửa** — Lưu số mức hoặc bộ luật đã phân giải cùng lần chạy ngay từ lúc nhập. Kiểm tra tác động lên kết luận tháng đã khoá và hàng chờ NCE khi thêm, bỏ, kích hoạt hoặc đổi mức. Phân biệt số mức khai báo lúc chạy với số mức thực sự có điểm.

### W03 · P1 · Đổi một luật làm mất chuỗi chứng cứ của luật khác

**Tái hiện qua API.** M1 và M2 cùng 100/2. Ngày 1 nhập 103 cả hai mức. Chỉ đổi 1-3s thành cảnh báo. Ngày 2 và 3 nhập 103 riêng M1. Khi không đổi luật, ngày 3 bị loại 4-1s. Khi đổi, ngày 3 lại đạt. Thêm M2 = 100 ngày 4, ứng dụng đòi lý do đổi hồi tố ngày 3 từ đạt thành loại 4-1s dù điểm ngày 4 không thể là chứng cứ cho ngày 3.

[Bước đánh giá phiên bản](../../app/main/db/westgard-evaluation.ts#L87) cắt riêng từng mức ở điểm cuối của phiên bản. Mức chưa có điểm trong phiên bản mới bị cắt hết, làm mất cả những điểm hợp lệ trước đó. Một ca 2-2s qua hai phiên bản cũng thiếu đánh dấu điểm đầu làm chứng cứ.

**Hướng sửa** — Xác định một mốc cuối theo ngày và lần chạy cho cả nhóm mức, giữ đầy đủ chuỗi trước mốc và gắn bằng chứng theo luật tại lần phát tín hiệu. Kiểm thử với một mức nghỉ vài ngày và với điểm nhập muộn.

### W04 · P1 · Đổi lô riêng một mức làm điểm của lần bị loại được tính lại

**Tái hiện qua API.** Cùng ngày và lần chạy, M1 = 105 với 100/2, M2 = 195 với 200/2. Hai mức tạo R4s. Sau khi lập hồ sơ NCE và đổi riêng lô M1, bảng nhập M2 chỉ còn cảnh báo 1-2s và đưa điểm vào thống kê, trong khi Lịch sử còn R4s. Ở ca khác, M1 = 107, M2 = 200, sau khi duyệt chuyển M1, bước xem trước khi huỷ M2 báo lần chạy không bị loại nhưng khi lưu huỷ lại yêu cầu lý do cho lần chạy bị loại.

[Đánh giá hiện hành](../../app/main/ipc/active-evaluation.ts#L57) chỉ lấy các lô còn được gán. [Xem trước khi huỷ](../../app/main/ipc/entry-handlers.ts#L577) đối chiếu nhóm lô hiện tại, còn [lưu huỷ](../../app/main/ipc/entry-handlers.ts#L634) có tra thêm lịch sử.

**Hướng sửa** — Lấy đúng các mức của lần chạy gốc để tính kết luận, sau đó mới lọc cột cần hiển thị. Bảng nhập, thống kê dải, bước xem trước và lưu huỷ, lịch sử, NCE và nguồn IQC của Sigma phải dùng cùng kết luận cho cùng điểm.

### W05 · P1 · Duyệt một lô khiến hai luồng độc lập bị ghép thành R4s

**Tái hiện qua API.** Chạy B1 song song với A1 đủ 10 ngày. Ngày 01/10 dùng cùng mã lần 1, lô chính A1 = 100 với 100/2, A2 = 195 với 200/2, lô song song B1 = 105 với 100/2. Trước duyệt chỉ có cảnh báo, không có lần bị loại. Khoá tháng 10 rồi duyệt A1 → B1. Không thêm điểm nhưng bảng nhập ghép B1 và A2 thành R4s. Thử độc lập cũng thấy hàng chờ NCE tăng từ 0 lên 1.

[Bảng nhập](../../app/renderer/pages/entry/EntrySheet.tsx#L124) sinh mã lần chạy riêng cho hai luồng nên chúng có thể trùng mã. [Duyệt chuyển lô](../../app/main/db/lot-transition.ts#L30) thay nhóm hiện tại. [Bộ tính liên mức](../../app/main/domain/westgard-engine.ts#L210) nhận lại các điểm theo ngày và mã lần chạy mà không có định danh luồng gốc.

**Hướng sửa** — Lưu danh tính lần chạy và nhóm điểm đi cùng ngay tại thời điểm nhập. Chuyển lô phải giữ các liên kết lịch sử. Thử cả hai chiều W04 và W05 để tránh sửa lỗi mất liên kết bằng cách ghép tất cả điểm trùng mã.

**Ghi chú về câu chữ.** [Tab lịch sử Westgard](../../app/renderer/pages/WestgardPage.tsx#L317) thông báo đánh giá lại theo luật đang bật. Quy tắc GV2 dùng phiên bản lúc nhập. Cần thể hiện đúng phiên bản thực dùng sau khi xử lý W02–W03. Ghi chú này không tính thành một lỗi riêng.

## 3. Six Sigma & Sai số

### S01 · P1 · Chuỗi hằng sinh CV cực nhỏ và khuyến nghị QC không có cơ sở

**Electron và API.** Nhập 30 ngày giống hệt nhau ở từng mức, M1 = 1,17 và M2 = 5,2, mỗi mức có Mean đúng bằng giá trị đó, SD đích 0,1. Nạp lô, xác nhận rà soát, dùng TEa 10% và Bias 0%. Cả hai nhóm được coi là đủ điều kiện. CV tính ra khoảng 7,72 × 10⁻¹⁴% và 1,74 × 10⁻¹⁴%. Sigma lần lượt khoảng 1,30 × 10¹⁴ và 5,76 × 10¹⁴. Màn hình xếp “Đẳng cấp thế giới” và gợi ý 1-3s, N = 2, R = 1.

[Tính CV theo lô](../../app/main/domain/sigma-cohort.ts#L111) lặp phép tính không ổn định ở Q06. [Khi nạp](../../app/renderer/pages/SigmaPage.tsx#L544) chỉ cần CV dương, còn [bước tính lại phía lưu](../../app/main/ipc/sigma-handlers.ts#L481) không chặn chuỗi hằng.

**Hướng sửa** — Xác định trường hợp không có biến thiên trước khi chia, chặn tính Sigma và gợi ý QC từ nguồn này. Hiển thị lý do để người dùng kiểm tra độ phân giải dữ liệu. Với kỳ cũ có dấu hiệu tương tự, liệt kê để rà soát, không tự viết lại.

### S02 · P1 · Đúng 3σ nhưng bị xếp dưới 3σ

**Electron và API.** Kỳ 06/2025 có hai mức 100/2 và 200/4, 33 lần chạy đủ cả hai mức. Ngày 1–29 mỗi ngày một lần, ngày 30 có bốn lần. Lần 1–32 xen kẽ 102/204 và 98/196, lần 33 là 100/200. CV mẫu đúng 2% ở cả hai mức. Dùng TEa thử 10%, nhập tay một vòng EQC có kết quả 5,2 và đích 5. Bias đúng 4%. Theo [ca SG-03](../../app/validation/cases.mjs#L352), (10 − 4) / 2 = 3, thuộc bậc 3–4.

[Bộ tính Bias](../../app/main/domain/sigma-metrics.ts#L125) trả 4,0000000000000036%, [tính và phân bậc Sigma](../../app/main/domain/sigma-metrics.ts#L77) nhận 2,9999999999999982. Màn hình ghi CV 2,00%, Bias 4,00%, nhưng Sigma “<3.00”, “Không đạt”, `capable=false`.

**Hướng sửa** — Xử lý sai số phép tính trước khi phân bậc và dùng chung quyết định cho thiết kế QC, màu, PDF và Excel. Kiểm tra đúng biên 3, 4, 5, 6 và các giá trị thật ngay dưới, ngay trên biên.

### S03 · P2 · Chọn hai lô nhưng chỉ nạp một mức, mức kia giữ CV cũ

**Electron.** Kỳ có CV tay 2% cho cả hai mức. Lô M1 chỉ có một điểm và M2 có năm điểm biến thiên. Hộp thoại báo M1 có CV 0,00%, cho chọn cả hai. Sau xác nhận, M2 cập nhật, M1 âm thầm giữ CV tay 2% và vẫn hiện Sigma 5.

[Danh sách lô](../../app/renderer/pages/sigma/CohortModal.tsx#L15) cho chọn lô không sử dụng được. [Bước áp dụng](../../app/renderer/pages/SigmaPage.tsx#L542) bỏ qua CV không dương và giữ nguyên số cũ.

**Hướng sửa** — Khi n < 2, thể hiện chưa tính được SD mẫu và CV, không cho chọn lô đó. Nếu chỉ nạp một phần, liệt kê rõ mức sẽ thay và mức giữ nguyên trước khi xác nhận.

### S04 · P2 · Một người sửa liền CV rồi Bias vẫn báo xung đột

**Electron, tái hiện hai lần trên một cửa sổ.** Khởi đầu CV 2%, Bias 0,5%. Sửa CV thành 2,5%, bấm thẳng vào Bias, đợi CV lưu xong rồi nhập 1,5%. Khi rời ô, ứng dụng báo “Kỳ Sigma đã thay đổi”. Giá trị lưu là CV 2,5%, Bias 0,5%, Sigma 3,8 thay vì 3,4 với TEa 10% nếu cả hai số đã lưu.

[Ô nhập](../../app/renderer/pages/sigma/SigmaPercentInput.tsx#L20) lấy phiên bản khi nhận tiêu điểm trong lúc ô trước đang lưu. [Lúc ghi](../../app/renderer/pages/SigmaPage.tsx#L212) vẫn gửi phiên bản cũ.

**Hướng sửa** — Xếp thứ tự ghi các ô cùng kỳ trên một cửa sổ. Chỉ cập nhật phiên bản cho lần ghi vừa thành công của chính cửa sổ đó. Nếu có sửa từ máy khác vẫn phải chặn ghi đè và giữ số người dùng đang nhập.

### S05 · P2 · Có thể bỏ riêng một mẫu đã dùng để tính Bias chung

**API, chưa thấy giao diện tự bỏ mẫu.** Lưu hai mẫu ngoại kiểm 5,2/5 và 5/5. TEa 10%, CV 2%, Bias trung bình 2%, Sigma 4. Gửi lại mức với phiên bản đúng nhưng chỉ giữ mẫu 5/5 trong `eqaRounds`. Ứng dụng chấp nhận, Bias về 0% và Sigma thành 5.

[Bước kiểm mẫu](../../app/main/ipc/sigma-handlers.ts#L516) xác nhận từng mẫu được gửi lại. [Kiểm đủ bộ](../../app/main/ipc/sigma-handlers.ts#L548) chỉ chạy khi áp dụng chung qua `sharedEqaRounds`.

**Hướng sửa** — Khi sửa CV/MU, giữ nguyên trọn bộ mã và giá trị đã chốt của từng mức. Nếu thay đổi thành phần mẫu, yêu cầu áp lại bộ hợp lệ hoặc xác nhận chuyển hẳn sang tay. Không tự lọc lại lịch sử theo ngoại kiểm hôm nay.

### S06 · P2 · Đổi kỳ có thể kéo kết quả ngoại kiểm tương lai về tháng trước

**API có công bố qua IPC và LAN, chưa thấy nút đổi tháng ở màn hình hiện tại.** Kỳ 09/2026 có CV tay 2%, TEa 10%, Bias 4% từ báo cáo ngày 15/09, cửa sổ một tháng. Đổi kỳ sang 08/2026 vẫn thành công, giữ mẫu tháng 9 và Sigma 3. Truy vấn mẫu cho tháng 8 trả về 0 mẫu.

[Đổi kỳ](../../app/main/ipc/sigma-handlers.ts#L595) chỉ chặn kỳ có CV từ IQC. [Kênh gọi](../../app/main/ipc/operations.ts#L276) vẫn tồn tại. **Hướng sửa** — Chặn đổi tháng nếu có căn cứ từ ngoại kiểm, hoặc yêu cầu chọn lại mẫu và xác nhận đúng kỳ mới trong cùng giao dịch.

### S07 · P2 · Một mức có Mean đích bằng 0 chặn tạo kỳ cho cả xét nghiệm

**Electron.** M1 có Mean 0, SD 0,2. M2 có Mean 15, SD 0,5. Cấu hình chấp nhận cả hai. Chọn Thêm kỳ Sigma với TEa dạng phần trăm. Ứng dụng từ chối toàn bộ kỳ vì Mean mục tiêu phải khác 0, không thể nhập riêng cho M2.

[Biểu mẫu thêm kỳ](../../app/renderer/pages/SigmaPage.tsx#L295) gửi tất cả mức. [Hàm lưu](../../app/main/ipc/sigma-handlers.ts#L437) từ chối cả yêu cầu. **Hướng sửa** — Cho phép lập kỳ cho mức hợp lệ, đánh dấu mức thiếu căn cứ và nêu rõ phép tính nào không áp dụng được. Không tự thay Mean 0 bằng số khác hoặc đưa ra thiết kế QC chung khi thiếu mức.

### S08 · P2 · Làm tròn mục tiêu cải thiện khiến làm theo vẫn chưa đạt

**Electron.** TEa 10%, Bias 4,01%, CV 1,50% cho Sigma ≈ 3,9933. Ứng dụng hướng dẫn để đạt ít nhất 4σ thì giảm CV xuống ≤ 1,50%, bằng chính CV hiện tại. Giới hạn đúng khi giữ Bias là (10 − 4,01) / 4 = 1,4975%.

[Giới hạn tính đúng](../../app/main/domain/sigma-metrics.ts#L113) nhưng [dòng khuyến nghị](../../app/renderer/pages/sigma/ImprovementCard.tsx#L38) làm tròn thông thường tới hai chữ số. **Hướng sửa** — Hiển thị đủ chữ số hoặc làm tròn xuống theo độ phân giải cho phép của giới hạn trên. Kiểm tra ngược bằng số đưa ra cho người dùng, với cả mục tiêu CV và |Bias|.

## 4. Hai quy tắc cần xác nhận

1. **Giới hạn ngày chạy song song.** Lô B1 có ngày mở và ngày bắt đầu 01/09. Vẫn nhập và dùng được 10 ngày 01–10/08 để duyệt đủ 10/10. [Bước ghi](../../app/main/ipc/entry-handlers.ts#L497) kiểm ngày tương lai và hạn dùng. [Truy vấn](../../app/main/ipc/parallel-columns.ts#L15) không giới hạn ngày bắt đầu. Cần phân biệt ngày đo thực với ngày khai báo. Nếu cho nhập hồi cứu, nên định rõ điểm nào được tính vào đợt thẩm định, cách xác nhận và ghi lý do.
2. **Phạm vi khoá tháng đối với Sigma.** Khoá 08/2026 chặn nhập điểm cùng tháng. Trong phép thử với đúng phiên bản dữ liệu, vẫn sửa CV từ 2% sang 4% làm Sigma từ 4 xuống 2, xoá và tạo lại kỳ được. [Thông báo khoá](../../app/renderer/pages/ReportPage.tsx#L53) đề cập điểm QC, [kế hoạch](../APP-PLAN.md#L182) mô tả phạm vi rộng hơn, còn [bước lưu Sigma](../../app/main/ipc/sigma-handlers.ts#L174) kiểm tra phiên bản. Cần chốt khoá tháng có bao gồm sửa số liệu trực tiếp của kỳ Sigma hay không. Tách vấn đề này khỏi chủ đích tính lại theo nguồn TEa vận hành mà vẫn giữ bản đã lưu.

## 5. Thứ tự khắc phục và điều kiện kiểm tra lại

| Đợt | Phạm vi | Điều kiện đạt |
| --- | --- | --- |
| 1 | Q01–Q03, W02–W05 | Duyệt đúng lô và đích. Cùng một điểm giữ đúng danh tính lần chạy, kết luận và bằng chứng khi đổi cấu hình. Không làm đổi kết luận tháng đã khoá hoặc mất hàng chờ. |
| 2 | Q06–Q08, W01, S01–S02 | Không lập dải hoặc đưa gợi ý từ chuỗi hằng. Phân biệt 0 với chưa tính được. Kiểm thử đúng và sát ngưỡng bằng số thập phân. Mọi đường thay dải PXN đều giữ căn cứ. |
| 3 | Q04–Q05, S03–S08 | Bảng, biểu đồ và tệp xuất nhất quán. Không bỏ mức hoặc mất chỉnh sửa mà không báo. Không đổi ngầm kỳ hoặc thành phần bộ mẫu ngoại kiểm. |

**Kiểm tra dữ liệu cũ trước khi cân nhắc hiệu chỉnh.** Nên có báo cáo chỉ đọc liệt kê dải đã áp từ chuỗi hằng, CV cực nhỏ, lần chạy trùng mã giữa các luồng, hồ sơ duyệt thiếu điểm của đúng lô và dấu hiệu đổi kết luận sau khoá. Đối chiếu với nhật ký và bản báo cáo đã chốt. Nếu thiếu bằng chứng để phân biệt các luồng cũ, đánh dấu cần xem xét. Không tự ghép, đổi kết luận hoặc ghi lại dữ liệu lịch sử.

**Giới hạn kiểm tra.** Chưa rà cơ sở dữ liệu phòng xét nghiệm, chưa đánh giá tần suất các tình huống trên máy thật. Các phép thử mới là ca chẩn đoán tạm, chưa đưa vào bộ hồi quy chính thức. Khi sửa, cần thêm ca kiểm thử trước và sau cho từng mục, rồi chạy lại bộ hồi quy và thẩm định.

## 6. Kết quả kiểm tra sau sửa ngày 24/12/2026

Đã sửa 21 tình huống trong phiên bản làm việc. Bảng dưới ghi kết quả đối chiếu với từng tình huống gốc và đường dẫn đến các kiểm thử có thể chạy lại.

| Mục | Hành vi sau sửa | Kiểm chứng |
| --- | --- | --- |
| Q01 | Nhập lùi hoặc huỷ ở lô song song, lô chính và lô cũ đều đối chiếu kết luận trước và sau ghi. Chặn và hoàn tác khi chạm tháng khoá. Yêu cầu giải trình khi thay đổi trạng thái loại ở tháng mở. | [Thay đổi kết luận, nhật ký và nâng cấp](../../app/tests/qc-recorded-context.test.mjs) |
| Q02, Q03 | Kiểm tra Panel, xét nghiệm, mức, lô nguồn và đích. Đánh giá lại trên Mean/SD xin duyệt. Đổi sang lô trống hoặc đổi đích 100/2 thành 120/2 với toàn kết quả 100 đều bị chặn. | [Thẩm định đúng lô và dải](../../app/tests/parallel-transition-integrity.test.mjs) |
| Q04, Q05 | Mỗi xét nghiệm và mức có tối đa một hồ sơ song song đang chạy. Hai tập xét nghiệm rời nhau vẫn chạy riêng. Nếu trùng từ trước, hiển thị cảnh báo và chặn duyệt. Bảng và biểu đồ cùng hiện +2,50 SD khi sửa đích ứng viên. | [Hai yêu cầu đồng thời và biểu đồ](../../app/e2e/parallel-entry-z.e2e.mjs) |
| Q06, Q07 | 20 lần bằng 1,17 cho SD bằng 0 và không được lập dải. Một điểm chưa có SD mẫu, Mean bằng 0 chưa có CV. Biến thiên thực nhỏ vẫn được giữ. | [Tính dải](../../app/tests/qc-recorded-context.test.mjs) và [hiển thị](../../app/e2e/range-workflow.e2e.mjs) |
| Q08 | Bảo vệ cả bốn ô của dải PXN trong Mean/SD và hai cổng ghi cấu hình. Thay dải theo quy trình có giải trình hoặc hoàn dải NSX trước khi sửa lại. | [Lưu từng mức, cả bảng và hoàn dải](../../app/tests/qc-recorded-context.test.mjs) |
| W01 | Với 3,70/0,15, giá trị 4,15 chỉ cảnh báo, 3,40 chưa cảnh báo. Tám lần 3,85 làm CUSUM đạt +4 và phát tín hiệu. Kiểm thêm giá trị sát hai phía ngưỡng. | [Ngưỡng thập phân](../../app/tests/westgard-decimal.test.mjs) |
| W02, W03 | Giữ số mức và phiên bản luật của lần chạy. Thêm M3 không làm mất lần 2-2s trong hàng chờ. Đổi luật không liên quan vẫn giữ 4-1s và dấu bằng chứng, kể cả khi một mức nghỉ nhiều ngày. | [Phiên bản luật](../../app/tests/rule-config-history.test.mjs) |
| W04, W05 | Giữ các mức cùng lần gốc sau đổi riêng M1. Xem trước và lưu huỷ thống nhất. B1 song song và A2 chính trùng ngày và mã không sinh R4s. Không dùng hai luồng làm bằng chứng đủ mức cho lần chạy xác minh. | [Chuỗi QC](../../app/tests/qc-recorded-context.test.mjs) và [NCE](../../app/tests/nce-recorded-context.test.mjs) |
| S01, S03 | Chặn chọn và lưu CV từ lô không có biến thiên hoặc thiếu SD mẫu. Khi nạp một phần, nêu rõ mức thay và mức giữ nguyên. Đối chiếu kỳ cũ khi còn khớp dấu dữ liệu đã chốt. | [Kiểm tra nguồn CV](../../app/tests/sigma-cohort-trust.test.mjs) và [nạp từng mức](../../app/e2e/sigma-concurrent.e2e.mjs) |
| S02, S08 | 33 lần chạy có CV 2%, Bias 4% và TEa 10% cho đúng 3σ. Với Bias 4,01%, giới hạn CV để đạt 4σ hiện 1,4975%. Thay ngược cả hai giới hạn vào phép tính. | [Dữ liệu 33 lần chạy](../../app/tests/sigma-review-lan2.test.mjs) và [các ngưỡng](../../app/tests/sigma-metrics.test.mjs) |
| S04 | CV 2,5% và Bias 1,5% sửa nối tiếp cùng cửa sổ được lưu đủ. Với TEa 10%, kết quả là 3,4σ. Nếu máy khác đã sửa, giữ bản nháp để đối chiếu. | [Hàng đợi theo kỳ](../../app/tests/sigma-review-regressions.test.mjs) và [Electron, LAN](../../app/e2e/sigma-concurrent.e2e.mjs) |
| S05, S06 | Từ chối cắt bớt mẫu đã chốt. Đổi thành phần phải lấy lại bộ hợp lệ hoặc xác nhận chuyển sang tay. Chặn đổi tháng của kỳ có mẫu từ ngoại kiểm. | [Kiểm tra bộ mẫu và tháng](../../app/tests/sigma-eqa-bias.test.mjs) |
| S07 | Mean mục tiêu bằng 0 vẫn giữ nguyên. Mức đó có lý do chưa tính được Sigma phần trăm. Mức còn lại có thể nhập CV/Bias, chưa gợi ý thiết kế QC chung khi thiếu căn cứ. | [Tạo kỳ và nhập mức còn lại](../../app/e2e/sigma-concurrent.e2e.mjs) |

### Các trường hợp kiểm tra thêm

- Luật 2of3-2s có thể đổi kết luận ở điểm trước khi thêm điểm thứ ba đúng Mean. Kiểm tra hồi tố cả khi thêm ngày mới. Ca thử tháng 10 đã khoá chặn đúng điểm ngày 01/11 và giữ nguyên dữ liệu.
- Mức mới bổ sung cho lần đang nhập dở vẫn thuộc lần gốc khi các lô ban đầu còn nguyên. Thay một lô hoặc đổi luồng không được dùng riêng ngày và mã để ghép mức.
- Thử nâng cơ sở dữ liệu mẫu từ phiên bản 24 lên 25, chạy lại bước mở dữ liệu và duyệt lô đang chạy. Giá trị, thứ tự nhập, Mean/SD và cờ huỷ gốc được giữ. Bảng mới lưu nhóm lô và số mức dùng cho mỗi lần chạy.

### Phạm vi áp dụng

Việc nâng cấp chỉ gắn ngữ cảnh cho chuỗi cũ khi có thể nhận diện các lô đang gán và luồng song song đang mở. Với lịch sử chuyển lô không đủ căn cứ, dữ liệu có thể vẫn thiếu danh tính lần chạy hoặc số mức gốc. Đối chiếu nhật ký, báo cáo đã chốt và hồ sơ NCE trước khi kết luận lại. Kỳ Sigma có dấu nguồn đã thay đổi cần rà soát riêng. Không tự ghi lại dải, giá trị đo hay kết quả kỳ cũ.

Hai quyết định ở mục 4 còn mở. Đợt này giữ nguyên quy tắc ngày bắt đầu chạy song song và phạm vi khoá khi sửa trực tiếp kỳ Sigma. Không thay quy ước tính độ không đảm bảo đo. Kết quả dưới đây là kiểm chứng phần mềm theo quy tắc dự án, không thay cho phê duyệt SOP của phòng xét nghiệm.

### Kết quả chạy kiểm thử

| Phép kiểm | Kết quả |
| --- | --- |
| `npm test` | 1.216/1.216 đạt trong 208 tệp, không bỏ qua ca nào. |
| Electron, 13 tệp liên quan ba thẻ | 29/29 ca phân biệt đạt. Lượt đầu 27 ca. Sau khi bổ sung giải thích CV, chạy lại 5 ca của 3 tệp bị ảnh hưởng và thêm 2 ca mới, đạt 7/7. |
| `node app/validation/run-validation.mjs` | 71/71 ca đối chiếu với 947 phép kiểm. Đây cũng là bộ ca được gọi từ kiểm thử tự động, không cộng dồn. |
| Hiệu năng | 2/2 đạt. Một bộ có 500.000 điểm. Bộ còn lại mô phỏng 60 xét nghiệm trong 1.825 ngày, 492.750 điểm và 10 kỳ lô. Kết quả tại máy thử gồm 1.425 ms cho lượt đầu mở Tổng quan Westgard và 94 ms cho danh sách lô của một tháng Sigma. |
| Kiểm tra mã và bản dựng | `npm run typecheck`, `npm run lint`, `npm run build` và `git diff --check` đều đạt. |
