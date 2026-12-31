# QC Lab 1.2.2 · Kế hoạch khắc phục nghiệp vụ và giao diện 14 thẻ

**Trạng thái** · N1–N3 (F01–F10) đã sửa mã ngày 30/12/2026, chờ PXN nghiệm thu. Đã chạy [năm luồng nghiệp vụ](#ket-qua-nam-luong) trên dữ liệu thử. F11 phát hiện ở luồng 4 đã sửa ngày 31/12/2026, cả năm luồng đạt. S01 và Q1–Q5 đã có [quyết định theo chuẩn](#quyet-dinh-n4) ngày 31/12/2026, chờ PXN đối chiếu SOP và ký. N4.1 (S01), N4.3 (lô xuất hết), N4.6 (lưu luật chung một lần) và N4.7 (hồ sơ trùng, lọc nhật ký) đã sửa mã ngày 31/12/2026. G1 đã có phần Kho (GD09) và bộ chọn xét nghiệm của So sánh (GD10) ở commit `863d3140`, các phần còn lại của G1–G3 chưa làm. Mốc đối chiếu trước sửa là `77ec9f58`. Xem [kết quả triển khai](#ket-qua-n1-n3).

[Báo cáo nghiệp vụ](nghiep-vu.md) · [Báo cáo giao diện](giao-dien.md) · [Bằng chứng kiểm thử](bang-chung.md) · [Mục lục tài liệu](../../README.md)

Kế hoạch dùng [mức ưu tiên sau kiểm chứng](nghiep-vu.md) và [bằng chứng bổ sung](bang-chung.md#kiem-chung-lai). Có **10 phát hiện F01–F10, một quyết định SOP S01 và 14 thẻ giao diện**. P1 cần kiểm tra thủ công trước khi dựa vào kết quả trong tình huống bị ảnh hưởng. P2 cần xử lý để tránh nhầm lẫn hoặc mất dấu vết. Thứ tự dưới đây xét cả phụ thuộc giữa các phần.

**Bắt đầu với F01.** Ca đã ghi vào SQLite cho thấy tín hiệu kỹ thuật NCE có thể đảo chiều. Sau đó xử lý các phép tính dùng chung, tính hiệu lực của nguồn Bias và liên kết đổi lô. Hoàn tất nghiệm thu nghiệp vụ rồi mới thay đổi bố cục và trải nghiệm của 14 thẻ.

## Lộ trình đề xuất

| Đợt | Công việc theo thứ tự | Điều kiện hoàn tất |
|---|---|---|
| [N0](#n0) | Lập bộ ca đối chứng, xác định hồ sơ có nguy cơ và chốt các quy ước cần thiết | Có dữ liệu thử, đáp án, người xem xét và cách bảo vệ hồ sơ cũ |
| [N1](#n1) | [F01](#f01) → [F05](#f05) → [F06](#f06). SD nền NCE, Mean và CV, biên U so với TEa | Đúng từ phép tính đến quyết định lưu, biên bản và mẫu in |
| [N2](#n2) | [F07](#f07) → [F04](#f04) → [F02](#f02). Lưu phiên bản, hiệu lực của Bias ngoại kiểm, TEa theo đơn vị | Tái dựng được các lần sửa. Cùng điều kiện cho cùng TEa. Không đề xuất thiết kế QC từ nguồn đã mất hiệu lực |
| [N3](#n3) | [F08](#f08) → [F03](#f03) → [F09](#f09) → [F10](#f10). Mã lô, phạm vi máy và tách nguồn sao lưu | Chỉ đổi lô đúng phạm vi. Không dọn nhầm bản hoàn chỉnh hay tệp đang chép |
| [N4](#n4) | [S01](#s01) và các quy ước liên thẻ còn lại. Chuẩn bị thao tác lưu luật an toàn | Có quyết định theo SOP về sàng lọc, kiểm tra nhắc việc, phân công và ghi cấu hình |
| [Giai đoạn kiểm chứng nghiệp vụ](#duyet-nv) | Chạy lại ca lỗi, ca đúng, nâng cấp, phục hồi, đối chiếu lịch sử | Có biên bản kết quả và quyết định cho mọi mục nghiệp vụ trước khi bắt đầu G1 |
| [G1](#g1) | Kho → Westgard → Ngoại kiểm → So sánh → Khắc phục sự cố | Giảm nguy cơ đọc sai số, ghi nhầm luật, ký nhầm phạm vi và tạo hồ sơ trùng |
| [G2](#g2) | Sổ sự kiện → Sigma → Báo cáo → Nhập QC → Tổng quan | Người dùng thấy đúng căn cứ và theo được kết luận từ đầu đến cuối |
| [G3](#g3) | Cấu hình → Người dùng → Nhật ký → Cài đặt | Rõ phạm vi quyền, thao tác quản trị và lịch sử |
| [Nghiệm thu cuối](#nghiem-thu) | Kiểm tra cả hai giai đoạn trên cùng bản dựng | Có bằng chứng theo thẻ, kiểm thử hồi quy, phương án phát hành và quay lui |

**Phạm vi hai giai đoạn.** Trong N1–N4, chỉ bổ sung các trường, trạng thái, cảnh báo hoặc chặn thao tác cần thiết để thực thi đúng nghiệp vụ và thể hiện kết quả trên bản in. G1–G3 mới tổ chức lại màn hình. Nếu phát hiện nhu cầu thay đổi cách tính, cách ghi hoặc phân quyền khi làm giao diện, đưa yêu cầu về mục nghiệp vụ tương ứng và kiểm tra lại trước khi tiếp tục.

**Thứ tự khi có vướng mắc.** Nếu Q1 đã có căn cứ và PXN dùng mg/dL, đưa F02 lên đầu N2. Nếu nhiều máy đang ghi chung thư mục, ưu tiên F09 và F10 trước F08 trong N3. Không cần chờ phê duyệt S01 để làm các sửa đổi tính toán độc lập.

**Trách nhiệm đề xuất.** Người phát triển phụ trách mã nguồn và kiểm thử tự động. Người kiểm thử độc lập đối chiếu đáp án, dữ liệu lưu, bản in và giao diện. Phụ trách chất lượng PXN duyệt quy tắc chuyên môn và xử lý hồ sơ cũ. Phụ trách máy, kho và quản trị hệ thống xác nhận phạm vi sử dụng, bàn giao và phục hồi. Chưa gán cá nhân hoặc ấn định ngày phát hành.

<a id="n0"></a>

## N0 · Chuẩn bị và bảo vệ dữ liệu

- [ ] **N0.1 · Cố định đường cơ sở.** Ghi phiên bản, cấu hình luật, số mức, đơn vị, nguồn TEa, vai trò, múi giờ và dữ liệu từng ca. Dùng SQLite tạm và dữ liệu mô phỏng, tách khỏi dữ liệu vận hành. Lưu lại kết quả trước sửa. Mốc 1.579 kiểm thử đã bao gồm bộ thẩm định 71 ca với 947 phép kiểm. [129 phép đối chiếu](bang-chung.md#doi-chieu-chi-tiet) là tập riêng. Không cộng dồn để báo tỷ lệ bao phủ.
- [ ] **N0.2 · Viết ca hồi quy trước từng thay đổi.** Dựng lại phản ví dụ từ phụ lục bằng dữ liệu đầu vào và hàm ghi thật. Ghi rõ kết quả mong đợi độc lập với hàm đang kiểm. Chứng minh ca bắt được lỗi trên bản gốc, kèm một ca hợp lệ phải tiếp tục qua. Đối với S01 và các quy ước đang đúng thiết kế, giữ phép thử hành vi cũ để so sánh với quyết định mới.
- [ ] **N0.3 · Đánh giá ảnh hưởng theo chế độ chỉ đọc.** Trên bản sao được phép sử dụng, lập danh sách theo mã hồ sơ, máy, xét nghiệm, mức, lô, kỳ, lý do nghi ngờ và trạng thái ký hoặc khoá. Tách mục cần rà lại khỏi lỗi đã xác nhận. Chưa có số liệu về hồ sơ thật bị ảnh hưởng.
- [ ] **N0.4 · Giữ lịch sử.** Không tự sửa quyết định NCE, báo cáo EQA, kỳ Sigma đã lưu, bản ký QC tháng, sự kiện máy và nhật ký cũ. Nếu cần đính chính, lưu căn cứ mới có liên kết với bản gốc theo quy trình của PXN. Không tự mở khoá kỳ, huỷ điểm, ký lại hay chuyển việc.
- [ ] **N0.5 · Bảo vệ bản sao trước nâng cấp.** Kiểm tra bản sao phục hồi được trong thư mục thử riêng. Nếu nhiều máy đang dùng chung thư mục sao lưu, tách thư mục theo nguồn trước khi thử dọn. Việc này giảm rủi ro F09 và F10 ngay trong lúc chờ sửa.

### Các quyết định cần ghi nhận

| Mã | Người xem xét và vấn đề cần chốt | Đề xuất trong lúc chờ | Phụ thuộc |
|---|---|---|---|
| Q1 | Phụ trách chất lượng và xét nghiệm xác nhận cặp đơn vị, hệ số, nguồn, phiên bản và điều kiện áp dụng tiêu chí TEa kết hợp | Thiếu căn cứ quy đổi thì trả chưa xác định và lý do. Không tự lấy riêng vế phần trăm | F02 |
| Q2 | Phụ trách kho và máy xác nhận quy ước hoa thường, khoảng trắng, mã in trên nhãn và hoá chất dùng chung cho nhiều máy | Chỉ gợi ý bản ghi có khả năng trùng. Giữ mã gốc và không suy phạm vi từ tên | F08, F03 |
| Q3 | Phụ trách chất lượng và máy quy định vùng nồng độ, mức lệch cần xem xét, bằng chứng, thẩm quyền và ngoại lệ khi sàng lọc lô | Duy trì kết luận sàng lọc hiện hành, yêu cầu đối chiếu từng cặp trước khi quyết định dùng lô. Chưa áp ngưỡng mới | S01 |
| Q4 | Người phụ trách vận hành quyết định cách tất toán bảo trì sớm, theo dõi lô xuất hết và bàn giao việc của tài khoản bị khoá | Giữ quy tắc hiện hành và theo dõi ngoại lệ bằng danh sách riêng | N4.2–N4.4 |
| Q5 | Phụ trách ngoại kiểm kiểm tra quy tắc làm tròn theo chương trình cung cấp và cách xử lý mẫu đính chính | Giữ quy ước hiện tại, tách điểm chính thức khỏi điểm tự tính và TEa | N4.5, GD05 |

Quyết định ngày 31/12/2026 cho từng mã nằm ở [mục N4](#quyet-dinh-n4).

Mỗi quyết định ghi người duyệt, ngày, phiên bản SOP, phạm vi áp dụng và ca nghiệm thu. Có thể tiếp tục các hạng mục độc lập trong lúc chờ. Nếu giữ hành vi cũ, ghi rõ rủi ro còn lại và biện pháp kiểm soát. Không đánh dấu mục đang chờ là đã khắc phục.

### Quy ước chung khi triển khai

- Đọc [kế hoạch ứng dụng](../../APP-PLAN.md), [tài liệu nghiệp vụ tương ứng](../../README.md#nghiệp-vụ) và kiểm thử đang có trước khi thay đổi. Các đường dẫn rút gọn dưới đây tính từ `app/main/`, `app/renderer/pages/` hoặc `app/tests/` theo ngữ cảnh.
- Tiến trình chính tính hoặc xác thực kết luận. Dùng cùng kết quả cho Electron, máy trạm LAN, bản xem trước và bản in. Chỉ khai báo kiểu IPC trong `app/shared/qc-api.d.ts`. Giữ `snake_case` cho dòng SQLite và `camelCase` cho dữ liệu nháp.
- Với thao tác ghi, kiểm tra quyền, kiểm tra dữ liệu thuần, mở giao dịch, đối chiếu phiên bản và căn cứ ngay khi ghi, cập nhật dữ liệu và ghi nhật ký cùng giao dịch, thông báo thay đổi sau khi thành công. Khi thất bại, không để lại dữ liệu ghi một phần. Bảo toàn nháp khi hai người cùng sửa.
- Nếu đổi lược đồ, kiểm tra tạo mới, nâng cấp, mở lại, sao lưu và phục hồi cả dữ liệu cũ lẫn mới. Cập nhật các đường đọc, xuất, đồng bộ và bộ nhớ đệm liên quan. Không tạo mặc định lịch sử mà không có bằng chứng.

<a id="n1"></a>

## N1 · Sửa các phép tính có thể làm đổi kết luận

<a id="f01"></a>

### F01 · SD nền NCE và tín hiệu kỹ thuật · P1 có điều kiện

[Phát hiện](nghiep-vu.md#f01) · [Quyết định đã lưu](bang-chung.md#kiem-tra-nce-luu) · [Quy trình NCE](<../../Nghiệp vụ/NCE-REDESIGN-2026-10-12.md>)

1. Rà `domain/nce/technical-prefill.ts`, `technical-assessment.ts`, `db/nce-evaluation.ts` và `ipc/nce-handlers.ts`. Xác nhận đúng 20 điểm nền được chấp nhận, cùng mức và lô. Giữ riêng độ phân tán sự cố.
2. Dùng phép tính SD mẫu ổn định cho chuỗi Bias. Tái sử dụng `domain/stable-stats.ts` sau khi kiểm chứng. Khi nền hằng, SD quan sát bằng 0 thì dùng SD đích quy sang % theo quy tắc hiện có. Nếu thiếu đích hợp lệ, giữ trạng thái thiếu và lý do. Không cắt mọi SD nhỏ bằng một ngưỡng cố định.
3. Kiểm tra đồng thời chọn mức nghi ngờ, giá trị điền sẵn, nguồn SD, sai số tổng, tín hiệu và bản ghi quyết định. Với nháp đã mất căn cứ, yêu cầu đối chiếu lại. Giữ nguyên bước đánh giá ảnh hưởng bệnh nhân, xác minh và cho hoạt động trở lại.
4. Rà hồ sơ cũ có SD quan sát sát 0, đặc biệt khi 20 điểm trùng nhau. Ưu tiên hồ sơ có khả năng đổi tín hiệu. Đưa danh sách chênh lệch cho người phụ trách xem xét.

**Nghiệm thu.** Trên bộ thử tắt riêng 10x như ca gốc, Mean đích 82, SD 2, nền 20 × 82,1, sự cố 88 và 88, TEa 10%. Phải nhận SD dự phòng 2,439024%, sai số tổng 11,341463%, lưu và mở lại đúng `exceeds_threshold`. Thử thêm 19 và 20 điểm, nền có biến thiên nhỏ thật, nền thiếu đích, một điểm sự cố, và trường hợp tín hiệu dưới ngưỡng hợp lệ. Chạy lại [ba chế độ 10x](bang-chung.md#kiem-chung-f01). Chế độ mặc định hai mức đã loại chuỗi nên vẫn phải chặn khi thiếu nền. Chế độ chỉ cảnh báo phải tính SD đúng và vẫn yêu cầu kết luận Mean/SD. Lặp kiểm tra trên 94 chuỗi hằng đã khảo sát, yêu cầu không còn SD dương giả. Không thay luật mặc định của app.

**Hồi quy** · `nce-technical-prefill.test.mjs`, `nce-domain-technical.test.mjs`, `nce-final-technical.test.mjs`, `nce-final-release.test.mjs`.

<a id="f05"></a>

### F05 · Mean bằng 0 và CV không xác định · P1 có điều kiện

[Phát hiện](nghiep-vu.md#f05) · [Nhóm 30 điểm](bang-chung.md#kiem-tra-qc-30) · [Kết quả Sigma](bang-chung.md#kiem-tra-qc-30-sigma)

1. Sau F01, kiểm tra mọi nơi dùng `sampleMoments`, đặc biệt `domain/observed-stats.ts`, `sigma-cohort.ts` và `monthly-review.ts`. Tách điều kiện tính CV khỏi điều kiện tính Mean và SD. Thống nhất cách nhận biết tổng bằng 0 tại độ chính xác đầu vào. Không coi mọi Mean hiển thị 0,00 là số 0.
2. Dùng một quy tắc cho thống kê IQC, nhóm theo lô và báo cáo. Trả CV trống kèm lý do nếu mẫu số không hợp lệ. Giữ Mean, SD và số điểm. Ngăn nhóm này sinh Sigma, DPMO và thiết kế QC. Giữ các mức khác có đủ dữ liệu.
3. Kiểm tra xem trước, ký, mở bản đã ký, khoá kỳ và in. Không cho ký bản chứa giá trị CV giả. Nếu biểu mẫu cho phép thiếu CV có lý do, vẫn cho hoàn tất đúng quy trình. Đối chiếu bản cũ theo ảnh chụp lúc ký.

**Nghiệm thu.** Sáu hoán vị của 0,1, 0,2, −0,3 và bộ ba lặp 10 lần đều có Mean bằng 0 theo dữ liệu đầu vào, CV không xác định, không có gợi ý từ nhóm đó. Bộ ba có SD mẫu khoảng 0,264575. Kiểm tra thêm Mean dương rất nhỏ, Mean âm khác 0, một điểm, chuỗi hằng và 98–100–102. Lặp [ca Base excess](bang-chung.md#kiem-chung-f05) với 1,1, −0,8, −0,3 trong 30 ngày. Mức 1 phải để trống CV và mức 2 giữ CV khoảng 2,03419%. Quét lại 1.260 bộ ba có tổng bằng 0, yêu cầu không còn bộ nào trả CV. Chạy lại F01 sau khi đổi hàm chung.

**Hồi quy** · `sigma-cohort.test.mjs`, `sigma-cohort-trust.test.mjs`, `monthly-review.test.mjs`, `monthly-review-signed-copy.test.mjs`, `period-lock-review.test.mjs`.

<a id="f06"></a>

### F06 · U đúng bằng TEa · P1 tại biên

[Phát hiện](nghiep-vu.md#f06) · [Ca biên](bang-chung.md#kiem-tra-mu)

1. Tại `domain/sigma-metrics.ts`, chọn phép so sánh kiểm soát sai số biểu diễn theo độ lớn của hai số. Kiểm chứng với đáp án thập phân độc lập. Bảo toàn giá trị chưa định dạng và phép so U ≤ TEa. Không làm tròn theo số chữ số hiển thị trước khi kết luận.
2. Thống nhất `withinTea`, tỷ số, nhãn, màu và mẫu in tại `sigma/SigmaPanels.tsx` cùng `renderer/lib/sigma-print-report.ts`. Khi thiếu thành phần bắt buộc hoặc TEa, giữ trạng thái chưa đánh giá.

**Nghiệm thu.** CV 2,04%, u(cal) 2,72%, không cộng Bias, k = 2 cho U = 6,8%. Với TEa lần lượt 6,7999%, 6,8%, 6,8001%, chỉ ca thứ nhất vượt. Chạy lại [249 ca đúng bằng ngưỡng](bang-chung.md#kiem-chung-f06), yêu cầu 0 ca sai thay cho 35 ca ở bản gốc và kiểm tra cả hai phía của biên ở nhiều thang đo. Thêm ca có Bias và thiếu u(Cref).

**Hồi quy** · `sigma-metrics.test.mjs`, `sigma-handlers.test.mjs`, `sigma-print-report.test.mjs`.

<a id="n2"></a>

## N2 · Lưu phiên bản, cảnh báo nguồn Bias và quy đổi TEa

Ưu tiên giữ bản gốc ngay từ lần sửa tiếp theo. Việc xác định hệ số quy đổi Q1 có thể tiến hành từ N0. Trước khi hoàn tất F02, kiểm tra thủ công tiêu chí kết hợp cho cấu hình mg/dL được nêu trong báo cáo.

<a id="f07"></a>

### F07 · Nhật ký đủ tái dựng thay đổi · P1 trước khi sử dụng làm hồ sơ chất lượng

[Phát hiện](nghiep-vu.md#f07) · [Bốn lần sửa](bang-chung.md#kiem-tra-so-sanh)

Mức ưu tiên theo báo cáo phản ánh nhu cầu truy xuất bản gốc trước khi dùng hồ sơ cho ISO 15189. Kế hoạch này không kết luận mức độ phù hợp với tiêu chuẩn.

1. Trong `ipc/reagent-handlers.ts`, so dữ liệu trước và sau ở `saveRows` và `saveMetadata`. Lưu mã hồ sơ, mã lô, phiên bản, trường đổi, cặp và cột bị sửa, thêm hoặc bỏ, giá trị trước và sau, người và thời gian. Ghi cả thay đổi ngưỡng, đặt lại độ bao phủ và thay đổi phạm vi.
2. Lưu bản gốc đầy đủ trước lần ghi đè đầu tiên và các phiên bản tiếp theo hoặc phần thay đổi đủ tái dựng từng bản. Liên kết phiên bản với nhật ký trong cùng giao dịch. Dữ liệu đã bị ghi đè trước nâng cấp không thể suy ra từ dòng “Cập nhật”. Không tạo giá trị cũ giả định. Kiểm tra giới hạn dung lượng, quyền xem, xuất và khôi phục chi tiết. Giữ nguyên nội dung nhật ký cũ. Bản ghi cũ thiếu chi tiết hiển thị đúng mức truy xuất có thể.
3. Kiểm tra ghi đồng thời, lưu giống hệt, lỗi giữa giao dịch và lần sửa sau khi đã chốt. Bản lưu bị từ chối không sinh dòng báo thành công.

**Nghiệm thu.** Hai hồ sơ cùng tên Glucose vẫn phân biệt được. Sửa một cặp hai lần, dán nhiều cặp, đổi ngưỡng 3 → 6 → 3. Lặp [ca kiểm chứng](bang-chung.md#kiem-chung-f07) đổi 3 → 30 → 3, đổi đơn vị và hai lần đổi lô cũ. Từ nhật ký truy ra đúng từng giá trị và phiên bản, kể cả sau mở lại và phục hồi. Không ghi lặp khi dữ liệu không đổi.

**Hồi quy** · `reagent-handlers.test.mjs`, `audit-handlers.test.mjs`, `audit-query-sql.test.mjs`, `review-export-integrity.test.mjs`.

<a id="f04"></a>

### F04 · Nguồn ngoại kiểm thay đổi sau khi lưu Sigma · P2

[Phát hiện](nghiep-vu.md#f04) · [Ca 30 ngày, hai mức](bang-chung.md#kiem-tra-eqa-30-hai-muc) · [Quyết định về Bias chung](<../../Nghiệp vụ/SIGMA-REVIEW-2026-11-17.md>)

1. Khi đọc kỳ, đối chiếu **các mẫu đã chọn** với nguồn có hiệu lực theo xét nghiệm–máy, mã và nội dung kết quả, phiên bản thay thế, thời gian đã lưu và nguyên nhân NCE. Dùng bộ lọc chung ở `domain/sigma-eqa-bias.ts` và `ipc/sigma-handlers.ts`. Phân biệt có thêm mẫu mới với mẫu đã sử dụng bị thay hoặc mất hiệu lực. Không so sánh riêng giá trị Bias trung bình.
2. Trả trạng thái nguồn Bias độc lập với `cohortStale` của IQC. Phân biệt còn hiệu lực, đã thay thế, bị loại, thiếu căn cứ truy xuất và nhập tay. Cho xem số đã lưu cùng nguyên nhân. Khi chưa xác minh được nguồn, tạm dừng gợi ý hiện hành cho mức liên quan và thiết kế chung phụ thuộc mức đó. Không âm thầm chọn một mức tốt hơn thay thế.
3. Tải lại trạng thái khi EQA hoặc NCE thay đổi, cả tại máy trạm đang mở kỳ. Kiểm tra cả chế độ TEa vận hành và chế độ đọc dữ liệu đã lưu theo [ca đối chứng](bang-chung.md#kiem-chung-f04). Đọc theo nhóm để tránh truy vấn riêng cho từng ô. Đối chiếu màn hình, mẫu in, xuất tóm tắt và `governingSigmaLevel`. Không tự bật hay tắt Westgard.
4. Khi người dùng chủ động lấy lại mẫu, cho đối chiếu trước và sau theo từng mức. Kiểm tra lại nguồn và phiên bản ngay khi ghi. Chỉ gỡ cảnh báo sau khi lưu thành công căn cứ hợp lệ. Không tự thay mẫu khi sửa CV/MU. Giữ đường chuyển sang nhập tay có xác nhận và quy tắc về CV nhập tay.

**Nghiệm thu.** Ca hai mức có CV 1,525643%, TEa 10%, Bias +4% và Sigma đã lưu 3,9328. Khi EQA từ 5,2 đổi thành 5 so với đích 5, nguồn mới có Bias 0%. Giữ kết quả cũ để tra cứu, dừng khuyến nghị 3–4σ, sau khi áp dụng lại cho khoảng 6,55σ. Khi NCE loại mẫu duy nhất, không coi thiếu Bias là 0. Thử thêm bản thay thế có cùng trung bình, thêm mẫu không liên quan, thay đổi NCE trong khi lưu, kỳ cũ thiếu ID, một mức, CV nhập tay và IQC đồng thời thay đổi.

**Hồi quy** · `sigma-eqa-bias.test.mjs`, `sigma-concurrency.test.mjs`, `sigma-qc-design.test.mjs`, `sigma-print-report.test.mjs`, `sigma-summary-export.test.mjs`.

<a id="f02"></a>

### F02 · Tiêu chí TEa kết hợp và đơn vị · P1 nếu dùng mg/dL

[Phát hiện](nghiep-vu.md#f02) · [Đối chứng](bang-chung.md#kiem-tra-tea-sigma) · [TEa vận hành và dữ liệu đã lưu](<../../Nghiệp vụ/SIGMA-REVIEW-2026-09-22-lan2.md>)

1. Kiểm kê `domain/tea-catalog.ts` theo ba loại tiêu chí phần trăm, tuyệt đối và lấy mức lớn hơn. Liệt kê từng xét nghiệm có thể rơi mất vế tuyệt đối, kể cả dữ liệu PXN ghi đè. [Lần kiểm chứng lại](bang-chung.md#kiem-chung-f02) mở rộng từ Glucose sang creatinin, bilirubin toàn phần và trường hợp urê. Phân biệt urê với nitơ urê (BUN) trước khi quy đổi. Không suy ra chất đo chỉ từ mg/dL hoặc tên rút gọn.
2. Sau Q1, dùng một cách phân giải trong `domain/sigma-tea-core.ts` và `db/operational-tea.ts`. Ưu tiên tiêu chí gốc khi đơn vị trùng. Chỉ đổi theo cặp xét nghiệm và đơn vị đã xác nhận. Quy đổi tại đúng Mean mức QC hoặc giá trị ấn định của mẫu. Nếu thiếu dữ liệu để xét đủ hai vế, trả chưa xác định và nêu vế thiếu.
3. Đối chiếu `ipc/eqa-handlers.ts`, `ipc/sigma-handlers.ts`, `domain/sigma-period-tea.ts`, cổng Bias lập dải và dữ liệu điền sẵn NCE. Loại đường tự lấy phần trăm còn lại hoặc nguồn khác khi tiêu chí kết hợp chưa giải được. Không thay đơn vị gốc của LIS, PDF hay điểm QC.
4. Phân biệt chế độ `operational` dùng nguồn đang chọn với `stored` giữ căn cứ lịch sử. Kiểm tra khi đổi nguồn, chỉnh CV/MU, mở lại và xuất báo cáo. Rà các kỳ Glucose mg/dL dưới 75, creatinin, bilirubin, urê, BUN và cấu hình khác đơn vị để xác định trường hợp cần đối chiếu thủ công.

| Đầu vào đối chứng theo báo cáo | Kỳ vọng sau khi Q1 xác nhận tiêu chí |
|---|---|
| Glucose 40 mg/dL, CV 2%, Bias 1%, nguồn CLIA | TEa 15%, Sigma 7. Với EQA kết quả 44, giá trị ấn định 40, Bias 10% trong TEa, điểm chính thức vẫn là 1 |
| Glucose 75 và 100 mg/dL | Cả hai cho 8%, điểm giao không đổi tuỳ đường nhập |
| Glucose 2 và 5 mmol/L | Giữ đối chứng 16,655% và 8% theo hằng số đang lưu. Nếu thay bảng quy đổi, ghi căn cứ và đáp án mới trước khi cập nhật kiểm thử |
| Creatinin 0,8 và bilirubin toàn phần 0,8 mg/dL | Theo ca kiểm chứng và tiêu chí được duyệt, lần lượt 25% và 50%. Đối chiếu thêm với đơn vị trong danh mục |
| BUN 10 mg/dL và urê 10 mg/dL | BUN 20% khi xác nhận đúng chất đo và tiêu chí. Không áp kết quả này cho urê. Nếu chưa phân biệt được chất đo thì yêu cầu làm rõ |
| Calci 9 mg/dL, chưa có quy đổi được duyệt | Đối chứng hiện đã báo thiếu có lý do. Không tự gán ngưỡng phần trăm |
| Không có phép đổi đã xác nhận hoặc thiếu nồng độ cần thiết | Không có kết luận theo tiêu chí kết hợp. Đường thuần phần trăm vẫn hoạt động khi đủ dữ liệu |
| Cùng máy, xét nghiệm, nguồn, mức và nồng độ | Danh mục, Sigma, EQA và nơi sử dụng TEa trả cùng kết quả. Mức hoặc nguồn khác vẫn tính độc lập |

**Hồi quy** · `operational-tea.test.mjs`, `sigma-tea.test.mjs`, `sigma-level-tea.test.mjs`, `eqa-integrity.test.mjs`. Rà các ca đang mong đợi dùng riêng phần trăm khi lệch đơn vị. Chỉ đổi đáp án gắn với quyết định Q1.

<a id="n3"></a>

## N3 · Liên kết lô và an toàn sao lưu

Trước khi bổ sung phạm vi áp dụng, hoàn thành F07 để truy được lần đầu gán hoặc sửa phạm vi. Trong lúc chờ, đối chiếu thủ công máy, xét nghiệm và các cặp đo trước khi dùng hồ sơ làm căn cứ đổi lô.

<a id="f08"></a>

### F08 · Một quy ước so mã lô · P2, tiền đề của F03

[Phát hiện](nghiep-vu.md#f08) · [Bằng chứng](bang-chung.md#kiem-tra-lien-ket)

1. Sau Q2, dùng chung cách so mã tại `domain/reagent-validation.ts` và `domain/instrument-events.ts`. Áp dụng cả ở `db/inventory.ts` và `ipc/inventory-handlers.ts` khi nhập, tìm, kiểm hạn và xuất lô. Rà đường chọn từ kho, lưu nháp, xác nhận độ bao phủ và chốt. Đối chiếu giới hạn độ dài hiện khác nhau giữa hai nơi. Không cắt mã dài làm hai lô thành một.
2. Tách chuỗi so sánh khỏi mã in nhãn và `inventory_lot_id`. Giữ số 0 đầu, ký tự có nghĩa và mã gốc. Liệt kê xung đột trong dữ liệu cũ, không tự gộp lô hoặc gán hồ sơ.

**Nghiệm thu.** `glu-012` và `GLU-012` cho cùng quyết định ở ba thẻ theo Q2. Dùng thêm [GL-2 và gl-2 trên cùng mặt hàng](bang-chung.md#kiem-chung-f08). Nếu đồng nhất mã thì không tạo lô thứ hai. Nếu phân biệt thì phải chọn đúng từng ID. Khi hai bản cũ đã tồn tại, giữ riêng tồn và lịch sử cho đến khi đối chiếu. Thử khoảng trắng, Unicode tương đương, mã dài, `012` và `12`, cùng số lô khác mặt hàng. Liên kết vẫn dựa vào ID thực.

**Hồi quy** · `reagent-integrity.test.mjs`, `instrument-events.test.mjs`, `inventory.test.mjs`.

<a id="f03"></a>

### F03 · Ràng buộc hồ sơ đúng máy và xét nghiệm · P2

[Phát hiện](nghiep-vu.md#f03) · [Tái hiện](bang-chung.md#kiem-tra-lien-ket)

1. Mô hình hoá phạm vi theo các cặp ID máy và xét nghiệm được xác nhận, kèm tên tại thời điểm xác nhận. Nếu dùng chung, liệt kê rõ từng cặp được duyệt. Không dùng hai danh sách độc lập gây ghép sai máy. Phạm vi toàn máy phải có căn cứ riêng và cách xử lý khi danh mục thay đổi.
2. Chụp phạm vi vào hồ sơ khi chốt và vào sự kiện khi ghi. Đổi phạm vi nháp làm mất xác nhận liên quan và có nhật ký F07. Với hồ sơ cũ chưa biết phạm vi, cho xem và ghi rõ tình trạng. Muốn dùng cho sự kiện mới phải bổ sung căn cứ có phiên bản hoặc lập hồ sơ phù hợp. Không tự gán theo tên hoá chất.
3. Trong `ipc/instrument-event-handlers.ts`, khi tạo, sửa hoặc đổi ngày, kiểm tra quyền, phiên bản, lô kho, cặp lô, ngày, kết quả và phạm vi. Giữ quy tắc hồ sơ mới nhất chưa huỷ theo lô, không lùi về hồ sơ đạt cũ khi hồ sơ mới chưa đủ. Nếu cần nhiều hồ sơ độc lập trên cùng lô, chốt lại quy tắc chọn theo phạm vi trước khi thay truy vấn.
4. Sự kiện đã gắn căn cứ chỉ cho thay phần được phép. Chuyển máy hoặc mở rộng phạm vi phải xác minh lại theo quy trình huỷ và ghi mới. Sửa ghi chú vẫn giữ căn cứ lịch sử. Không dùng miễn so sánh của kho để thay lý do miễn cho sự kiện. Kiểm tra cả đường ghi tay để không vô tình bỏ qua liên kết đã chọn.

**Nghiệm thu.** Glucose máy A → Glucose A hợp lệ. Glucose A → Urê A, [ALT máy B](bang-chung.md#kiem-chung-f03) hoặc toàn máy ngoài phạm vi bị từ chối ngay ở tiến trình chính. Cặp dùng chung được duyệt thì qua. Thử hồ sơ cũ, xét nghiệm đổi tên hoặc chuyển máy, hai người cùng sửa, hồ sơ vừa bị huỷ, người thiếu quyền và ghi chú hợp lệ. Xuất sổ giữ đúng căn cứ ban đầu.

**Hồi quy** · `instrument-events.test.mjs`, `event-qc.test.mjs`, `reagent-integrity.test.mjs`, `review-lot-integrity.test.mjs`.

<a id="f09"></a>

### F09 · Phân tách bản sao lưu theo nguồn · P2 có điều kiện

[Phát hiện](nghiep-vu.md#f09) · [Danh sách tên tệp giả lập](bang-chung.md#doi-chieu-cong-thuc)

1. Thay nhận diện chỉ theo tên máy bằng định danh ổn định cho từng nguồn ghi sao lưu. Đề xuất lưu định danh theo bộ cài và cơ sở dữ liệu tại máy chính, bên ngoài dữ liệu có thể bị sao chép sang máy khác. Tên máy dùng để người vận hành nhận biết. Quy định rõ cách giữ ID khi đổi tên máy và cấp ID riêng khi nhân bản sang máy mới.
2. Tại `domain/auto-backup.ts`, `ipc/auto-backup-handlers.ts` và `db/auto-backup-file.ts`, kiểm tra quyền sở hữu cả tệp hoàn chỉnh lẫn `.sqlite.partial`. Chỉ dọn bản hoàn tất thuộc đúng nguồn sau khi bản mới đã kiểm tra và ghi xong. Không tự dọn tệp cũ chưa xác định chủ sở hữu. Nếu thiếu ID hoặc xung đột, ngừng dọn, báo nguyên nhân và tránh ghi đè.
3. Thử trong thư mục tạm với hai nguồn cùng giờ, tên trùng sau chuẩn hoá như [MÁY-ĐO và MAY-O](bang-chung.md#kiem-chung-f09), tên dài, hai cơ sở dữ liệu trên một máy, đổi tên máy, sao chép sang máy mới, mất kết nối và tệp tạm đang ghi. Thử phục hồi từ bản cũ và mới vào cơ sở dữ liệu cách ly.

**Nghiệm thu.** Với `LAB_01` và `LAB01`, giữ 7 bản cho mỗi nguồn. Bảy bản của A không được làm mất bản duy nhất của B. Khi có bản thứ tám của A chỉ bản cũ nhất thuộc A mới được chọn. Khi sao lưu lỗi hoặc ID chưa rõ, không dọn bản của nguồn khác. Không sử dụng thư mục sao lưu thật cho thử nghiệm.

**Hồi quy** · `auto-backup.test.mjs`, `backup-status.test.mjs`, `backup-handlers.test.mjs`, `backup-safety-snapshots.test.mjs`.

<a id="f10"></a>

### F10 · Tệp sao lưu đang chép của máy khác · P2 có điều kiện

[Phát hiện bổ sung](nghiep-vu.md#f10) · [Kiểm chứng với tệp tạm](bang-chung.md#kiem-chung-f09)

1. Tách việc nhận diện tệp đang chép khỏi chính sách giữ bản hoàn tất của F09. Trong `db/auto-backup-file.ts`, không dùng mỗi điều kiện bắt đầu bằng tiền tố và kết thúc bằng `.sqlite.partial`. Đối chiếu trọn tên, định danh nguồn, phần ngày giờ và định danh lần chạy.
2. Mỗi lần sao lưu chỉ tự thu dọn tệp tạm do chính lần đó tạo. Khi khởi động lại, chỉ thu dọn tệp dở cũ nếu xác định được đúng nguồn và chắc chắn tác vụ đã kết thúc. Không chắc thì giữ và báo để kiểm tra. Tách tên tệp tạm khi hai tác vụ có cùng dấu thời gian.
3. Trên thư mục tạm, tạo hai nguồn `LAB` và `LAB-1`, thử theo cả hai chiều, cùng giờ 17:00. Dừng có kiểm soát một lượt giữa chừng và cho lượt kia chạy đến hết. Thử cả tệp có hậu tố giống, tên không hợp lệ, bản hoàn chỉnh và tệp dở của chính nguồn sau khi ứng dụng khởi động lại.

**Nghiệm thu.** Không mất tệp đang chép của lượt khác. Hai lượt độc lập hoàn tất và đọc lại được. Tác vụ bị ngắt vẫn thông báo lỗi và thử lại theo lịch mà không gây mất bản hợp lệ. Kiểm chứng cũ chỉ dùng tệp giả lập nên cần bổ sung phép thử hai tiến trình đồng thời.

**Hồi quy** · `auto-backup.test.mjs`, `backup-status.test.mjs` và ca sao lưu đồng thời trong thư mục tạm.

<a id="n4"></a>

## N4 · Quyết định sử dụng lô, ngoại lệ vận hành và thao tác ghi

<a id="quyet-dinh-n4"></a>

### Quyết định S01 và Q1–Q5 · 31/12/2026

Kho tài liệu không có SOP của PXN, chỉ có quy trình sử dụng phần mềm. Các quyết định dưới đây dựa trên nguồn công khai và hành vi đã thử của bản hiện tại. **Chưa có số SOP, phiên bản và người duyệt.** Khi SOP của PXN quy định khác, áp dụng theo SOP và sửa bảng này.

| Mã | Quyết định | Căn cứ | Cần làm |
|---|---|---|---|
| Q1 | **Giữ như đã sửa ở F02.** TEa CLIA lấy vế rộng hơn giữa phần trăm và giá trị tuyệt đối. Chỉ đổi tiền tố của cùng đơn vị. Không khớp đơn vị thì chưa có TEa | [Quy tắc CLIA 11/07/2022](https://www.govinfo.gov/content/pkg/FR-2022-07-11/html/2022-14513.htm): glucose 8% hoặc 6 mg/dL, creatinin 10% hoặc 0,2 mg/dL, bilirubin toàn phần 20% hoặc 0,4 mg/dL, nitơ urê 9% hoặc 2 mg/dL. Bản này ghi mg/dL, không cho hệ số sang mmol/L. Hệ số mmol/L là quy đổi hoá học của phần mềm | Không sửa mã. PXN xác nhận hệ số quy đổi |
| Q2 | **Giữ như đã sửa ở F08 và F03.** Bỏ khác biệt hoa thường và khoảng trắng ở hai đầu. `GL-2`, `GL 2` và `GL2` vẫn là các lô khác nhau. Phạm vi máy phải khai trong hồ sơ, không suy từ tên | Không tìm được nguồn công khai nói rõ mã lô có phân biệt hoa thường. Đây là quy ước của phần mềm | Không sửa mã. Kho nhập đúng mã in trên nhãn. Nếu nhà sản xuất dùng hai mã chỉ khác hoa thường, ghi lại để xem xét |
| Q3, S01 | **Không dùng riêng Bias gộp để quyết định đổi lô.** Tính thêm Bias ở vùng nồng độ thấp, giữa và cao, so với chính ngưỡng Bias của hồ sơ. Có vùng chạm hoặc vượt ngưỡng thì cần quản trị viên xem xét và ghi lý do trước khi ghi đổi lô. Độ dốc và R² vẫn là thông tin tham khảo | [Nghiên cứu áp dụng CLSI EP26-A](https://pmc.ncbi.nlm.nih.gov/articles/PMC7957972/) xét Bias tại từng nồng độ quyết định lâm sàng, giới hạn do phòng xét nghiệm tự lập từ dữ liệu của mình và không có một con số chung. Chưa đọc được nguyên văn EP26 | **Đã sửa mã (N4.1).** PXN xác nhận nồng độ quyết định, ngưỡng từng xét nghiệm và người có thẩm quyền |
| Q4, bảo trì sớm | **Giữ quy tắc hiện hành.** Chỉ sự kiện từ ngày hẹn trở đi mới tắt nhắc | Sự kiện bảo trì không ghi loại. Nếu tự tắt nhắc, bảo trì tuần có thể xoá nhầm lịch bảo trì năm | Không sửa mã. Làm sớm thì quản trị viên đặt ngay ngày bảo trì kế tiếp |
| Q4, lô xuất hết | **Đổi.** Lô đã xuất sử dụng mà chưa so sánh hoặc chưa miễn thì vẫn phải nhắc, kể cả khi tồn 0 hoặc hết hạn. Lô xuất hết từ trước 1.2.2 không tự hiện lại | [Hướng dẫn ISO 15189 của NATA, mục 6.6.3](https://nata.com.au/files/2025/11/ISO-15189-2022-Standard-Application-Document-Effective-Feb-2026.pdf) yêu cầu xác định mức kiểm tra chấp nhận cần làm trước khi dùng. Thử thực tế: nhập 10, xuất 4 còn nhắc, xuất nốt 6 thì mất nhắc | **Đã sửa mã (N4.3).** Lô xuất từ trước 1.2.2 chỉ nhắc khi còn tồn, vì dữ liệu không ghi lô hết trước hay sau khi nâng cấp |
| Q4, bàn giao | **Giữ quy tắc hiện hành.** Khoá được ngay, việc còn mở vẫn hiện, không tự chuyển người, chặn xoá khi còn việc | Đã thử đủ ở [luồng 4](#ket-qua-nam-luong) | Không sửa mã. Quản trị viên bàn giao trong ngày khoá tài khoản |
| Q5 | **Giữ quy tắc hiện hành.** Ưu tiên z do đơn vị tổ chức báo. Làm tròn z đến 2 chữ số rồi xếp loại: đến 2 là đạt, trên 2 và dưới 3 là cảnh báo, từ 3 là không chấp nhận. Mẫu đính chính tạo phiên bản mới, giữ phiên bản cũ và lý do | [NIST dẫn ISO 13528](https://itl.nist.gov/div898/software/dataplot/refman2/auxillar/zscore.htm) về mốc 2 và 3. Không tìm được nguồn quy định số chữ số làm tròn. 2,004 đạt, 2,005 cảnh báo, 2,995 không chấp nhận, đúng cho cả hai dấu | Không sửa mã. PXN đối chiếu với quy tắc của từng chương trình ngoại kiểm |

**Kiểm chứng đề xuất Q3.** Xếp 20 cặp theo nồng độ lô cũ rồi chia ba vùng.

| Ca | Bias gộp | Bias vùng thấp / giữa / cao | Kết quả theo quy tắc mới |
|---|---:|---:|---|
| Đối dấu, ngưỡng 3% | 0% | +19,4% / 0,0% / −17,2% | Phải xem xét |
| Độ dốc 1,12, ngưỡng 6% | 0% | −10,0% / −3,0% / +4,6% | Phải xem xét |
| Lô mới cao đều 1%, ngưỡng 6% | 1% | +1,0% / +1,0% / +1,0% | Ghi đổi lô như hiện nay |

Mô phỏng 4.000 bộ cho mỗi điều kiện, trên dải nồng độ của ca thứ hai. Với ngưỡng 6% và CV của phép đo đến 3%, dưới 0,5% lô tốt bị yêu cầu xem xét, còn lô có độ dốc 1,12 bị phát hiện trên 99%. Với ngưỡng 3% và CV 3%, khoảng 20% lô tốt cũng phải xem xét. Vì vậy bước này chỉ yêu cầu xem xét, không tự kết luận lô không đạt. Ngưỡng nhỏ hơn hoặc gần bằng CV thì cần thêm mẫu.

**Kiểm soát tạm thời cho S01, chỉ dùng cho bản chưa có N4.1.** Trước khi bấm Ghi đổi lô, xem độ dốc và chênh lệch tương đối trung bình theo cặp. Nếu độ dốc ngoài 0,9–1,1 hoặc chênh lệch theo cặp lớn hơn ngưỡng Bias, đối chiếu từng cặp ở nồng độ thấp và cao, chưa đổi lô khi chưa có người phụ trách chất lượng đồng ý.

<a id="s01"></a>

### N4.1 · S01 · Tách sàng lọc số học khỏi quyết định sử dụng lô · Đã sửa mã, chờ PXN ký

[Phát hiện](nghiep-vu.md#s01) · [Bộ cặp đối dấu](bang-chung.md#doi-chieu-cong-thuc) · [Quy trình hiện hành, mục 9](<../../Vận hành/Quy trình sử dụng QC Lab.md#9-so-sánh-hoá-chất>)

1. Giữ phép tính hiện tại và cho phép chốt để lưu cả kết quả không đạt. Nêu riêng kết luận sàng lọc, trạng thái chốt và căn cứ cho phép ghi đổi lô.
2. Trình PXN bộ 20 cặp 100–119 với 10 cặp đầu +20 và 10 cặp sau −20. Đề xuất xem sai lệch theo từng cặp và vùng nồng độ, chiều của độ dốc và các trường hợp đối dấu. Chưa đặt ngưỡng R², độ dốc hoặc chênh lệch mới khi chưa có SOP.
3. Nếu Q3 yêu cầu xem xét bổ sung, lưu tiêu chí, phiên bản SOP, quyết định, lý do, người và thời điểm. Kiểm tra cùng điều kiện tại `domain/reagent-stats.ts`, khâu chốt, ghi sự kiện và bản in. Sửa dữ liệu liên quan làm mất hiệu lực quyết định trước. Nếu PXN giữ tiêu chí hiện hành, ghi rõ hạn chế và quy trình đối chiếu thủ công.

**Nghiệm thu.** Ca đối dấu vẫn tính Bias 0%, chênh tương đối trung bình 18,3157%, độ dốc âm. Nếu áp dụng bước duyệt bổ sung, ca này chưa được ghi đổi lô khi chưa có quyết định hợp lệ. Lặp [ca 20 mẫu có độ dốc 1,12](bang-chung.md#kiem-chung-s01), R² gần 1, lệch ở hai đầu −19,3% và +7,3%. Điều kiện xem xét phải được thử với cả hai ca, không chỉ dựa vào R². Dùng thêm bộ mẫu hợp lệ, thiếu 20 cặp, thiếu độ bao phủ, ngưỡng 3% với các giá trị 2,9999%, 3%, 3,0001% và hồ sơ không đạt đã chốt. Không sửa ngược kết luận lịch sử.

**Hồi quy** · `reagent-stats.test.mjs`, `reagent-report.test.mjs`, `reagent-handlers.test.mjs`, `instrument-events.test.mjs`.

### Các quy ước cần xác nhận và đầu việc hỗ trợ giao diện

Các mục N4.2–N4.5 là kiểm soát vận hành theo báo cáo, không cộng thêm vào 10 phát hiện F. Mục N4.6–N4.7 chuẩn bị phần xử lý dữ liệu để giai đoạn giao diện không phải tự quyết định nghiệp vụ.

| Mã | Cách thực hiện | Ca kiểm tra trước khi chuyển giao |
|---|---|---|
| N4.2 · Bảo trì sớm, Q4 | Rà `ipc/shift-reminders.ts`. Nếu cho hoàn thành sớm, liên kết sự kiện với đúng lịch và máy, có dấu xác nhận. Nếu giữ quy tắc từ ngày hẹn trở đi, nêu rõ cần đặt lại lịch khi làm sớm | Hẹn 04/09, thực hiện 03/09, xem 05/09. Thử đúng hạn, huỷ sự kiện, đổi ngày hẹn và bảo trì máy khác. Không tất toán nhầm lịch |
| N4.3 · Xuất hết lô, Q4 | Phân biệt nhắc tồn khả dụng với theo dõi lô đã xuất sử dụng. Đề xuất danh sách đối chiếu theo mã lô và phiếu còn hiệu lực, kể cả khi tồn 0. Phân biệt chưa có hồ sơ, đang nhập, không đạt, đã chốt và miễn | Nhập 10, xuất 4, gửi lại cùng lệnh, từ chối xuất 7, xuất hết 6. Tồn lần lượt 6, 6, 6, 0. Thử đảo phiếu, huỷ hồ sơ và miễn. Trạng thái so sánh không làm thay đổi tồn |
| N4.4 · Bàn giao, Q4 | Dùng `open_assignments` tại `ipc/auth-handlers.ts`. Hiện việc cần bàn giao khi khoá hoặc thu quyền. Giữ khả năng khoá ngay, quy trình ghi thay có truy xuất và chặn xoá khi còn việc. Không tự chuyển người phụ trách | Một NCE, một hành động và một lịch EQA chưa nộp. Kiểm tra từng việc sau khoá, đổi quyền, chuyển giao và mở lại. Giữ tên lịch sử và kiểm soát quản trị viên cuối cùng |
| N4.5 · EQA, Q5 | Kiểm tra `domain/eqa/evaluation.ts` với từng quy ước chương trình. Nếu có quyết định mới, lưu phiên bản và thời điểm hiệu lực. Không thay điểm chính thức đã ghi | Theo quy ước hiện có, 2,004 đạt, 2,005 cảnh báo, 2,995 loại. Thử cả hai dấu, đúng 2 và 3, trường hợp z chính thức khác z tự tính |
| N4.6 · Ghi luật chung cho GD03 | **Đã sửa mã 31/12/2026.** Trước đó mỗi ô gọi lưu ngay. Đề xuất một lệnh lưu có phiên bản cho toàn bộ thay đổi đã xác nhận, kể cả khôi phục. Đối chiếu `ipc/westgard-handlers.ts`, lịch sử cấu hình, quyền admin trên máy chính và [WG-26](<../../Nghiệp vụ/WESTGARD-REVIEW-2026-09-22-lan2.md>). Không ghép nhiều lệnh ghi rời để mô phỏng lưu một lần | Đổi 3 luật, lỗi ở luật thứ hai thì không luật nào bị đổi. Hai cửa sổ sửa cùng lúc phải phát hiện xung đột. Khôi phục đúng mặc định theo số mức, giữ cấu hình riêng và kết luận lịch sử |
| N4.7 · Truy vấn cho GD10, GD13 | **Đã sửa mã 31/12/2026.** Tìm hồ sơ kho có thể trùng theo quyền, trả đủ dữ liệu nhận diện và phiên bản. Rà bộ lọc loại hành động ở nguồn truy vấn nhật ký, áp dụng trước phân trang và đồng nhất với số đếm | Gợi ý trùng không tự ghi liên kết. Bộ lọc trả đủ kết quả trên nhiều trang. Đếm đã kiểm tra toàn nhật ký, xuất và lưu trữ vẫn đúng phạm vi |

**Hồi quy** · `dashboard-view-model.test.mjs`, `inventory.test.mjs`, `instrument-events.test.mjs`, `users-review-december.test.mjs`, `eqa-domain.test.mjs`, `westgard-handlers.test.mjs`, `westgard-default-rules-migration.test.mjs`, `audit-filter.test.mjs`, `audit-query-sql.test.mjs`.

<a id="duyet-nv"></a>

## Nghiệm thu nghiệp vụ trước khi làm giao diện

| Luồng bắt buộc | Thao tác và kết quả cần giữ |
|---|---|
| Nhập QC → Westgard → NCE → Báo cáo → Sigma | Nhập bù 105 ngày 05/10 sau ngày 06/10 với đích 100, SD 2. Thiếu lý do phải từ chối. Có lý do thì lần sau chuyển cảnh báo thành loại do 2-2s, cả hai mức bị loại trong thống kê tháng. Nhóm theo lô giữ cảnh báo chưa xử lý. Kiểm tra tiếp quyết định NCE, hiệu lực dữ liệu sau xử lý, ký và khoá |
| Cấu hình → IQC → Sigma → EQA → NCE | Đổi nguồn TEa trên đúng máy, kiểm tra mức 1 và 2, máy cùng tên xét nghiệm khác, kỳ đang xem và ảnh chụp cũ. Thay mẫu EQA hoặc đổi nguyên nhân NCE khi một máy trạm đang mở kỳ. Nguồn mất hiệu lực phải hiện rõ, không tự ghi lại lịch sử |
| Kho → So sánh → Sổ sự kiện → Nhật ký | Thử hồ sơ không liên kết, hồ sơ trùng mã lô, không đạt, chốt hợp lệ, miễn có lý do, sai máy, sai xét nghiệm và huỷ. Kiểm từ hai chiều bằng ID. Tồn kho không đổi do ghi sự kiện |
| Tổng quan → Nhắc việc → Phân công | Cùng mã lô có hai lý do, lịch bảo trì sớm, KTV bị thu quyền. Mở đúng hồ sơ theo quyền. Không tiết lộ nội dung thẻ bị giới hạn |
| Sao lưu → Nâng cấp → Phục hồi thử | Đối chiếu số lượng và mẫu cụ thể của điểm, liên kết, phiên bản, quyết định, bản ký, nhật ký. Mở lại sau khởi động, so bản lưu với bản xem trước và xuất |

**Điều kiện chuyển sang G1**

- [ ] F01–F06 có kết quả trước và sau ở cả hàm tính hoặc kiểm tra, thao tác ghi và lần đọc lại. Không còn ca P1 chưa xử lý trong phạm vi dự kiến phát hành.
- [ ] F07 tái dựng được dữ liệu trước và sau. F08–F10 có bằng chứng kiểm tra đúng dữ liệu và lịch sử. S01 cùng Q1–Q5 có quyết định áp dụng hoặc giữ quy tắc hiện hành với biện pháp kiểm soát được ghi nhận. Không ngầm coi việc chưa quyết định là đồng ý.
- [x] Năm luồng trên đạt trên dữ liệu thử ngày 31/12/2026, sau khi sửa [F11](#ket-qua-nam-luong). Các khác biệt có chủ đích giữa tỷ lệ đạt, số điểm chấp nhận và CV theo lô được giải thích theo [báo cáo nghiệp vụ](nghiep-vu.md). Không ép các tập dữ liệu khác phạm vi có cùng tổng.
- [ ] Chạy `npm test`, `npm run typecheck`, `npm run build` sau mỗi đợt có sửa mã. Ở mốc nghiệm thu tính toán chạy thêm `npm run validate` để lưu [biên bản thẩm định](../../VALIDATION.md). Ghi các ca mới ngoài phạm vi bộ thẩm định riêng. Kết quả của đợt N1–N3 nằm ở [kết quả triển khai](#ket-qua-n1-n3).

<a id="g1"></a>

## G1 · Năm thẻ dễ gây nhầm khi thao tác

Mã GD trùng số thứ tự thẻ trong [báo cáo giao diện](giao-dien.md). Mỗi hạng mục dưới đây gồm vị trí sửa dự kiến, hành vi cần thay và tình huống người kiểm thử phải thực hiện. Dùng thành phần và quy tắc [hệ thống thiết kế](../../DESIGN-SYSTEM.md) hiện có. Thích ứng theo bề rộng khung chứa, không thu nhỏ chữ và vùng bấm để ép bảng vừa màn hình.

<a id="gd09"></a>

### GD09 · [Kho vật tư & hoá chất](giao-dien.md#the-09)

**Vị trí** · `InventoryPage.tsx`, `inventory/Details.tsx` và kiểu bảng tồn kho. Phụ thuộc F08, N4.3 và N4.7.

- Đặt chiều rộng tối thiểu cho cột số theo giá trị dài nhất, giữ chữ số, dấu và đơn vị liên quan trên cùng dòng. Căn phải, dùng chữ số có độ rộng bằng nhau. Ưu tiên cho tên hàng xuống dòng. Khi cần cuộn ngang, giữ mặt hàng và số lô trong tầm nhìn.
- Kiểm tra cả cột Huỷ, Điều chỉnh và So sánh lô khi xuất hiện. Giữ bộ lọc hạn dùng khi đi từ Tổng quan kho. Hiển thị rõ nhãn chưa có liên kết theo N4.7.
- **Đạt khi** ở 1280 × 720, thanh bên mở và thu, dòng Đầu côn 200 µL hiển thị nguyên 1.000, 220, 780 tại đúng cột. Thử số 0, số lớn, thập phân và điều chỉnh âm. Không bị bẻ số, cắt bằng dấu ba chấm hoặc chồng cột. Số trên thẻ kho và bản xuất vẫn khớp.

<a id="gd03"></a>

### GD03 · [Phân tích Westgard](giao-dien.md#the-03)

**Vị trí** · `WestgardPage.tsx`, `westgard/WestgardDateFilter.tsx` và `renderer/store/westgard-store.ts`. Phụ thuộc N4.6.

- Mặc định chỉ hiện tóm tắt luật. Đặt bộ lọc thời gian và lựa chọn Levey–Jennings hoặc CUSUM cạnh biểu đồ. Tách nút “Chỉnh cấu hình chung” khỏi các bộ lọc. Giữ đường dẫn cấu hình nếu chưa bật CUSUM.
- Cho quản trị viên máy chính xem nháp, luật cũ và mới, phạm vi ảnh hưởng chung, khác biệt theo số mức và tác động của khôi phục. Tách Huỷ, Lưu và Khôi phục. Khi rời màn hình có nháp, không tự ghi.
- **Đạt khi** đổi máy, xét nghiệm, lô, 7 ngày, chế độ biểu đồ, thử chỉnh rồi huỷ đều không phát sinh ghi cấu hình. Xác nhận lưu chỉ ghi một lần, khởi động lại vẫn đúng. Xung đột báo rõ và giữ thay đổi đang soạn để đối chiếu. KTV, chỉ xem và máy trạm không thể ghi luật chung.

<a id="gd05"></a>

### GD05 · [Phân tích ngoại kiểm](giao-dien.md#the-05)

**Vị trí** · `eqa/EqaReports.tsx`, `EqaReviewEditor.tsx`, `EqaReviewHistory.tsx`, `useEqaScope.tsx`. Phụ thuộc F02, F04, N4.5.

- Dùng cùng phạm vi ở tiêu đề, bản xem trước, nút ký và lịch sử. Ghi “Phiếu tổng hợp” hoặc tên máy cụ thể và tình trạng ký. Cho chuyển trực tiếp sang phiếu liên quan theo quyền. Không sao chép trạng thái ký giữa hai phiếu.
- Cho phóng to bản xem trước và thu lịch sử. Khi đổi phạm vi, bảo vệ nháp và không cho ký trong lúc chờ đúng dữ liệu. Tránh hai vùng cuộn cạnh nhau ở chiều cao 720 px.
- **Đạt khi** đợt 11/2026 có một máy vẫn phân biệt tổng hợp chưa ký, 0 mục với AU480-A đã xem xét, 2 mục. Thử thêm nhiều máy, đổi qua lại nhanh, rời thẻ rồi trở lại và bản in. Nội dung cũ không xuất hiện dưới tên máy mới.

<a id="gd10"></a>

### GD10 · [So sánh hoá chất](giao-dien.md#the-10)

**Vị trí** · `InventoryPage.tsx`, `ReagentPage.tsx`, `ReagentHistory.tsx`, `ReagentEditor.tsx`, `ReagentPairs.tsx`. Phụ thuộc N3 và N4.7.

- Đổi nhãn “Chưa so sánh” thành “Chưa có hồ sơ liên kết” khi chỉ biết trạng thái liên kết. Trước khi tạo, liệt kê hồ sơ có khả năng trùng theo ngày, đơn vị, hoá chất, số lô, số cặp và trạng thái. Cho xem, tiếp tục nháp, liên kết có xác nhận khi hợp lệ hoặc tạo riêng.
- Đặt cạnh nhau kết luận sàng lọc, tình trạng chốt và điều kiện ghi đổi lô. Nêu rõ máy, xét nghiệm được phép và lý do còn thiếu. Khi liên kết nháp làm mất xác nhận độ bao phủ, báo trước và yêu cầu xác nhận lại.
- **Đạt khi** từ lô GLU-R-1126 xem được hồ sơ 18/11 có 24 cặp, Bias 0,329%, đang nhập và chưa gắn kho. Mở xem rồi huỷ không tạo bản mới. Thử hai hồ sơ cùng số lô, hồ sơ đã chốt, huỷ, đã liên kết nơi khác, thiếu quyền và nháp bị sửa ở cửa sổ khác. Không tự chọn theo tên.

<a id="gd06"></a>

### GD06 · [Khắc phục sự cố](giao-dien.md#the-06)

**Vị trí** · `actions/DossierPage.tsx`, `DossierContent.tsx`, `DossierRelease.tsx`, `DossierTechnical.tsx`, `DossierTimeline.tsx`. Phụ thuộc F01 và N4.4.

- Đầu hồ sơ hiển thị riêng tình trạng hồ sơ, quyết định vận hành gần nhất và “Xử lý ban đầu”. Hiện thời điểm và căn cứ của quyết định. Không suy từ “Đã đóng” rằng được phép hoạt động, hoặc suy từ dòng dừng ban đầu rằng hiện vẫn đang dừng.
- Hiện bước hiện tại trên tổng số bước thực tế, giữ bước đang chọn nhìn thấy, giảm cuộn lồng nhau. Cho mở nguồn SD và lý do dùng giá trị dự phòng.
- **Đạt khi** hồ sơ Glucose đã đóng có 10 mốc cho thấy quyết định cho phép hoạt động ngay ở đầu, vẫn truy ra lần dừng. Thử hồ sơ chưa cho chạy lại, đã cho chạy lại nhưng CAPA còn mở và hồ sơ bị tạm dừng lại. Không hiển thị sai quyết định mới nhất.

<a id="g2"></a>

## G2 · Đối chiếu dữ liệu trong ca và cuối tháng

| Mã và vị trí | Thay đổi dự kiến | Nghiệm thu trên dữ liệu thử |
|---|---|---|
| [GD08 · Sổ sự kiện máy](giao-dien.md#the-08) · `InstrumentEventsPage.tsx`, `events/InstrumentEventModal.tsx` | Giữ tiêu đề cột khi trống, thêm hướng dẫn ghi sự kiện và nhãn “Xuất sổ”. Trước nút ghi, hiển thị máy, ngày, trước hoặc sau lần QC nào, phạm vi xét nghiệm và căn cứ lô theo F03. Phân biệt toàn máy với chưa chọn xét nghiệm | Mở rồi huỷ không ghi. Thử danh sách trống, nhiều loại, đã huỷ, ghi tay và từ hồ sơ so sánh. Chuyển máy không giữ lựa chọn sai. Đối chiếu bản xuất và dấu sự kiện trên QC |
| [GD04 · Six Sigma & Sai số](giao-dien.md#the-04) · `SigmaPage.tsx`, `sigma/SigmaPanels.tsx`, `ImprovementCard.tsx` | Đưa Sigma, phân loại, CV, Bias, TEa, chất lượng nguồn và lý do bị chặn lên trước. Đặt “Xem dữ liệu mức …” cạnh mức tương ứng. Thu DPMO, Yield và diễn giải dài. Chỉ một lời nhắc tạo kỳ khi chưa có dữ liệu | Chuyển Urea từ Westgard sang Sigma vẫn đúng lựa chọn. Glucose 11/2026 hiện đúng 2,90 và 3,47 khi dùng dữ liệu mẫu gốc. Mở đúng mức, kiểm tra F02, F04, F05, F06 trên màn hình và bản in. Không giấu cảnh báo khi thu gọn |
| [GD07 · Báo cáo & Biểu mẫu](giao-dien.md#the-07) · `report/MonthlyReviewPanel.tsx`, `MonthlyReviewTable.tsx`, `ReportPage.tsx` | Hiện tổng chưa huỷ, dùng thống kê, bị loại, chưa đánh giá và số đã huỷ tính riêng. Đặt tên “Xem chi tiết”. Ghi tháng, năm, phạm vi và trạng thái ngay tại nút khoá | Tháng 11 có 62 chưa huỷ = 60 dùng + 2 loại + 0 chưa đánh giá. Một điểm huỷ nằm riêng. Chuyển từ tháng 12 chưa ký về tháng 11 đã khoá phải cập nhật đúng nút và nháp. Thử thêm ca có điểm chưa đánh giá và CV trống theo F05 |
| [GD02 · Nhập QC & Biểu đồ](giao-dien.md#the-02) · `entry/EntrySheet.tsx`, `EntryPointsPanel.tsx`, `EntryTree.tsx` | Ưu tiên ngày, ô nhập và kết luận khi khung 672 px. Cho mở ghi chú bằng nút có nhãn và dấu đã có nội dung. Giải thích W(A) là đạt kèm cảnh báo qua chuột và bàn phím. Không buộc thu danh mục để đọc kết luận | Thử hai và ba mức, nhiều lần chạy, tên lô dài, ghi chú dài và cảnh báo liên mức. Tìm “glu”, đổi 7 ngày, thu và mở danh mục, quay lại từ ghi chú vẫn đúng ô. Điều hướng phím không ghi nhầm điểm |
| [GD01 · Tổng quan](giao-dien.md#the-01) · `DashboardPage.tsx`, `dashboard/ShiftWork.tsx`, `DeviceOverview.tsx`, `QcProgress.tsx` | Tách “Hôm nay chưa chạy” khỏi “Cảnh báo gần nhất” kèm ngày. Nhóm nhắc theo đúng ID lô, hiển thị riêng từng lý do, số đối tượng và số việc. Từng lý do có đích mở riêng theo quyền và quy ước N4 | Ngày 30/12 có 0/2 máy đã chạy vẫn giải thích cảnh báo ngày 25/12. Mở Urea mức 2 đến AU480-A, BIO-2611, ô 18.97 đúng ngày. Hai lý do trên một lô không bị mất hoặc nhân đôi. Hai lô trùng tên khác ID không bị gộp |

<a id="g3"></a>

## G3 · Cấu hình và quản trị

| Mã và vị trí | Thay đổi dự kiến | Nghiệm thu trên dữ liệu thử |
|---|---|---|
| [GD11 · Cấu hình chung](giao-dien.md#the-11) · `ManagePage.tsx`, `manage/TargetsTab.tsx`, `TestsTab.tsx`, `TeaRefsTab.tsx` | Phân nhóm tám mục theo tác vụ. Đổi “4 / 2” thành “4 lô · 2 nhóm”. Chỉ dẫn có thể ẩn theo trình tự máy → xét nghiệm → Panel → nhóm lô → Mean/SD. Đặt số đã gán cạnh mức và chỉ rõ nguồn, đơn vị TEa | Chuyển mức 1 sang 2 hiển thị BIO-2611-L2 và 5/5 đã gán. Lưu chỉ tác động mức đã chọn. Ẩn hướng dẫn không chặn người dùng cũ. Thử thiếu cấu hình và lệch đơn vị F02 |
| [GD12 · Người dùng](giao-dien.md#the-12) · `UsersPage.tsx`, `users/UserEditorModal.tsx`, `users/user-access.ts` | Danh sách và biểu mẫu dùng cùng mẫu số theo vai trò. Nếu nêu tổng 14 thẻ, giải thích đó là toàn ứng dụng. Tách sửa thông tin khỏi đặt lại mật khẩu, khoá, xoá. Hiện việc cần bàn giao từ N4.4 | KTV mẫu ở cả hai nơi đều là 9/10 thẻ theo vai trò. Đổi vai trò cập nhật đúng mẫu số và quyền nghiệp vụ. Thử huỷ, khoá khi còn việc và chặn xoá. Không tự cấp thêm quyền |
| [GD13 · Nhật ký hoạt động](giao-dien.md#the-13) · `AuditPage.tsx` | Thêm lọc hành động hoặc phân hệ. Tóm tắt phần thay đổi, mở chi tiết F07 và sao chép mã phiên bản. Tách số kết quả lọc khỏi số dòng đã kiểm tra toàn nhật ký. Ghi rõ phạm vi xuất CSV và lưu trữ | Trên dữ liệu mẫu gốc, tìm Glucose cho 162 dòng, 4 trang trong 1.016 dòng. Thử mã lô GLU-R-1126, kết hợp bộ lọc, xoá lọc, dòng cũ không có chi tiết. Số liệu kiểm tra toàn nhật ký giữ đúng phạm vi |
| [GD14 · Cài đặt & Kết nối](giao-dien.md#the-14) · `SettingsPage.tsx`, `settings/AutoBackupPanel.tsx`, `ReminderPanel.tsx` | Thêm mục lục cho 9 nhóm. Đưa chế độ vận hành, lần sao lưu gần nhất, nguồn, lỗi và kết nối lên đầu. Tách “Xoá sạch dữ liệu” khỏi sao lưu và nhật ký lỗi. Giải thích khi bị khoá và chức năng chỉ có trên Electron | Mở ngay LIS bằng mục lục, quay lại không mất nháp. Thử sao lưu thành công, lỗi, chưa chạy và không xác minh được nguồn F09 và F10. Phân biệt xem trước và Electron. Kiểm tra trạng thái khoá và huỷ xác nhận trên dữ liệu tạm, không xoá dữ liệu thật |

<a id="nghiem-thu"></a>

## Nghiệm thu cuối và phát hành thử

### Ma trận kiểm tra giao diện

| Chiều kiểm tra | Phạm vi tối thiểu đề xuất | Bằng chứng |
|---|---|---|
| Kích thước | 1280 × 720 như lần rà soát, thêm 1366 × 768 và 1920 × 1080. Mở và thu thanh bên. Thử tỉ lệ hiển thị 100% và 125% với các bảng, cửa sổ và màn hình hẹp | Ảnh trước và sau cùng một bộ dữ liệu, ghi kích thước thực của khung và phần bị tràn |
| Vai trò và môi trường | Quản trị, KTV đủ hoặc thiếu quyền và chỉ xem. Bản xem trước dùng để kiểm tra bố cục. Kiểm tra ghi, mở lại, in và phục hồi trên Electron thử nghiệm. Kiểm tra đồng thời trên máy chính và trạm LAN với chức năng có hỗ trợ | Vai trò, môi trường, thao tác được phép, thao tác bị chặn và kết quả lưu |
| Dữ liệu | Trống, đang tải, lỗi, danh sách dài, ký tự tiếng Việt, tên và mã dài, số 0 và số thiếu. Thử đang nhập, đã chốt, bị huỷ, đã ký, khoá kỳ và dữ liệu vừa thay đổi | Không hiện nhầm hồ sơ cũ. Lỗi có cách quay lại. Không mất nháp hoặc phát sinh ghi ngoài ý muốn |
| Bàn phím và khả năng đọc | Dùng Tab, Shift+Tab, Enter, Esc và phím điều hướng phù hợp. Kiểm tra điểm tập trung sau đóng hộp thoại, nhãn cho nút biểu tượng, giải thích trạng thái không phụ thuộc màu | Hoàn thành thao tác chính không cần rê chuột. Chuyển vùng không tự lưu hoặc xác nhận hành động nhạy cảm |
| Liên thẻ và bản xuất | Lặp năm luồng nghiệp vụ sau G3. So dữ liệu lưu, màn hình, xem trước và từng loại tệp có hỗ trợ trên chính bộ ca đó | Cùng đơn vị, tình trạng, phạm vi, chữ ký và điều kiện kết luận. Số phải khớp khi cùng tập dữ liệu |

### Trình tự bàn giao

1. **Theo từng đợt.** Gắn mã F, S hoặc GD vào thay đổi và kiểm thử liên quan. Cập nhật [quy trình vận hành](<../../Vận hành/Quy trình sử dụng QC Lab.md>) và tài liệu kỹ thuật khi hành vi đã thay đổi. Giữ nguyên hai báo cáo ban đầu làm mốc.
2. **Trước phát hành thử.** Kiểm tra `design-system.test.mjs`, `jsx-design-values.test.mjs`, bộ kiểm thử phân hệ và luồng Electron. Chạy `npm run verify-release` theo cấu hình dự án. Dùng `npm run test:performance` khi thay cách đọc kỳ Sigma, nhật ký hoặc tồn kho. So thời gian và số truy vấn trên cùng tập dữ liệu trước và sau. Chạy lại `npm run validate` trên bản bàn giao nếu thay đổi phần tính toán.
3. **Chạy thử tách biệt.** Nâng cấp bản sao, đối chiếu dữ liệu trước và sau, thử phục hồi. Phụ trách PXN xác nhận các quyết định SOP, kết quả thử và rủi ro còn lại. Không đưa dữ liệu mẫu hoặc các thay đổi cấu hình thử vào môi trường vận hành.
4. **Dừng và quay lui nếu cần.** Dừng mở rộng khi có sai kết luận, sai phạm vi lô, mất phiên bản, sai bản ký, mất bản sao hoặc ghi dữ liệu ngoài quyền. Giữ bản hiện tại và bằng chứng lỗi. Chỉ dùng lại ứng dụng cũ khi tương thích lược đồ. Nếu phải phục hồi bản trước, kiểm tra trên bản sao cách ly và đối chiếu mọi phát sinh từ mốc sao lưu trước khi quyết định chuyển lại. Không ghi đè trực tiếp dữ liệu phát sinh.
5. **Sau triển khai.** Kiểm tra lại ở ca QC đầu tiên, lần sao lưu đầu, lần thay báo cáo ngoại kiểm, lần đổi lô và kỳ ký tháng tiếp theo. Mở lại hạng mục nếu kết quả khác điều kiện nghiệm thu. Nếu chưa phát sinh tình huống thực tế, ghi “chưa quan sát” và giữ bằng chứng mô phỏng riêng.

<a id="ket-qua-n1-n3"></a>

### Kết quả triển khai N1–N3 · 30/12/2026

Các lựa chọn dưới đây được áp dụng trong mã và cần PXN xác nhận khi nghiệm thu.

- **Q1 · TEa theo đơn vị.** Khi đơn vị trùng văn bản CLIA thì dùng thẳng giới hạn gốc ([42 CFR 493.931](https://www.ecfr.gov/current/title-42/section-493.931), [493.933](https://www.ecfr.gov/current/title-42/section-493.933)). Ngoài ra chỉ đổi tiền tố của cùng một đơn vị, ví dụ µmol/L và mmol/L. Không khớp đơn vị hoặc thiếu Mean thì chưa có TEa và nêu lý do. Không lấy riêng vế phần trăm. Urê mg/dL để trống vì văn bản tính theo nitơ urê.
- **Troponin ng/L.** Giới hạn CLIA 0,9 ng/mL tương đương 900 ng/L nên TEa% rất rộng ở nồng độ thấp. PXN dùng xét nghiệm độ nhạy cao nên khai TEa riêng.
- **Q2 · Mã lô.** Khi so sánh, bỏ khác biệt hoa thường, khoảng trắng thừa và dạng Unicode. Giữ số 0 đầu, dấu nối và mã gốc trên nhãn. Hai lô đã có sẵn trong dữ liệu cũ vẫn tách riêng tồn và lịch sử.
- **Phạm vi so sánh.** Hồ sơ liên kết kho phải chọn xét nghiệm áp dụng trước khi chốt. Mỗi xét nghiệm gắn với đúng một máy. Hồ sơ đã chốt trước đây vẫn xem được nhưng không dùng để ghi sự kiện đổi lô mới. Cần lập hồ sơ khác.
- **Tệp sao lưu cũ.** Bản có tên kiểu cũ, chưa có mã nguồn, không được tự dọn. Quản trị viên xem và xoá tay khi không còn cần. Đổi tên máy cũng để lại các bản mang tên cũ.
- **Hồ sơ đã lưu.** Không tự sửa quyết định NCE, kỳ Sigma, sự kiện hay nhật ký cũ. Các lần sửa trước nâng cấp không khôi phục được giá trị cũ.

Các phép thử dùng dữ liệu mô phỏng và thư mục tạm. Chưa thử trên thư mục mạng thật và chưa rà hồ sơ thật bị ảnh hưởng theo N0.3. Năm luồng ở mục [nghiệm thu nghiệp vụ](#duyet-nv) đã chạy, xem [kết quả](#ket-qua-nam-luong).

| Kiểm tra | Kết quả ngày 30/12/2026 |
|---|---|
| `npm test` | 1.592/1.592 ca đạt |
| `npm run validate` | 71/71 ca, 947 phép kiểm đạt |
| `npm run typecheck`, `npm run lint`, `npm run build` | Đạt |
| 108 tệp kiểm thử trên app Electron | 218/220 ca đạt khi chạy ba luồng song song. Hai ca quá thời gian chờ (kiểm kê, lịch ngoại kiểm) đạt khi chạy riêng |

<a id="ket-qua-nam-luong"></a>

### Kết quả năm luồng nghiệp vụ · 30/12/2026

Chạy qua hàm ghi và hàm đọc thật của máy chính, trên SQLite tạm và dữ liệu mô phỏng. Có 97/98 phép kiểm đạt. Kịch bản là bản tạm, chưa đưa vào `app/tests/`. Lượt này không bấm trên giao diện và không dùng hai máy thật. Tình huống nhiều máy trạm được thử bằng tín hiệu đổi dữ liệu và phiên bản cũ gửi lại.

| Luồng | Phép kiểm đạt | Kết quả thực tế |
|---|---|---|
| 1 · Nhập QC đến Sigma | 23/23 | Nhập bù 105 ngày 05/10 thiếu lý do bị từ chối. Có lý do thì ngày 06/10 đổi từ cảnh báo sang loại do 2-2s, cả hai mức bị loại trong tháng. Nhóm theo lô vẫn nêu điểm chưa xử lý cho tới khi NCE được người khác duyệt đóng. Thêm điểm sau khi ký thì bản ký được báo là đã cũ. Kỳ khoá chặn nhập và huỷ |
| 2 · Cấu hình đến NCE | 15/15 | Glucose 40 và 100 mg/dL cho TEa CLIA 15% và 8%. Đổi nguồn TEa ở máy A không đổi máy B hoặc kỳ đã lưu. Thay mẫu ngoại kiểm hoặc đổi nguyên nhân NCE thì kỳ hiện nguồn mất hiệu lực, dừng gợi ý và giữ số cũ |
| 3 · Kho đến Nhật ký | 22/22 | Hồ sơ không liên kết, trùng mã lô của mặt hàng khác, không đạt, sai máy hoặc sai xét nghiệm đều không ghi được đổi lô. Hồ sơ hợp lệ và miễn có lý do thì ghi được. Hai chiều khớp ID, tồn kho không đổi |
| 4 · Tổng quan đến Phân công | 17/18 | Nhắc việc, thu quyền, khoá tài khoản và bàn giao đúng. **Chưa đạt** ở phần không tiết lộ nội dung thẻ bị giới hạn, xem F11 |
| 5 · Sao lưu đến Phục hồi | 20/20 | Dữ liệu tạo bằng bản `77ec9f58` mở bằng bản mới giữ nguyên từng dòng. Lược đồ 31 nâng lên 32 được. Sau phục hồi, số liệu, chữ ký, quyết định, bản in tháng, Excel và phiếu so sánh khớp bản lưu |

**F11 · Hồ sơ NCE lộ cho người không có quyền Khắc phục sự cố · Đã sửa 31/12/2026.** Trước sửa, KTV đã bị thu quyền vẫn đọc được `nce:list`. Kênh này trả cả dòng hồ sơ, gồm mô tả, xử lý tức thời và nguyên nhân. Với hồ sơ quá hạn hoặc đến hạn rà soát mà không gắn xét nghiệm, Tổng quan còn dùng mô tả làm tiêu đề. Lỗi có từ trước đợt sửa này. Sau sửa, `nce:list` cần quyền Khắc phục sự cố. Tổng quan dùng `nce:listSummary`, chỉ trả mã hồ sơ, xét nghiệm, trạng thái, hạn và người phụ trách. Mô tả chỉ kèm khi người đọc mở được thẻ. Chạy lại luồng 4 đạt 18/18.

**Giữ theo quy tắc hiện hành.** Bảo trì làm sớm hơn mốc chưa làm hết nhắc cho tới khi quản trị dời mốc. Việc này chờ Q4.

### Mẫu theo dõi từng hạng mục

Dùng một dòng cho mỗi mã và mỗi lần kiểm tra lại. Chỉ chuyển sang “Đã nghiệm thu” khi có kết quả thực tế, bằng chứng và người xác nhận. Với quyết định giữ nguyên quy trình, ghi “Giữ theo SOP” kèm căn cứ và phần rủi ro còn lại.

| Mã | Phụ trách | Trạng thái | Phiên bản hoặc quyết định | Kết quả kỳ vọng và thực tế | Bằng chứng | Người duyệt và ngày |
|---|---|---|---|---|---|---|
| F01 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Sau `77ec9f58` | SD của chuỗi Bias không đổi bằng đúng 0, tín hiệu kỹ thuật không còn đảo chiều. Lưới 94 ca không còn ca sai | [precision-december](../../../app/tests/precision-december.test.mjs) | Chưa duyệt |
| F02 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Q1 chờ PXN xác nhận | Glucose 40 mg/dL cho TEa 15%. 75 và 100 mg/dL cho 8%. Creatinin 0,8 mg/dL cho 25%, bilirubin 0,8 mg/dL cho 50%. Urê mg/dL chưa tính được và nêu lý do | [sigma-tea](../../../app/tests/sigma-tea.test.mjs) | Chưa duyệt |
| F03 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Q2 chờ PXN xác nhận | Sai xét nghiệm, sai máy hoặc toàn máy đều bị máy chính từ chối. Cặp dùng chung nhiều máy được khai thì qua | [instrument-events](../../../app/tests/instrument-events.test.mjs) | Chưa duyệt |
| F04 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Sau `77ec9f58` | Mẫu ngoại kiểm bị thay hoặc loại thì giữ số đã lưu, hiện lý do và dừng gợi ý thiết kế QC | [sigma-eqa-bias](../../../app/tests/sigma-eqa-bias.test.mjs) | Chưa duyệt |
| F05 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Sau `77ec9f58` | 1.260 bộ ba có tổng bằng 0 đều cho Mean bằng 0 và không có CV | [precision-december](../../../app/tests/precision-december.test.mjs) | Chưa duyệt |
| F06 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Sau `77ec9f58` | U 6,8 và TEa 6,8 là trong giới hạn. Quét biên không còn ca sai | [precision-december](../../../app/tests/precision-december.test.mjs) | Chưa duyệt |
| F07 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Sau `77ec9f58` | Nhật ký ghi giá trị trước và sau của từng trường, từng cặp và phạm vi | [reagent-revisions](../../../app/tests/reagent-revisions.test.mjs) | Chưa duyệt |
| F08 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Q2 chờ PXN xác nhận | `GL-012` và `gl-012` là một lô ở cả ba thẻ. `012` và `12` vẫn là hai lô | [inventory](../../../app/tests/inventory.test.mjs) | Chưa duyệt |
| F09 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Sau `77ec9f58` | Hai tiến trình ghi chung thư mục, mỗi nguồn giữ đủ 7 bản | [auto-backup](../../../app/tests/auto-backup.test.mjs) | Chưa duyệt |
| F10 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Sau `77ec9f58` | Tệp đang chép của nguồn khác còn nguyên, nguồn chỉ dọn tệp dở của chính mình | [auto-backup](../../../app/tests/auto-backup.test.mjs) | Chưa duyệt |
| F11 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Phạm vi được duyệt 31/12/2026 | Người không có quyền Khắc phục sự cố chỉ thấy mã hồ sơ, xét nghiệm, trạng thái, hạn và người phụ trách. Danh sách đầy đủ bị máy chính từ chối | [users-review-december](../../../app/tests/users-review-december.test.mjs) · [access-gate](../../../app/tests/access-gate.test.mjs) | Chưa duyệt |
| S01 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | [Quyết định 31/12/2026](#quyet-dinh-n4), chưa có số SOP | Ca đối dấu và ca độ dốc 1,12 bị chặn ghi đổi lô cho tới khi quản trị viên ghi lý do. Ca lệch đều 1% ghi được như cũ | [reagent-stats](../../../app/tests/reagent-stats.test.mjs) · [instrument-events](../../../app/tests/instrument-events.test.mjs) | Chưa duyệt |
| N4.3 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | [Quyết định Q4](#quyet-dinh-n4) | Nhập 10, xuất 4, xuất nốt 6, tồn 0 vẫn nhắc. Dừng khi có hồ sơ, được miễn hoặc đã đảo hết phiếu xuất | [inventory](../../../app/tests/inventory.test.mjs) | Chưa duyệt |
| N4.6 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Kế hoạch N4.6 | Đổi nhiều luật ghi một phiên bản và một dòng nhật ký. Một luật sai thì không luật nào đổi. Bản đã cũ bị báo xung đột và giữ nháp. Khôi phục đúng theo số mức | [rule-config-history](../../../app/tests/rule-config-history.test.mjs), [rule-draft](../../../app/tests/rule-draft.test.mjs) | Chưa duyệt |
| N4.7 | Chưa phân công | Đã sửa mã, chờ nghiệm thu | Kế hoạch N4.7 | Gợi ý hồ sơ cùng số lô không ghi gì. Lọc loại hành động đủ kết quả trên nhiều trang, kiểm chuỗi và xuất vẫn trên toàn nhật ký | [reagent-lot-matches](../../../app/tests/reagent-lot-matches.test.mjs), [audit-query-sql](../../../app/tests/audit-query-sql.test.mjs) | Chưa duyệt |
