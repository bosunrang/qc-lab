# QC Lab 1.2.2 · Rà soát nghiệp vụ 14 thẻ

**Bản kiểm tra** 77ec9f58 · 30/12/2026 · React, Electron và SQLite · Chỉ đánh giá, không sửa mã nguồn · Đã kiểm chứng lại F01–F09 và S01 trong ngày, bổ sung F10

[Mục lục tài liệu](../../README.md) · [Giao diện và trải nghiệm](giao-dien.md) · [Phụ lục kiểm thử](bang-chung.md)

## Kết luận cho người phụ trách chất lượng

Đợt rà soát ghi nhận **4 vấn đề tính toán hoặc áp dụng tiêu chí có thể làm đổi kết luận**, **2 rủi ro về căn cứ liên thẻ** và **1 hạn chế lớn của quy trình sàng lọc lô**. Bốn điểm khác ảnh hưởng truy xuất và vận hành, trong đó F10 được phát hiện khi kiểm chứng lại. Các ca dưới đây đều dùng số liệu giả lập. Chưa có căn cứ kết luận hồ sơ thật của phòng xét nghiệm (PXN) đã bị ảnh hưởng.

Khi kiểm chứng lại bằng kịch bản viết riêng, **cả 10 phát hiện ban đầu đều tái hiện được**. Cột “Sau kiểm chứng” xét thêm điều kiện xảy ra và lớp bảo vệ sẵn có. Cột “Ban đầu” giữ nguyên đánh giá trước đó để đối chiếu.

| Mã | Ban đầu | Sau kiểm chứng | Kết quả quan trọng nhất | Thẻ liên quan |
|---|---|---|---|---|
| [F01](#f01) | P1 | P1 có điều kiện | SD nền gần 0 giả tạo làm NCE lưu tín hiệu dưới ngưỡng thay vì vượt ngưỡng | 02, 03, 06 |
| [F02](#f02) | P1 | P1 nếu dùng mg/dL, phạm vi rộng hơn | Glucose 40 mg/dL dùng CLIA còn 8% thay vì 15%, Ngoại kiểm lại để trống. Creatinin, urê và bilirubin mg/dL cũng mất vế tuyệt đối | 11, 04, 05 |
| [F03](#f03) | P1 | P2 | So sánh Glucose dùng được cho sự kiện chỉ liên quan Urê, có thể đổi máy sau khi liên kết | 09, 10, 08 |
| [F04](#f04) | P1 | P2 | Nguồn Bias bị thay hoặc bị loại, kỳ Sigma vẫn đưa gợi ý theo nguồn cũ | 05, 06, 04 |
| [F05](#f05) | P1 có điều kiện | Giữ nguyên | Mean đúng bằng 0 vẫn sinh CV cực lớn, ký được biên bản và tạo được gợi ý QC | 02, 04, 07 |
| [F06](#f06) | P1 tại ngưỡng | Giữ nguyên | U bằng TEa lại bị gắn nhãn vượt TEa trên màn hình và mẫu in | 04 |
| [S01](#s01) | Cao, cần quyết định SOP | Giữ nguyên | Hai nửa bộ mẫu lệch ngược chiều, Bias tổng 0% vẫn đủ căn cứ ghi đổi lô | 10, 08 |
| [F07](#f07) | P2 | P1 trước khi dùng làm hồ sơ ISO 15189 | Nhật ký thiếu giá trị trước và sau khi sửa số liệu so sánh và ngưỡng Bias. Bản cũ bị ghi đè | 10, 13 |
| [F08](#f08) | P2 | Giữ nguyên, thêm thẻ Kho | Các thẻ hiểu khác nhau về hai mã lô chỉ khác chữ hoa, chữ thường | 08, 09, 10 |
| [F09](#f09) | P2 có điều kiện | Giữ nguyên | Hai nguồn sao lưu có thể bị gom chung khi dọn bản cũ | 14 |
| [F10](#f10) | Mới | P2 có điều kiện | Máy này có thể xoá tệp sao lưu đang chép dở của máy khác trong thư mục chung | 14 |

**P1** nghĩa là cần kiểm tra thủ công trước khi dựa vào kết quả trong tình huống nêu trên. **P2** cần xử lý để tránh nhầm hồ sơ, mất dấu vết hoặc mất bản dự phòng. Đây là thứ tự ưu tiên do tôi đánh giá theo hậu quả có thể xảy ra. S01 tuân theo quy trình đang được mô tả, vì vậy cần PXN quyết định tiêu chí. Các lưu ý khác ở từng thẻ không được tính thêm thành lỗi.

### Phạm vi bằng chứng

- Đã chạy toàn bộ `npm test` với **1.579/1.579** kiểm thử đạt, không bỏ qua ca nào. Chạy riêng bộ thẩm định đi kèm để thống kê **71/71 ca, 947 phép kiểm**. Bộ này đã được bao phủ trong kiểm thử của dự án, không cộng hai con số với nhau.
- Đối chiếu riêng **129 phép kiểm** về công thức, chuỗi và biên thông dụng, không thấy sai khác trong các giá trị đó. Các tình huống F01–F09 và S01 được kiểm tra riêng, ngoài 129 phép đối chiếu. [Xem phụ lục kết quả](bang-chung.md).
- **Kiểm chứng lại** chạy lại `npm test` (1.579/1.579 đạt) và dùng kịch bản viết riêng cho F01–F09, S01 trên cùng bản mã nguồn. Không chạy lại 129 phép đối chiếu, không thống kê riêng 71 ca thẩm định, chỉ đọc lại một phần nhận xét ở mục 3 và không kiểm tra [báo cáo giao diện](giao-dien.md). [Xem kết quả kiểm chứng](bang-chung.md#kiem-chung-lai).
- Đọc mã trong `app/`, đối chiếu với [`docs/APP-PLAN.md`](<../../../docs/APP-PLAN.md>), tài liệu nghiệp vụ và [`docs/Vận hành/Quy trình sử dụng QC Lab.md`](<../../../docs/Vận hành/Quy trình sử dụng QC Lab.md>). Dùng các hàm tính và các hàm đọc/ghi của tiến trình chính trên cơ sở dữ liệu SQLite tạm. Mỗi ca dùng dữ liệu tổng hợp độc lập. Tên tệp và số dòng dưới đây tính từ thư mục dự án ở phiên bản đã nêu.
- Đã kiểm tra đường dữ liệu đến giao diện và mẫu in bằng mã nguồn. Chưa bấm lại từng ca trên Electron đóng gói, chưa in giấy, thử thiết bị thật, khôi phục máy thật hay chạy đồng thời nhiều trạm LAN. Không đánh giá hồ sơ bệnh nhân, không chứng nhận phù hợp tiêu chuẩn. Nguồn chuyên môn dùng để kiểm tra các công thức cụ thể, không thay thế SOP được phê duyệt tại PXN.

## 1. Các phát hiện cần xử lý trước

<a id="f01"></a>

### F01 · Sai số khi tính SD nền làm đảo tín hiệu kỹ thuật trong hồ sơ IQC

**Tái hiện.** Tạo hai mức QC, mức 1 có Mean đích 82 và SD đích 2. Tắt 10x trong bộ luật thử để 20 ngày liên tiếp cùng giá trị 82,1 được chấp nhận. Mức 2 luôn ở đích 200. Ngày 21 và 22 nhập 88 ở mức 1. Lập hồ sơ IQC cho lần chạy thứ 22, dùng TEa 10% trong đánh giá định lượng.

| Đại lượng | Kết quả ứng dụng | Theo chính quy tắc dự phòng của ứng dụng |
|---|---:|---:|
| SD của 20 giá trị Bias giống hệt | 2,84766 × 10⁻¹⁷ % | 0 |
| SD dùng trong đánh giá | 2,84766 × 10⁻¹⁷ % | 2 / 82 × 100 = 2,439024% |
| Bias sự cố | 7,317073% | 7,317073% |
| Sai số tổng theo công thức NCE | 7,317073% | 11,341463% |
| Tín hiệu so với 10% | Dưới ngưỡng | Vượt ngưỡng |

Hàm tính trung bình cộng dồn rồi tính SD từ phần dư rất nhỏ. Chỉ cần SD dương là ứng dụng bỏ qua nhánh dùng SD đích. Đã ghi thành công đánh giá và đọc lại giá trị `below_threshold` trong bảng quyết định. Khi đưa đúng SD dự phòng vào hàm đánh giá, tín hiệu đổi thành `exceeds_threshold`. Trong 60 tổ hợp chuỗi hằng đã thử, 28 cho SD dương rất nhỏ. Đây không phải tần suất ngoài thực tế.

**Hệ quả.** Có thể đánh giá thấp mức độ sự cố. Trường hợp này phụ thuộc bộ luật và độ phân giải máy. Tín hiệu kỹ thuật không tự cho phép trả kết quả bệnh nhân. PXN nên rà lại các hồ sơ có 20 giá trị nền trùng nhau, SD hiển thị gần 0 và nguồn SD ghi là quan sát.

**Kiểm chứng lại · Đúng, có điều kiện.** Kết quả lưu trùng với bảng trên. Với bộ luật mặc định của hai mức, 10x loại chuỗi này nên không còn điểm nền và lỗi không xảy ra. Lỗi cần 10x bị tắt hoặc chỉ đặt cảnh báo. Khi chỉ cảnh báo, SD điền sẵn sai như nhau, nhưng lượt thử lưu dừng ở yêu cầu kết luận về Mean/SD. Trong 94 chuỗi hằng của lần thử này, 48 cho SD dương giả. Hàm `sampleMoments()` có sẵn trong [`app/main/domain/stable-stats.ts`](<../../../app/main/domain/stable-stats.ts#L2-L14>) trả SD bằng 0 cho cùng dãy Bias, có thể dùng thay phép tính hiện tại. [Số liệu](bang-chung.md#kiem-chung-f01).

**Tiêu chí kiểm tra lại.** Chuỗi hằng phải trả SD bằng 0 bất kể cách biểu diễn số thập phân. Phải chuyển sang đúng nguồn dự phòng và ghi rõ nguồn. Chuỗi có biến thiên nhỏ thật vẫn phải giữ được độ phân tán.

**Định vị** [`app/main/domain/nce/technical-prefill.ts:48–68,133–142`](<../../../app/main/domain/nce/technical-prefill.ts#L48-L68>), [`app/main/domain/nce/technical-assessment.ts:190–199`](<../../../app/main/domain/nce/technical-assessment.ts#L190-L199>), [`app/main/ipc/nce-handlers.ts:893–926`](<../../../app/main/ipc/nce-handlers.ts#L893-L926>), [`app/renderer/pages/actions/DossierTechnical.tsx:162`](<../../../app/renderer/pages/actions/DossierTechnical.tsx#L162>). Bằng chứng trong [`kiem-tra-nce-db.jsonl`](bang-chung.md#kiem-tra-nce-db) và [`kiem-tra-nce-luu.jsonl`](bang-chung.md#kiem-tra-nce-luu).

<a id="f02"></a>

### F02 · Cùng nguồn CLIA nhưng thiếu một vế tiêu chí Glucose

Tạo Glucose, mã tham chiếu `qclab-glucose`, đơn vị mg/dL, chọn CLIA, Mean 40. Theo [42 CFR §493.931, bảng 2](https://www.govinfo.gov/content/pkg/CFR-2025-title42-vol5/pdf/CFR-2025-title42-vol5-sec493-931.pdf#page=3), tiêu chí ngoại kiểm Glucose thuộc phạm vi này lấy mức lớn hơn giữa ±8% và ±6 mg/dL. Nếu dùng tiêu chí đó làm TEa, tại 40 mg/dL giới hạn tương đối bằng **max(8, 6/40 × 100) = 15%**. Đây là lựa chọn nguồn của ứng dụng, không mặc định PXN phải áp dụng CLIA cho mọi mục đích.

- **Cấu hình** lưu vế tuyệt đối dưới dạng 0,3331 mmol/L. Khi không khớp đơn vị, hàm phân giải ghi chú và trả về 8%.
- **Six Sigma** tự lấy 8% khi lưu kỳ với Mean 40, CV 2%, Bias 1%, không truyền TEa bằng tay. Kết quả là **3,5σ**. Nếu áp dụng trọn tiêu chí thì **7σ**. Dòng căn cứ vẫn ghi giới hạn theo mmol/L.
- **Ngoại kiểm** với giá trị ấn định 40, kết quả 44 mg/dL, Bias 10% trả TEa và trạng thái trong TEa đều trống, kèm giải thích thiếu quy đổi. Điểm z chính thức vẫn là 1. Không có kết luận trượt TEa ở thẻ này.
- Đối chứng với đơn vị mmol/L cho TEa 16,655% tại Mean 2 và 8% tại Mean 5 theo hằng số đã lưu. Lần thử đầu chưa suy rộng lỗi cho mọi xét nghiệm hay mọi nguồn TEa, xem phần kiểm chứng lại bên dưới.

**Kiểm chứng lại · Đúng, phạm vi rộng hơn.** Lỗi xảy ra khi đơn vị của xét nghiệm khác đơn vị trong danh mục. Mean 40 mg/dL cho TEa 8% và 3,5σ, trong khi cùng nồng độ ở 2,22 mmol/L cho 15,0045% và 7,0σ. [Số liệu](bang-chung.md#kiem-chung-f02).

| Xét nghiệm dùng mg/dL | Ứng dụng | Đúng theo vế lớn hơn |
|---|---:|---:|
| Creatinin 0,8 | 10% | 0,2 / 0,8 = 25% |
| Bilirubin toàn phần 0,8 | 20% | 0,4 / 0,8 = 50% |
| Nitơ urê (BUN) 10 | 9% | 2 / 10 = 20% |
| Calci 9 | Trống, có giải thích | Không dùng nhầm vế phần trăm |

Sai lệch theo hướng khắt khe hơn, Sigma bị đánh giá thấp chứ không che phương pháp kém. Xét nghiệm dùng đúng đơn vị danh mục (mmol/L, µmol/L) không bị ảnh hưởng. Khi bổ sung quy đổi, phải phân biệt **urê** với **nitơ urê (BUN)** vì cùng ghi mg/dL nhưng khác hệ số.

**Tiêu chí kiểm tra lại.** Cùng một xét nghiệm, đơn vị, nồng độ và nguồn phải cho cùng tiêu chí. Khi chưa thể quy đổi có kiểm soát, cần ghi rõ chưa đánh giá được ở mọi nơi áp dụng. Với Glucose mg/dL, kiểm tra dưới, đúng và trên điểm giao 75 mg/dL. Giữ nguyên giá trị lịch sử đã ký.

**Định vị** [`app/main/domain/tea-catalog.ts:20,51`](<../../../app/main/domain/tea-catalog.ts#L20>), [`app/main/domain/sigma-tea-core.ts:148–159,175–177`](<../../../app/main/domain/sigma-tea-core.ts#L148-L159>), [`app/main/ipc/sigma-handlers.ts:619–625`](<../../../app/main/ipc/sigma-handlers.ts#L619-L625>), [`app/main/ipc/eqa-handlers.ts:44–57`](<../../../app/main/ipc/eqa-handlers.ts#L44-L57>). Xem [`kiem-tra-tea.jsonl`](bang-chung.md#kiem-tra-tea) và [`kiem-tra-tea-sigma.jsonl`](bang-chung.md#kiem-tra-tea-sigma).

<a id="f03"></a>

### F03 · Hồ sơ đúng lô nhưng chưa chứng minh đúng xét nghiệm và máy

Dùng hồ sơ ghi Glucose đã chốt, 20 cặp đạt, lô cũ L1 và mới L2, cùng mã lô kho. Đã lưu được sự kiện chỉ chọn Urê trên máy A. Trong thử nghiệm khác, sự kiện chọn Glucose trên máy A sau đó được sửa sang máy B, áp dụng toàn máy, vẫn giữ căn cứ cũ.

Ứng dụng kiểm tra hồ sơ mới nhất, trạng thái, hai số lô, ngày, kết quả sàng lọc và xét nghiệm có thuộc máy đang chọn hay không. Hồ sơ so sánh chỉ có tên hoá chất, thiếu liên kết có cấu trúc xác định máy và xét nghiệm mà bằng chứng có giá trị. Khoá liên kết khi sửa chưa khoá phạm vi áp dụng.

**Hệ quả.** Có thể truy ra đúng lô nhưng dùng nhầm bằng chứng. Một số hoá chất dùng chung nhiều xét nghiệm hoặc nhiều máy. Cần cho phép khai phạm vi đó một cách rõ ràng, ghi người phê duyệt ngoại lệ và yêu cầu xác nhận lại khi thay phạm vi. Không nên dựa hoàn toàn vào so khớp tên.

**Kiểm chứng lại · Đúng, đề nghị P2.** Đã ghi được sự kiện chỉ chọn Urê bằng hồ sơ Glucose. Một sự kiện khác được sửa sang máy B với xét nghiệm ALT vẫn giữ căn cứ cũ. Hạ mức vì nhật ký có ghi đủ máy và xét nghiệm trước, sau khi sửa, và hồ sơ vẫn đúng cặp lô. Kho và hồ sơ so sánh đều chưa có trường liên kết xét nghiệm hay máy, nên muốn chặn phải bổ sung dữ liệu phạm vi trước. [Số liệu](bang-chung.md#kiem-chung-f03).

**Định vị** [`app/main/ipc/instrument-event-handlers.ts:58–97`](<../../../app/main/ipc/instrument-event-handlers.ts#L58-L97>), [`app/renderer/pages/events/InstrumentEventModal.tsx:119–125`](<../../../app/renderer/pages/events/InstrumentEventModal.tsx#L119-L125>). Xem [`kiem-tra-lien-ket.jsonl`](bang-chung.md#kiem-tra-lien-ket). Đã xác nhận ở bước ghi sự kiện, chưa có bằng chứng hệ thống tự kích hoạt lô trên máy xét nghiệm.

<a id="f04"></a>

### F04 · Gợi ý thiết kế QC vẫn dùng nguồn ngoại kiểm đã bị thay hoặc bị loại

**Tái hiện.** Dùng Glucose có 2 mức hoạt động. Trong 30 ngày, mức 1 luân phiên 4,925 và 5,075, mức 2 luân phiên 15,05 và 14,95. Chọn nhóm mức 1 đủ điều kiện, xác nhận đã rà soát. CV 1,525643%, TEa 10%, ngoại kiểm 5,2 so với 5 cho Bias +4%. Sigma ban đầu 3,9328.

| Thay đổi sau khi lưu kỳ | Nguồn Bias hiện hành | Kỳ đã lưu và gợi ý |
|---|---|---|
| Ghi nguyên nhân NCE ngoại kiểm thuộc nhóm hành chính | Loại mẫu duy nhất, không còn Bias | Vẫn có 3,9328σ, nhóm 3–4, N=4 và R=2 |
| Thay báo cáo, kết quả đúng bằng 5 | Bias 0%, tính lại trên cùng CV được khoảng 6,5546σ | Vẫn có 3,9328σ và cùng gợi ý |

Việc lưu nguyên số cũ để truy xuất lịch sử là hợp lý. Rủi ro nằm ở chỗ **gợi ý vẫn dùng được mà không có cờ báo nguồn Bias đã thay đổi** tương tự cờ dữ liệu nền IQC. Thử áp dụng lại chính nguồn cũ bị chặn đúng với `invalid-eqa-selection` hoặc `invalid-eqa-source`. Không thấy app tự thay đổi luật Westgard đang chạy.

**Kiểm chứng lại · Đúng, đề nghị P2.** Cả hai trường hợp vẫn cho 3,9328σ và gợi ý nhóm 3–4, kể cả ở chế độ TEa vận hành mà màn hình sử dụng. Đối chứng đổi một điểm IQC thì cờ dữ liệu cũ bật và gợi ý bị ẩn. Giữ số của vòng ngoại kiểm đã lưu là quyết định có chủ đích, xem SB-7 trong [`SIGMA-REVIEW-2026-11-17.md`](<../../Nghiệp vụ/SIGMA-REVIEW-2026-11-17.md>). Phần cần sửa là **thêm cờ báo nguồn ngoại kiểm đã đổi**, không phải tính lại số cũ. Hạ mức vì ứng dụng không tự đổi luật đang chạy. [Số liệu](bang-chung.md#kiem-chung-f04).

**Tiêu chí kiểm tra lại.** Giữ nguyên bản lịch sử, đánh dấu nguồn EQA cần rà soát, phân biệt gợi ý tại thời điểm lưu với gợi ý còn hiệu lực. Yêu cầu xác nhận nguồn mới trước khi dùng để thiết kế QC hiện hành. Thử riêng trường hợp thay giá trị, loại do NCE và không còn mẫu hợp lệ.

**Định vị** [`app/main/ipc/sigma-handlers.ts:247–296,555–605`](<../../../app/main/ipc/sigma-handlers.ts#L247-L296>), [`app/renderer/lib/sigma-workflow.ts:8–10`](<../../../app/renderer/lib/sigma-workflow.ts#L8-L10>), [`app/renderer/pages/sigma/SigmaPanels.tsx:60–83`](<../../../app/renderer/pages/sigma/SigmaPanels.tsx#L60-L83>). Xem [`kiem-tra-eqa-30-hai-muc.jsonl`](bang-chung.md#kiem-tra-eqa-30-hai-muc) và đối chứng CV nhập tay trong [`kiem-tra-eqa.jsonl`](bang-chung.md#kiem-tra-eqa).

<a id="f05"></a>

### F05 · CV không xác định vẫn đi đến biên bản ký và gợi ý Sigma

Dùng một chỉ số thử cho phép giá trị có dấu, Mean đích 0,1 và SD đích 1. Nhập 0,1, 0,2, −0,3 trong ba ngày. Mean toán học bằng 0, SD mẫu bằng 0,264575. App tính Mean gần −1,388 × 10⁻¹⁷ rồi trả CV khoảng **1,91 × 10¹⁸ %**. Đổi thứ tự thành −0,3, 0,1, 0,2 lại cho CV trống.

Lặp bộ ba trong 30 ngày, cả 30 điểm đều được chấp nhận. Biên bản và nhóm theo lô nhận CV **5,27744 × 10¹⁷ %**. Ở hai lượt thử độc lập, ứng dụng cho ký và khoá tháng, đồng thời cho lưu nhóm đủ điều kiện đã rà soát với TEa 10%, Bias 1%, Sigma xấp xỉ 1,71 × 10⁻¹⁷ và gợi ý nguy cơ rất cao. Sau khi khoá, thử nhập thêm bị chặn đúng.

**Phạm vi.** Tác động chủ yếu ở dữ liệu có dấu hoặc có thể triệt tiêu về 0. Với xét nghiệm chỉ có giá trị dương cách xa 0, ca này không đại diện. [NIST về hệ số biến thiên](https://www.itl.nist.gov/div898/software/dataplot/refman2/auxillar/coefvari.htm) lưu ý CV nhạy khi Mean gần 0 và cần thang đo phù hợp.

**Kiểm chứng lại · Đúng, có điều kiện.** Tái hiện được với Base excess, một xét nghiệm có sẵn trong danh mục. Bộ 1,1, −0,8, −0,3 lặp trong 30 ngày cho CV 1,23 × 10¹⁷ %, nhóm vẫn đủ điều kiện và vẫn có gợi ý nhóm dưới 3σ. Trong 1.260 bộ ba có tổng bằng 0, 614 bộ trả về CV thay vì để trống. Bước ký và khoá tháng không được chạy lại, kết quả đó dựa vào lần thử đầu. [Số liệu](bang-chung.md#kiem-chung-f05).

**Tiêu chí kiểm tra lại.** Mean bằng 0 theo độ chính xác dữ liệu phải trả CV không xác định cho mọi hoán vị. Vẫn có thể báo Mean và SD. Nhóm đó không nên sinh thiết kế Sigma theo phần trăm. Cần phân biệt số dư tính toán với Mean dương rất nhỏ nhưng có ý nghĩa theo đơn vị đo.

**Định vị** [`app/main/domain/stable-stats.ts:2–14`](<../../../app/main/domain/stable-stats.ts#L2-L14>), [`app/main/domain/observed-stats.ts:35–38`](<../../../app/main/domain/observed-stats.ts#L35-L38>), [`app/main/domain/monthly-review.ts:39–53`](<../../../app/main/domain/monthly-review.ts#L39-L53>), [`app/main/domain/sigma-cohort.ts:118–135`](<../../../app/main/domain/sigma-cohort.ts#L118-L135>), [`app/main/ipc/report-handlers.ts:324–379`](<../../../app/main/ipc/report-handlers.ts#L324-L379>). Xem [`kiem-tra-qc-mot-lo.jsonl`](bang-chung.md#kiem-tra-qc-mot-lo), [`kiem-tra-qc-30.jsonl`](bang-chung.md#kiem-tra-qc-30) và [`kiem-tra-qc-30-sigma.jsonl`](bang-chung.md#kiem-tra-qc-30-sigma).

<a id="f06"></a>

### F06 · U đúng bằng TEa nhưng bị báo vượt

Chọn chế độ không cộng Bias, hệ số phủ k = 2, CV = 2,04%, u(cal) = 2,72%, TEa = 6,8%. Khi đó **U = 2 × √(2,04² + 2,72²) = 6,8%**. Dữ liệu đầy đủ. Theo điều kiện U ≤ TEa của app, kết quả ở trong giới hạn.

Giá trị tính ra là 6,800000000000001 và tỷ số 1,0000000000000002. So sánh trực tiếp trả về sai. Cả màn hình lẫn mẫu in dùng cờ này để ghi “U vượt TEa”. Khi quét các bộ số có cạnh huyền nguyên với 1 ≤ a ≤ b ≤ 300, đầu vào a/100, b/100 và TEa = 2√(a²+b²)/100, có 35 bộ bị phân loại sai ở đúng biên.

**Kiểm chứng lại · Đúng.** TEa 6,7999% báo vượt, 6,8% báo vượt sai và 6,8001% đạt. Quét lại 249 bộ số cũng ra đúng 35 bộ sai. Sigma, QGI và tín hiệu NCE đã xử lý sai số dấu phẩy động tại biên, riêng phép so U với TEa thì chưa. Có thể áp dụng cùng dung sai tương đối cho nhất quán. [Số liệu](bang-chung.md#kiem-chung-f06).

**Tiêu chí kiểm tra lại.** Thử cùng một U với TEa lần lượt 6,7999%, 6,8% và 6,8001%. Chỉ ca đầu được báo vượt. Không dùng làm tròn thô làm mất trường hợp vượt thật. [NIST về độ không đảm bảo đo](https://itl.nist.gov/div898/handbook/mpc/section5/mpc57.htm) là căn cứ đối chiếu cách tổng hợp thành phần và hệ số phủ. Quy tắc so U với TEa ở đây là quy tắc của app.

**Định vị** [`app/main/domain/sigma-metrics.ts:248–272`](<../../../app/main/domain/sigma-metrics.ts#L248-L272>), [`app/renderer/pages/sigma/SigmaPanels.tsx:112–113`](<../../../app/renderer/pages/sigma/SigmaPanels.tsx#L112-L113>), [`app/renderer/lib/sigma-print-report.ts:202–203`](<../../../app/renderer/lib/sigma-print-report.ts#L202-L203>). Xem [`kiem-tra-mu.jsonl`](bang-chung.md#kiem-tra-mu), [`doi-chieu-cong-thuc.jsonl`](bang-chung.md#doi-chieu-cong-thuc).

<a id="s01"></a>

### S01 · Tiêu chí sàng lọc không phát hiện sai lệch hai chiều

Dùng 20 giá trị lô cũ từ 100 đến 119. Lô mới cộng 20 cho 10 cặp đầu, trừ 20 cho 10 cặp cuối. Đặt ngưỡng 3% và chủ động đánh dấu đã xác nhận độ bao phủ nhằm kiểm tra riêng tiêu chí số học. Thử nghiệm này không chứng minh bộ mẫu đã bao phủ dải lâm sàng.

| Đại lượng | Giá trị |
|---|---:|
| Trung bình hai lô | Cùng bằng 109,5 |
| Bias của tổng | 0% |
| Trung bình chênh lệch tuyệt đối tương đối theo trung điểm mỗi cặp | 18,3157% |
| r, R² và độ dốc OLS | −0,7580 · 0,5745 · −2,0075 |
| t bắt cặp và p hai phía | 0 và 1 |
| Kết quả quy trình | Đạt sàng lọc, chốt được hồ sơ, ghi được sự kiện đổi lô |

Mỗi cặp đều lệch 20 đơn vị. Dấu đối nhau khiến tổng sai lệch bằng 0. Kiểm định t không cho thấy khác biệt trung bình, nhưng không chứng minh hai lô tương đương. [Quy trình sử dụng QC Lab, dòng 470–486](<../../Vận hành/Quy trình sử dụng QC Lab.md#L470-L486>) quy định đủ 20 cặp, xác nhận độ bao phủ và Bias nhỏ hơn ngưỡng. R², độ dốc và các chỉ báo khác chỉ tham khảo. Kết quả trên **đúng theo công thức đã mô tả**.

**Kiểm chứng lại · Đúng, xảy ra cả với số liệu gần thực tế hơn.** Thử 20 mẫu từ 3 đến 20, lô mới có sai số tỷ lệ 12% quanh trung bình. Mẫu thấp nhất lệch −19,3%, mẫu cao nhất +7,3%, nhưng Bias tổng vẫn 0% và đạt sàng lọc. R² gần bằng 1 nên không gợi ý bất thường. Độ dốc 1,12 không đạt, nhưng chỉ là thông tin tham khảo. Một nghiên cứu áp dụng EP26-A trên 16 xét nghiệm cũng đánh giá theo [các nồng độ quyết định lâm sàng](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7957972/). [Số liệu](bang-chung.md#kiem-chung-s01).

**Quyết định cần PXN phê duyệt.** Nên quy định khi nào phải xem lại các cặp theo vùng nồng độ và điểm quyết định lâm sàng, ai được chấp nhận khi độ dốc đảo chiều hoặc sai lệch hai nhóm trái dấu, và lưu lý do ở đâu. [Tóm tắt CLSI EP26](https://clsi.org/shop/standards/ep26/) đặt trọng tâm vào thay đổi có ý nghĩa lâm sàng giữa các lô. Không suy ra một ngưỡng R² hoặc số cặp chung bắt buộc từ tài liệu này.

**Định vị** [`app/main/domain/reagent-stats.ts:29–43,216–237`](<../../../app/main/domain/reagent-stats.ts#L29-L43>), [`app/main/ipc/reagent-handlers.ts:179–199`](<../../../app/main/ipc/reagent-handlers.ts#L179-L199>), [`app/main/ipc/instrument-event-handlers.ts:69–80`](<../../../app/main/ipc/instrument-event-handlers.ts#L69-L80>). Xem [`kiem-tra-so-sanh.jsonl`](bang-chung.md#kiem-tra-so-sanh) và [`doi-chieu-cong-thuc.jsonl`](bang-chung.md#doi-chieu-cong-thuc).

## 2. Truy xuất và vận hành

<a id="f07"></a>

### F07 · Chưa thể tái dựng các lần sửa hồ sơ so sánh từ nhật ký

Hai lần lưu các cặp số khác nhau đều có nội dung “Cập nhật số liệu Glucose”. Đổi ngưỡng Bias 3% → 6% rồi 6% → 3% đều ghi “Cập nhật Glucose”. Các dòng có thể phân biệt theo thứ tự, thời gian và người thực hiện. Riêng phần chi tiết đã kiểm tra không chứa mã hồ sơ, ngưỡng trước và sau hay cặp nào thay đổi. Nhiều hồ sơ cùng tên sẽ khó phân biệt.

**Kiểm chứng lại · Đúng, đề nghị nâng ưu tiên.** Hai lần sửa cặp số và năm lần sửa ngưỡng, đơn vị, số lô cũ chỉ để lại “Cập nhật …”. Bộ cặp số trước bị ghi đè và không còn bản lưu nào khác. Ngược lại, dòng tạo hồ sơ từ kho và dòng chốt có mã hồ sơ, dòng xác nhận độ bao phủ có cặp lô và phiên bản. Theo [tài liệu đào tạo do cơ quan công nhận Thuỵ Sĩ (SAS) đăng](https://www.sas.admin.ch/dam/sas/en/dokumente/Wie%20wird%20meine%20Stelle%20akkreditiert/Gesetzliche%20Grundlagen/ea15189_kap8.pdf.download.pdf/EA%20LC%20TTT%20ISO%2015189%20-%20Chapter%208.pdf), ISO 15189:2022 mục 8.4.2 yêu cầu truy được bản trước khi sửa và giữ cả dữ liệu gốc lẫn dữ liệu đã sửa. Chưa đối chiếu nguyên văn tiêu chuẩn. [Số liệu](bang-chung.md#kiem-chung-f07).

**Đề xuất kiểm chứng.** Dùng hai hồ sơ cùng tên, sửa một cặp và thay một ngưỡng. Người kiểm tra phải truy ngược được đúng hồ sơ, phiên bản, trường và giá trị đã đổi. Có thể dùng lịch sử phiên bản có liên kết, không nhất thiết đưa mọi cặp vào dòng nhật ký. Bằng chứng chỉ liên quan thao tác sửa trước chốt.

**Định vị** [`app/main/ipc/reagent-handlers.ts:144–148,166–170`](<../../../app/main/ipc/reagent-handlers.ts#L144-L148>). Xem bốn dòng đối chiếu trong [`kiem-tra-so-sanh.jsonl`](bang-chung.md#kiem-tra-so-sanh).

<a id="f08"></a>

### F08 · Quy tắc trùng số lô không thống nhất

Nhập lô cũ `glu-012` và lô mới `GLU-012`. Sổ sự kiện cho ghi thủ công, còn bộ kiểm tra của So sánh hoá chất báo hai lô phải khác nhau. Điều này có thể tạo sự kiện đổi lô giả nếu đơn vị coi mã không phân biệt hoa thường. Nếu nhà sản xuất phân biệt hoa thường, thẻ so sánh có thể chặn nhầm.

**Kiểm chứng lại · Đúng, thêm thẻ Kho.** Nhập kho `GL-2` rồi `gl-2` cho cùng mặt hàng tạo thành hai lô riêng. Quy ước mới cần áp dụng cho cả ba thẻ 08, 09 và 10. [Số liệu](bang-chung.md#kiem-chung-f08).

**Đề xuất kiểm chứng.** Thống nhất quy ước nhận diện với kho và nhà sản xuất. Hai thẻ cần cùng kết luận, đồng thời giữ nguyên mã in trên nhãn để truy xuất. Ca thử là sự kiện thủ công, không phải đường đã liên kết kho.

**Định vị** [`app/main/domain/instrument-events.ts:51–53`](<../../../app/main/domain/instrument-events.ts#L51-L53>), [`app/main/domain/reagent-validation.ts:67–73`](<../../../app/main/domain/reagent-validation.ts#L67-L73>). Xem [`kiem-tra-lien-ket.jsonl`](bang-chung.md#kiem-tra-lien-ket).

<a id="f09"></a>

### F09 · Hai nguồn sao lưu có thể dùng chung tiền tố tệp

Hàm tạo tiền tố lọc ký tự và cắt tên máy. `LAB_01` và `LAB01` cùng thành `qclab-tu-dong-LAB01-`. Với danh sách giả lập gồm một bản cũ của nguồn thứ hai và bảy bản mới của nguồn thứ nhất, chế độ giữ bảy bản chọn bản của nguồn thứ hai để dọn.

**Điều kiện xảy ra.** Các nguồn phải dùng chung thư mục và cùng tiền tố sau chuẩn hoá. Chưa thấy bằng chứng hệ thống thực tế đang có cấu hình đó. Lần thử đầu chỉ chạy hàm chọn tên, không xoá tệp sao lưu. Khi dùng thư mục mạng nên tách theo cơ sở dữ liệu hoặc định danh nguồn bền vững và thử giữ bản theo từng nguồn độc lập.

**Kiểm chứng lại · Đúng.** Chạy trọn bước sao lưu trên thư mục tạm, bản ngày 01/12 của `LAB_01` **bị xoá thật** khi `LAB01` sao lưu với giới hạn bảy bản. Tên có dấu cũng có thể trùng, ví dụ `MÁY-ĐO` và `MAY-O`. [Số liệu](bang-chung.md#kiem-chung-f09).

**Định vị** [`app/main/domain/auto-backup.ts:48–66`](<../../../app/main/domain/auto-backup.ts#L48-L66>), [`app/main/db/auto-backup-file.ts:67,74`](<../../../app/main/db/auto-backup-file.ts#L67>), [`app/main/index.ts:256`](<../../../app/main/index.ts#L256>). Xem mục “Sao lưu” trong [`doi-chieu-cong-thuc.jsonl`](bang-chung.md#doi-chieu-cong-thuc).

<a id="f10"></a>

### F10 · Dọn nhầm tệp sao lưu đang chép của máy khác

Phát hiện khi kiểm chứng F09. Trước khi chép, ứng dụng xoá mọi tệp `.sqlite.partial` có tên bắt đầu bằng tiền tố của máy mình. Tiền tố của `LAB` là `qclab-tu-dong-LAB-`, cũng là phần đầu của `qclab-tu-dong-LAB-1-`. Trên thư mục tạm, `LAB` sao lưu thành công nhưng tệp `.partial` của `LAB-1` biến mất. Bản đã hoàn tất của `LAB-1` còn nguyên vì bước dọn bản cũ kiểm cả phần ngày giờ phía sau tiền tố.

**Điều kiện và hệ quả.** Hai máy dùng chung thư mục, tên máy này là phần đầu của tên máy kia trước dấu gạch nối, và chạy gần cùng lúc. Giờ mặc định của mọi máy đều là 17 giờ. Theo mã nguồn, máy bị xoá tệp sẽ báo lỗi và thử lại sau 30 phút, không mất bản cũ. Mới thử với tệp giả lập, chưa chạy hai máy đồng thời.

**Tiêu chí kiểm tra lại.** Mỗi máy chỉ dọn tệp dở dang khớp trọn mẫu tên của chính mình, gồm tiền tố và ngày giờ. Thử cặp `LAB` và `LAB-1` theo cả hai chiều.

**Định vị** [`app/main/db/auto-backup-file.ts:66–69`](<../../../app/main/db/auto-backup-file.ts#L66-L69>), [`app/main/domain/auto-backup.ts:16,61–66`](<../../../app/main/domain/auto-backup.ts#L16>), [`app/main/ipc/auto-backup-handlers.ts:19,104`](<../../../app/main/ipc/auto-backup-handlers.ts#L19>). [Số liệu](bang-chung.md#kiem-chung-f09).

## 3. Đánh giá riêng 14 thẻ

**Tra cứu theo thẻ**

- [01 Tổng quan](#the-01) · [02 Nhập QC & Biểu đồ](#the-02) · [03 Phân tích Westgard](#the-03) · [04 Six Sigma & Sai số](#the-04)
- [05 Phân tích ngoại kiểm](#the-05) · [06 Khắc phục sự cố](#the-06) · [07 Báo cáo & Biểu mẫu](#the-07)
- [08 Sổ sự kiện máy](#the-08) · [09 Kho vật tư & hoá chất](#the-09) · [10 So sánh hoá chất](#the-10)
- [11 Cấu hình chung](#the-11) · [12 Người dùng](#the-12) · [13 Nhật ký hoạt động](#the-13) · [14 Cài đặt & Kết nối](#the-14)

<a id="the-01"></a>

### 01 · Tổng quan

[Giao diện của thẻ 01 →](giao-dien.md#the-01)

- **Đếm điểm và lần chạy.** Tỷ lệ đạt dùng dữ liệu 30 ngày của lô đang chạy, loại điểm huỷ, điểm cảnh báo và các điểm thuộc lần chạy bị loại khỏi số đạt. Phần tổng hợp theo máy còn phân biệt ngày, panel hoạt động và mục tiêu lưu trên từng điểm. Các ca hồi quy về hai kết nối cùng ghi, làm mới sau nhập điểm và tách CUSUM đều đạt trong [`app/tests/active-evaluation.test.mjs:60–160`](<../../../app/tests/active-evaluation.test.mjs#L60-L160>).
- **Nhắc việc.** Nhập 10, xuất 4, đặt mốc 7 cho thấy tồn 6 và nhắc so sánh. Xuất hết thì còn nhắc thiếu hàng nhưng không còn nhắc so sánh. Bảo trì hẹn 04/09, thực hiện 03/09, đến 05/09 vẫn báo quá hạn một ngày.
- **Điểm cần thống nhất.** Cả hai kết quả nhắc việc đúng theo [`docs/APP-PLAN.md:413–421`](<../../../docs/APP-PLAN.md#L413-L421>). Nếu PXN cho phép bảo trì sớm hoàn thành lịch, cần xác định cách ghép sự kiện với lịch hẹn. Nếu xuất hết từ kho sang máy, việc hết nhắc chưa chứng minh đã so sánh. Xem [`app/main/ipc/shift-reminders.ts:21–65,78–97`](<../../../app/main/ipc/shift-reminders.ts#L21-L65>).

<a id="the-02"></a>

### 02 · Nhập QC & Biểu đồ

[Giao diện của thẻ 02 →](giao-dien.md#the-02)

- **Công thức.** Z = (x − Mean đích) / SD đích. Bộ 98, 100, 102 cho Mean 100, SD mẫu 2 với mẫu số n−1 và CV 2%. CV sử dụng trị tuyệt đối của Mean. F05 là ngoại lệ quan trọng ở mẫu số bằng 0.
- **Tái tính khi nhập bù.** 06/10 mức 1 là 105 với đích 100 và SD 2, mức 2 đúng đích 200. Nhập bù 105 vào 05/10 bị từ chối khi thiếu lý do, giữ nguyên 8 điểm. Sau khi ghi lý do, tổng thành 9, ngày 06/10 đổi từ cảnh báo 1-2s sang loại do 2-2s. Báo cáo tháng cũng loại mức 2 của cùng lần chạy.
- **Kiểm soát lịch sử.** Kiểm thử N27–N28 cho thấy các thao tác huỷ và nhập lùi có thể làm thay đổi kỳ khoá được kiểm soát. Đã thử ghi sau khoá và nhận `period-locked`. Xem [`app/tests/retro-run-conclusion.test.mjs`](<../../../app/tests/retro-run-conclusion.test.mjs>) và [`kiem-tra-nhap-bu.jsonl`](bang-chung.md#kiem-tra-nhap-bu).

<a id="the-03"></a>

### 03 · Phân tích Westgard

[Giao diện của thẻ 03 →](giao-dien.md#the-03)

- **Biên đơn.** Thử hai phía ở 2, 2,1, 3 và 3,1 SD. Theo phép so sánh nghiêm ngặt của app khi xét điểm đơn, đúng 2 chưa kích hoạt 1-2s, đúng 3 có cảnh báo 1-2s và trên 3 mới bị loại do 1-3s.
- **Chuỗi.** Thử thiếu một, vừa đủ và thừa một điểm ở cả hai chiều cho 2-2s, 3-1s, 4-1s, 6x, 8x, 9x, 10x, 12x, 7T và 2of3-2s. Với +2,3 SD và −2,2 SD ở hai mức, R4s chỉ kích hoạt khi cùng lần chạy. Phù hợp nguyên tắc [Westgard về quy tắc đa luật](https://www.westgard.com/lessons/westgard-rules/westgard-rules/mltirule.html). Kích hoạt luật nào còn phụ thuộc cấu hình PXN.
- **CUSUM.** Với k = 0,5 và h = 4, đối chiếu 11 bước theo C⁺ = max(0, C⁺ trước + z − k) và C⁻ = min(0, C⁻ trước + z + k). Cả hai phía khớp. Xem [NIST về CUSUM](https://www.itl.nist.gov/div898/handbook/pmc/section3/pmc323.htm) và [`app/main/domain/westgard-engine.ts:52,324–326,521`](<../../../app/main/domain/westgard-engine.ts#L52>).
- Chưa phát hiện sai khác trong các luật đã thử. Không dùng kết quả này để suy ra mọi tổ hợp nhiều mức, qua lô hoặc sau đổi luật đều đúng.

<a id="the-04"></a>

### 04 · Six Sigma & Sai số

[Giao diện của thẻ 04 →](giao-dien.md#the-04)

- **Đối chứng.** Sigma = (TEa − |Bias|) / CV. Với TEa 10%, Bias ±2%, CV 2%, cả hai chiều đều cho 4σ. QGI = |Bias| / (1,5 × CV) = 0,6667. QGI tại 0,8 và 1,2 được mã nguồn xếp vào nhóm cần xem cả hai thành phần. DPMO theo mô hình một phía dịch 1,5σ của app xấp xỉ 6.209,67 tại 4σ. Đây là ước tính mô hình. Xem [Westgard về Sigma](https://www.westgard.com/lessons/westgard-rules/westgard-rules/lesson74.html) và [`app/main/domain/sigma-metrics.ts:13,98,134`](<../../../app/main/domain/sigma-metrics.ts#L13>).
- **Bias và MU.** RMS của −2% và +2% bằng 2%, dù Bias trung bình bằng 0. Với CV 2%, Bias 1%, u(Cref) 0,5%, u(cal) 1% và k = 2, U = 5%. Khi bật nhánh Bias mà thiếu u(Cref), không kết luận U trong TEa. Cần xem trạng thái đủ thành phần cùng giá trị.
- **Liên kết.** Dưới 20 điểm chưa đủ, 20–29 điểm tạm thời, từ 30 trở lên mới có thể đủ nếu không có vấn đề khác. Nhóm có lần chạy bị loại chưa xử lý vẫn giữ điểm trong CV mô tả và đánh dấu mất kiểm soát. Khi chọn CV nhập tay không sinh thiết kế QC. Vấn đề tập trung tại F02, F04, F05 và F06.

<a id="the-05"></a>

### 05 · Phân tích ngoại kiểm

[Giao diện của thẻ 05 →](giao-dien.md#the-05)

- **Công thức.** Khi tự tính, z = (kết quả PXN − giá trị ấn định) / SD đánh giá. Bias trên ca Glucose = (5,2 − 5) / 5 × 100 = 4%. Cần phân biệt điểm nhà cung cấp, điểm tự tính và đánh giá theo TEa. Ba thông tin trả lời ba câu hỏi khác nhau.
- **Biên.** Mặc định |z| ≤ 2 đạt, 2 < |z| < 3 cảnh báo và |z| ≥ 3 không đạt. So sánh với [hướng dẫn của Eurachem về ngoại kiểm](https://www.eurachem.org/images/stories/leaflets/pt/pt_perf_assmnt/PT_Understand_Evaluation_V1_EN.pdf#page=2). App làm tròn z đến hai chữ số trước khi phân loại. 2,004 được coi là 2,00 và đạt, 2,005 thành 2,01 và cảnh báo, 2,995 thành 3,00 và bị loại. Đây là quy ước có chủ đích tại [`app/main/domain/eqa/evaluation.ts:59–65`](<../../../app/main/domain/eqa/evaluation.ts#L59-L65>). Nên đối chiếu quy tắc làm tròn của từng chương trình.
- **Liên kết.** Nguồn Bias hiện hành đã phản ánh đúng báo cáo thay thế và loại mẫu sau khi xác định nguyên nhân hành chính. Khoảng trống ở kỳ Sigma đã lưu được mô tả trong F04. F02 là bất nhất về đơn vị. Chưa thẩm định độ chính xác nhận dạng mọi mẫu PDF của các nhà cung cấp.

<a id="the-06"></a>

### 06 · Khắc phục sự cố

[Giao diện của thẻ 06 →](giao-dien.md#the-06)

- **Đối chứng định lượng.** Với TEa 10, Bias ổn định 1, Bias sự cố 5, SD 2, độ phân tán 2, các công thức cho ΔSEcrit = (10−1)/2−1,65 = 2,85, ΔREcrit = 9/(1,65×2) = 2,7273, SEobs = |5−1|/2 = 2 và REobs = 2/2 = 1. Đối chiếu [`app/tests/nce-domain-technical.test.mjs`](<../../../app/tests/nce-domain-technical.test.mjs>).
- App lấy lớn nhất trong ba biểu thức sai số để phát tín hiệu. Khi Bias ổn định 1, Bias sự cố 4, SD 2, độ phân tán 3, các vế lần lượt là 8,95, 7,30 và 5,95 nên kết quả 8,95. Cách chọn này thuộc SOP triển khai trong mã. Đúng công thức không bảo đảm đúng dữ liệu nền, xem F01.
- **Quy trình.** Đã kiểm tra từ điểm IQC bị loại đến hồ sơ và ghi đánh giá, cùng luồng nguồn NCE ngoại kiểm đến Bias. Đánh giá ảnh hưởng bệnh nhân, QC xác minh và cho hoạt động lại là các bước riêng. Báo cáo không kết luận có việc tự động trả kết quả sai.

<a id="the-07"></a>

### 07 · Báo cáo & Biểu mẫu

[Giao diện của thẻ 07 →](giao-dien.md#the-07)

- Thống kê tháng nhóm theo xét nghiệm, mức và lô. Mean, SD, CV dùng điểm chấp nhận. Dịch chuyển theo SD = (Mean quan sát − Mean đích) / SD đích. Bias% = 100 × (Mean quan sát − Mean đích) / |Mean đích|. Khi đích thay đổi, mã dùng đích gần nhất có dữ liệu và đặt cờ thay đổi.
- Trong ca nhập bù, mức 1 có 2 điểm, chấp nhận 1 và loại 1. Mức 2 có 1 điểm bị loại cùng lần chạy nên Mean trống. Kết quả khớp. Điểm cảnh báo đơn lẻ trước khi nhập bù vẫn được đưa vào thống kê tháng.
- **Rủi ro đã chứng minh.** Cơ chế kiểm tra phiên bản và khoá tháng bảo vệ dữ liệu sau ký, nhưng vẫn ký được biên bản có CV vô nghĩa ở F05. Với báo cáo in riêng của Sigma, xem F06. Chưa kiểm toàn bộ bố cục và giá trị sau xuất từng loại Excel.

<a id="the-08"></a>

### 08 · Sổ sự kiện máy

[Giao diện của thẻ 08 →](giao-dien.md#the-08)

- Bước ghi có liên kết kho kiểm tra hồ sơ mới nhất, kết quả sàng lọc, cặp lô, ngày thực hiện, quyền và lý do nếu miễn khi chưa có hồ sơ. Bước sửa giữ mã lô và căn cứ đã gắn. Đường chọn phạm vi máy, xét nghiệm còn rủi ro F03. Đường ghi tay có bất nhất F08.
- Sự kiện bảo trì và ngày nhắc là hai dữ liệu riêng. Hoàn thành sớm chưa thay lịch. Tên lô gõ tay giống nhau không đủ chứng minh đã gắn đúng mã lô kho.

<a id="the-09"></a>

### 09 · Kho vật tư & hoá chất

[Giao diện của thẻ 09 →](giao-dien.md#the-09)

- **Sổ kho.** Nhập 10 hộp lô A, xuất 4, gửi lại đúng yêu cầu nhận cùng mã phiếu. Tổng vẫn chỉ có hai phiếu nhập và xuất, tồn 6. Yêu cầu xuất tiếp 7 bị từ chối. Số 6000 trong bằng chứng là giá trị nội bộ theo một phần nghìn đơn vị.
- **Liên thẻ.** Nhắc tồn tính lượng còn dùng được theo mặt hàng. Nhắc so sánh phụ thuộc mã lô, xuất sử dụng, tồn khả dụng, hồ sơ và miễn. Ghi lựa chọn không yêu cầu ở kho không tự tạo căn cứ miễn cho Sổ sự kiện. Xem [`docs/APP-PLAN.md:687–699`](<../../../docs/APP-PLAN.md#L687-L699>) và [`kiem-tra-kho.jsonl`](bang-chung.md#kiem-tra-kho).
- **Kiểm soát công việc.** Nếu thường xuất hết lô ngay khi mở hộp, nên theo dõi thêm danh sách đã xuất chưa xác nhận sử dụng trên máy. Ca xuất hết cho thấy danh sách nhắc ca không bao quát nhóm này. Không thấy lỗi trừ tồn kép trong ca thử. Hai mã lô chỉ khác hoa thường được tính là hai lô, xem F08.

<a id="the-10"></a>

### 10 · So sánh hoá chất

[Giao diện của thẻ 10 →](giao-dien.md#the-10)

- **Bias** = 100 × |Σmới − Σcũ| / |Σcũ|. Thử các độ lệch 2,9999%, 3% và 3,0001% với giới hạn 3%. Chỉ trường hợp đầu đạt, đúng dấu nhỏ hơn nghiêm ngặt.
- **Thống kê cặp.** d = cũ − mới, t = trung bình d / (SD mẫu của d / √n). Với 19 bậc tự do, ngưỡng hai phía 5% là 2,093024 và phép tính ngược cho p ≈ 0,05. Xem [NIST về kiểm định t bắt cặp](https://www.itl.nist.gov/div898/handbook/prc/section3/prc311.htm). Hồi quy OLS và Passing–Bablok trên đường y = 2x + 1 đều cho độ dốc 2. OLS cho hệ số chặn 1 và R² = 1. Chưa suy rộng phép thử đường thẳng sang dữ liệu có ngoại lệ hoặc nhiều giá trị trùng.
- **Kết luận.** Sửa dữ liệu từng cặp đặt lại xác nhận độ bao phủ. Chốt là lưu kết quả, kể cả không đạt. Ghi sự kiện theo đường đã liên kết đòi hỏi đạt sàng lọc. S01 cho thấy hạn chế tiêu chí, F03 và F07 cho thấy thiếu bằng chứng về phạm vi và lịch sử.

<a id="the-11"></a>

### 11 · Cấu hình chung

[Giao diện của thẻ 11 →](giao-dien.md#the-11)

- **TEa vận hành.** Khi đã chọn nguồn rõ ràng, hàm phân giải dùng nguồn đó. Cấu hình cũ ưu tiên hồ sơ PXN theo mức hoặc chung rồi mới xét nguồn Sigma cũ khi phù hợp. Không nên suy ra hai thẻ phải bằng nhau nếu khác nguồn, mức QC hay nồng độ. F02 đã giữ nguyên các điều kiện đó.
- **Chạy song song.** Đã thử hàm đếm 10 kết quả trên 10 ngày, kết quả đủ. Cùng 10 kết quả dồn một ngày thì thiếu. Một điểm thuộc lần chạy bị loại làm nhóm chỉ còn 9 kết quả trong 9 ngày. Mốc này khác điều kiện lập dải chính thức và điều kiện thiết kế Sigma. Xem [`app/main/domain/parallel-acceptance.ts:5–23`](<../../../app/main/domain/parallel-acceptance.ts#L5-L23>) và [`kiem-tra-tea-db.jsonl`](bang-chung.md#kiem-tra-tea-db).
- **Giới hạn.** Đối chiếu chuyên sâu tiêu chí kết hợp ở Glucose, kiểm chứng lại thử thêm creatinin, urê, bilirubin toàn phần và calci theo mg/dL. Chưa xác minh tất cả dòng danh mục, mọi phương pháp, phiên bản EFLM/Ricos và bảng TEa riêng của PXN.

<a id="the-12"></a>

### 12 · Người dùng

[Giao diện của thẻ 12 →](giao-dien.md#the-12)

- Giao một hồ sơ NCE và một hành động khắc phục cho kỹ thuật viên. Xoá tài khoản bị chặn bằng `pending-assignments`. Trong hai lần thử riêng, khoá tài khoản hoặc giới hạn quyền chỉ còn thẻ nhập QC vẫn thực hiện được và cả hai phân công còn gắn với người cũ.
- **Đánh giá.** Có cảnh báo và chủ đích hỗ trợ người khác ghi thay. Hệ thống vẫn cần cho phép khoá tài khoản ngay khi cần. Rủi ro vận hành là việc chưa bàn giao bị bỏ sót. Nên có người tiếp nhận rõ ràng và kiểm tra danh sách việc sau mỗi lần khoá.
- Xem [`app/main/ipc/auth-handlers.ts:274–301,456`](<../../../app/main/ipc/auth-handlers.ts#L274-L301>), [`app/tests/users-review-december.test.mjs:42,91–102`](<../../../app/tests/users-review-december.test.mjs#L42>) và [`kiem-tra-phan-cong.jsonl`](bang-chung.md#kiem-tra-phan-cong). Phạm vi là luồng quản trị thông thường.

<a id="the-13"></a>

### 13 · Nhật ký hoạt động

[Giao diện của thẻ 13 →](giao-dien.md#the-13)

- Kiểm thử nhập bù xác nhận nhật ký có lý do và lần chạy đổi kết luận. Cập nhật tài khoản có thông tin quyền thay đổi. Riêng sửa số liệu và mục tiêu so sánh hoá chất thiếu mức chi tiết tương đương, xem F07.
- Khi rà sự cố, nên lần theo mã hồ sơ, mã lô, người thực hiện và phiên bản dữ liệu. Một bản ghi “đã cập nhật” không đủ trả lời người đó đã thay đổi căn cứ kết luận như thế nào.

<a id="the-14"></a>

### 14 · Cài đặt & Kết nối

[Giao diện của thẻ 14 →](giao-dien.md#the-14)

- Kiểm tra mốc tồn tối thiểu, lịch bảo trì, phản ánh lên Tổng quan, quy tắc chọn tên sao lưu và dọn bản cũ. Hai tình huống cần lưu ý là bảo trì trước ngày hẹn và dùng chung thư mục dự phòng, xem F09 và F10.
- Các ca hồi quy dự án có chạy cùng bộ kiểm thử. Chưa đánh giá phục hồi trọn hệ thống từ bản sao thật, mất mạng khi nhiều máy ghi, hoạt động theo giờ thực khi máy ngủ hoặc thay ổ mạng. Không dùng kết quả này làm xác nhận khả năng phục hồi thảm hoạ.

## 4. Cách đọc chênh lệch dữ liệu giữa các thẻ

| Dữ liệu được so | Khác nhau hợp lệ khi nào | Khi nào phải điều tra |
|---|---|---|
| Tỷ lệ đạt Tổng quan và điểm chấp nhận của báo cáo tháng | Tổng quan không tính cảnh báo vào số đạt. Cảnh báo đơn lẻ có thể vẫn được chấp nhận trong tháng | Một mức của cùng lần chạy bị loại vẫn được tính vào thống kê chấp nhận |
| CV tháng và CV theo lô của Sigma | Tháng chỉ lấy điểm được chấp nhận trong tháng. Nhóm lô có thể lấy cả phần trước kỳ và còn điểm chưa xử lý | Cùng tập dữ liệu mà kết quả khác, CV vẫn hiện khi Mean bằng 0 hoặc còn điểm mất kiểm soát mà nhóm đã đủ điều kiện |
| Bias ngoại kiểm hiện tại và Bias đã lưu trong kỳ Sigma | Nguồn đã được thay, loại bởi NCE hoặc kỳ giữ ảnh chụp cũ | Gợi ý cũ tiếp tục được sử dụng mà không cảnh báo nguồn đã đổi |
| TEa giữa Cấu hình, Ngoại kiểm và Sigma | Khác nguồn, mức hoặc nồng độ quy đổi tiêu chí tuyệt đối | Cùng nguồn và cùng nồng độ nhưng thẻ chỉ dùng phần trăm còn thẻ khác bỏ trống |
| Kho, so sánh và đổi lô | Xuất kho, chốt hồ sơ, đạt sàng lọc và ghi nhận đổi lô là bốn trạng thái riêng | Gắn đúng lô nhưng sai máy hoặc sai xét nghiệm, hay thiếu bằng chứng cho một phạm vi mở rộng |

## 5. Thứ tự rà soát hồ sơ hiện có

1. **Phụ trách chất lượng** lọc hồ sơ IQC có SD nền quan sát sát 0 và các chuỗi hằng. Đối chiếu lại tín hiệu với SD đích, ưu tiên trường hợp đã có quyết định liên quan.
2. **Phụ trách xét nghiệm** kiểm tra các cấu hình CLIA có thành phần tuyệt đối và đơn vị khác danh mục, bắt đầu với Glucose mg/dL dưới 75, tiếp theo là creatinin, urê và bilirubin toàn phần dùng mg/dL. Đối chiếu những kỳ Sigma còn được dùng sau thay báo cáo hoặc thay nguyên nhân NCE ngoại kiểm.
3. **Phụ trách máy và kho** đối chiếu từng hồ sơ đổi lô với đúng máy, xét nghiệm và chênh lệch từng cặp theo vùng nồng độ. Xác định phạm vi chấp nhận dùng chung bằng chứng theo SOP.
4. **Người ký biên bản** xem các CV bất thường khi Mean sát 0 và dòng U hiển thị bằng TEa nhưng được đánh dấu vượt. Nếu cần đính chính, giữ bản đã ký để truy xuất.
5. **Quản trị viên** kiểm tra phân công tồn sau khoá tài khoản, nguồn sao lưu trong từng thư mục dùng chung và khả năng dựng lại lịch sử sửa hồ sơ hoá chất.

Đây là danh sách đề xuất để PXN kiểm tra dữ liệu thật. Đợt rà soát chỉ ghi dữ liệu thử trên SQLite tạm. Hồ sơ vận hành, quy tắc, cấu hình và mã nguồn của ứng dụng được giữ nguyên.

## 6. Thứ tự sửa ứng dụng đề xuất

1. **F01, F05 và F06.** Lỗi tính toán rõ ràng, phạm vi sửa hẹp, không cần thêm quyết định nghiệp vụ.
2. **F07 và F04.** Giữ bản trước khi sửa hồ sơ so sánh, thêm cờ báo nguồn ngoại kiểm đã đổi.
3. **F02.** Quy đổi đơn vị có kiểm soát, phân biệt urê với BUN. Khi chưa quy đổi được thì báo chưa đánh giá được thay vì dùng riêng vế phần trăm.
4. **F03, F08, F09 và F10.** F03 cần bổ sung dữ liệu phạm vi, F08 cần thống nhất quy ước mã lô trước khi sửa.
5. **S01.** Chờ PXN phê duyệt tiêu chí trong SOP.
