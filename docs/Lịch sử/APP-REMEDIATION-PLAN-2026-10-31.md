# Kế hoạch khắc phục sau đánh giá tổng thể — 31/10/2026

Các mã phát hiện (N1, A2, U1…) lấy từ [báo cáo ngày 31/10/2026](APP-REVIEW-2026-10-31.md).
Kế hoạch chia thành **gói việc** (GV). Mỗi gói có thể được rà soát và đưa vào Git riêng,
kèm ca kiểm thử hồi quy trong [thư mục kiểm thử](../../app/tests/).

Ước lượng: **S** ≤ nửa ngày · **M** 1–2 ngày · **L** 3 ngày trở lên (gồm cả test).

Nguyên tắc chung cho mọi gói:

- Mọi ghi dữ liệu mới vẫn đi qua `writeCommand()`; thay đổi schema thêm bước
  migration kế tiếp (hiện là 7 → 8…), không sửa bước đã phát hành.
- Quyết định nghiệp vụ lấy căn cứ từ ISO 15189:2022, CLSI C24-Ed4, Westgard và
  các quyết định đã chốt (D-03 "không hồi tố"…), ghi căn cứ ngay trong gói.
- Gói chạm tệp đang có thay đổi EQA chưa commit (`operations.ts`,
  `eqa-handlers.ts`, `preload.ts`, `qc-api.d.ts`) chỉ bắt đầu sau khi phần EQA
  đó đã được commit.

## Tổng quan và thứ tự

| Gói | Nội dung | Phát hiện | Ưu tiên | Ước lượng | Phụ thuộc |
|---|---|---|---|---|---|
| GV0 | Enter trong danh sách `select` | U1 | P0 | S | — |
| GV1 | Quyền cấu hình tiêu chí QC | N1, N3, N8 | P0 | M | — |
| GV2 | Kết luận QC không hồi tố | N2 | P0 | L | sau GV1 |
| GV3 | Toàn vẹn nhật ký | A2, A7, A8 | P0 | M | — |
| GV4 | Huỷ điểm của run bị loại + xem xét định kỳ dữ liệu QC | N4, ISO 7.3.7.2 | P0 | M–L | sau GV1 |
| GV5 | Phiên và quyền truy cập — đã làm 02/11/2026 | A1, A3, A10, Q1 | P0 | M | — |
| GV6 | Đồng bộ Firebase an toàn | A4, A5 | P0 | M | — |
| GV7 | Sửa nghiệp vụ EQA | N5, N6 | P1 | S–M | sau commit EQA |
| GV8 | Sửa nghiệp vụ Westgard, lô, dải | N7, N9–N12, N14 | P1 | M | sau GV2 |
| GV9 | Modal, focus, màu | U2–U6 | P1 | M | sau GV0 |
| GV10 | Đóng gói, phát hành, phụ thuộc | Q3, A9 | P1 | M | cần chứng chỉ ký số |
| GV11 | Dọn chất lượng mã và giao diện | Q2, Q4–Q8, U7–U12, A6, A11 | P2 | dần dần | — |

Các gói chạy song song được (không chạm cùng tệp): **GV0, GV1, GV3, GV6**.
GV2 và GV4 cùng chạm luồng Westgard/nhập điểm với GV1 nên đi sau GV1.

## GV0 — Enter trong danh sách `select` (U1, P0, S) — đã làm 31/10/2026

- **Vấn đề:** từ commit `86b3dbc`, Enter khi danh sách đang mở phát ra từ
  `OPTION` và lan lên `Modal`, làm bấm nút Lưu.
- **Đã làm:** bộ lọc phím Enter tách thành hàm thuần `modalEnterSubmits()`
  (`renderer/lib/modal-enter.ts`), thêm cổng loại trừ `OPTION`. Enter trên ô
  `SELECT` đang đóng vẫn lưu form như trước. `DialogHost.tsx` không tự xử lý
  Enter nên không cần sửa.
- **Test:** `app/tests/modal-enter.test.mjs`.

## GV1 — Quyền cấu hình tiêu chí QC (N1, N3, N8, P0, M)

- **Căn cứ:** ISO 15189:2022 6.2.3 (phân quyền nhân sự cho từng hoạt động),
  7.3.7.2 (tiêu chí chấp nhận QC do người có thẩm quyền đặt), CLSI C24-Ed4 (giới
  hạn kiểm soát dựa trên SD quan sát).
- **Đã làm (31/10/2026)** — chi tiết khác bản thiết kế đầu ghi ở cuối mục:
  1. Capability `qc.config` trong `domain/capabilities.ts` (danh sách chung cùng
     `nce.release`/`nce.approve`, cột `users.capabilities_json`, không cần
     migration). Admin mặc nhiên có; cấp riêng ở trang Người dùng, mục "Quyền
     nghiệp vụ". Tên IPC `setUserNceCapabilities` giữ nguyên.
  2. Cổng `requireQcConfig(db)` (`ipc/shared.ts`) đọc capability từ CSDL ở mỗi
     lần ghi, áp cho `applyLabRange`, `revertManufacturerRange` (trang Nhập QC)
     và `saveTeaConfig` (trang Six Sigma). Giao diện khoá nút/ô và nói rõ lý do.
  3. `saveRuleAction` chuyển sang `admin`, cùng mức `saveRuleScope`; lưu lại y
     nguyên giá trị cũ là `noChange`.
  4. Nhật ký ghi trước → sau cho hành động luật, dải QC, hoàn dải, TEa Six
     Sigma, phân quyền. Lập dải ghi thêm dải đề xuất, mức lệch của Mean/SD tay
     (`manualRangeDeviation`, cảnh báo khi SD tay > 1,5 × SD quan sát hoặc Mean
     dời > 1 SD — ngưỡng nội bộ), căn cứ cổng sai số hệ thống và Bias đối chiếu
     so với Mean nhà sản xuất. Modal lập dải hiện cảnh báo tương ứng.
  5. Hồ sơ TEa PXN có trường `sourceUrl` (chỉ nhận http/https), **bắt buộc**
     với "Nguồn khác đã thẩm định". EFLM chỉ coi là đã truy vết khi có ngày tra.
- **Khác thiết kế đầu, và lý do:**
  - Không mở các thao tác TEa đang `admin` cho người có `qc.config`: chúng nằm
    ở trang Cấu hình chung vốn chỉ admin vào được, mở ở main là nới quyền vô ích.
  - Bias ở cổng sai số hệ thống vẫn do người dùng nhập: đó là số đo ngoài app
    (ngoại kiểm, vật liệu chuẩn sau hiệu chuẩn), main không tính lại đúng nghĩa
    được. Giờ chỉ người có `qc.config` nhập, và main ghi kèm Bias đối chiếu.
  - Không thêm ô "lý do riêng" cho Mean/SD tay vượt ngưỡng (sẽ phải sửa
    `qc-api.d.ts` đang có thay đổi EQA chưa commit); mức lệch và nhãn "VƯỢT
    NGƯỠNG CẢNH BÁO" được ghi thẳng vào nhật ký.
  - EFLM chỉ cần ngày tra (không đòi tên xét nghiệm EFLM): ô tên ở trang Six
    Sigma mặc định hiện tên xét nghiệm, để trống hiểu là tên đó.
- **Test:** `app/tests/qc-config-permissions.test.mjs` (9 ca); cập nhật
  `role-gating.test.mjs` (KTV không còn đổi được hành động luật) và SG05 trong
  `sigma-review-regressions.test.mjs` (EFLM cần ngày tra).

## GV2 — Kết luận QC không hồi tố (N2, P0, L) — đã làm 02/11/2026

**Đã làm (khác phương án gốc bên dưới ở mốc hiệu lực):**

- Bảng `rule_config_history` (migration 8): mỗi lần đổi cấu hình luật chung
  (`saveRuleSetting`, `resetRuleSettings`) hoặc của một xét nghiệm (`saveRuleAction`,
  `saveRuleScope`) ghi một phiên bản trong cùng transaction; phạm vi chưa có lịch sử
  thì ghi trước cấu hình cũ làm dòng gốc, nên không cần nạp sẵn. Lưu lại đúng cấu
  hình đang dùng không ghi gì (`noChange`), kể cả "Khôi phục mặc định" khi đã là
  mặc định.
- **Mốc theo thứ tự nhập, không theo ngày.** Cột mới `qc_points.entry_seq` (trigger
  tự đánh số cho mọi đường chèn, kể cả phục hồi backup cũ). Lần chạy được đánh giá
  bằng phiên bản đang hiệu lực lúc điểm đầu tiên của nó được nhập. Lần chạy đã có
  lúc đổi — kể cả của hôm nay — giữ kết luận; lần chạy nhập sau thời điểm đổi dùng
  cấu hình mới, kể cả nhập lùi ngày. Lý do bỏ "hiệu lực từ ngày": (1) không có giờ
  nhập điểm, nên mốc theo ngày vẫn đổi kết luận các lần chạy đã có trong ngày đổi;
  (2) phòng xét nghiệm thường cấu hình luật trước rồi mới nhập dữ liệu cũ — bộ thẩm
  định làm đúng như vậy và hỏng toàn bộ khi thử mốc theo ngày.
- Không chặn theo kỳ đã khoá: không lần chạy đã có nào đổi kết luận, nên kỳ đã khoá
  không bị chạm. Điều này chỉ đúng khi đổi LUẬT. Đổi DỮ LIỆU (huỷ điểm, nhập lùi
  ngày) vẫn đổi được kết luận lần chạy khác, nên ngày 09/11/2026 đã thêm cổng
  riêng: chặn khi chạm kỳ đã khoá, đòi lý do khi đổi trạng thái loại bỏ (xem
  [các ca hồi quy N26–N28](../../app/tests/retro-run-conclusion.test.mjs)).
- `evaluateQcSets()` vẫn là nguồn duy nhất, không lưu kết luận: với mỗi phiên bản,
  engine chạy trên chuỗi tới lần chạy cuối của phiên bản đó và chỉ lấy kết luận cho
  lần chạy thuộc phiên bản. Không đổi chữ ký `isOn`/`actionOf` của engine như dự
  kiến. `testRuleActionOf(db, testId, run)` và cột "Vi phạm loại bỏ" của Nhập QC dùng
  phiên bản của đúng lần chạy; `nceSuspectChain` dùng phiên bản của lần chạy khởi đầu.
- Nhật ký và lời nhắc ở panel luật chung (Westgard) và "Cấu hình Westgard nâng cao"
  (Sửa xét nghiệm) ghi `NOT_RETROACTIVE_NOTE`.
- **Chưa làm:** lý do bắt buộc khi đổi luật và màn hình lịch sử cấu hình. Cần hộp
  thoại nhập lý do và đổi chữ ký 4 kênh IPC; gom vào GV9 (modal). Lịch sử đổi luật
  hiện xem ở Nhật ký hoạt động (có người, giờ, trước → sau).
- **Test:** `app/tests/rule-config-history.test.mjs`; ca thẩm định WG-32 (bước mới
  `setRule` của `run-validation.mjs`); WG13 kiểm lịch sử cũng được huỷ khi ghi nhật
  ký lỗi. `westgard-handlers` và `westgard-multi-lot` khẳng định điểm cũ giữ kết luận
  rồi bỏ lịch sử để tiếp tục kiểm cách nối cấu hình vào engine.

**Phương án gốc (31/10/2026):**

- **Căn cứ:** ISO 15189:2022 8.4 (tính toàn vẹn hồ sơ); quyết định D-03 (không
  hồi tố); khoá kỳ báo cáo phải bất biến.
- **Phương án — cấu hình luật có hiệu lực theo ngày:**
  1. Migration 8: bảng `rule_config_history(id, scope, rules_json, scopes_json,
     effective_from, changed_by, changed_at, reason)` với `scope` là `'global'`
     hoặc `test_id`. Nạp sẵn một dòng từ cấu hình hiện hành với
     `effective_from = ''` (áp cho mọi dữ liệu cũ).
  2. Mọi thay đổi luật ghi một dòng mới với `effective_from` = ngày làm việc
     hiện tại (theo giờ địa phương, D-13), **không cho chọn ngày lùi**; bắt buộc
     lý do. Không cho `effective_from` rơi vào kỳ đã khoá.
  3. Engine: đổi chữ ký `isOn(rule)` / `actionOf(rule)` thành
     `isOn(rule, i)` / `actionOf(rule, i)`. Tầng `db/westgard-evaluation.ts` dựng
     dòng thời gian cấu hình và chọn cấu hình theo ngày của điểm `i`. Luật đếm
     chuỗi vẫn nhìn lại các điểm trước, nhưng quyết định của điểm `i` dùng cấu
     hình hiệu lực tại điểm `i`.
  4. Bộ đệm tóm tắt Westgard huỷ theo cả `rule_config_history`.
  5. Trang Westgard và modal xét nghiệm hiện "Cấu hình hiệu lực từ …" và lịch sử thay đổi.
- **Vì sao không chọn lưu snapshot kết luận từng run:** snapshot phải được ghi
  lại mỗi khi điểm trước đó bị huỷ hay sửa, dễ lệch với engine; còn cấu hình theo
  ngày giữ engine là nguồn duy nhất và tính lại luôn ra cùng kết quả.
- **Test:** đổi 1-3s sang "Cảnh báo" hôm nay không đổi kết luận của run hôm qua;
  thay đổi không được rơi vào kỳ đã khoá; thêm ca vào bộ thẩm định `app/validation/`.

## GV3 — Toàn vẹn nhật ký (A2, A7, A8, P0, M) — đã làm 02/11/2026

- **Căn cứ:** ISO 15189:2022 8.4.3 (lưu giữ hồ sơ), quy tắc dự án "không xoá cứng điểm QC".
- **Đã làm:**
  1. Bỏ `rotateAuditOverflow` (cùng `AUDIT_HARD_CAP`/`AUDIT_ROTATE_TO`): app không
     tự xoá dòng nhật ký nào. Ngưỡng 50.000 dòng nay là `AUDIT_SIZE_WARNING_ROWS`
     (`domain/audit-filter.ts`), chỉ để hiện lời nhắc "Lưu trữ nhật ký cũ" ở trang
     Nhật ký và panel Quản trị dữ liệu (Cài đặt). `backupStatus()` trả thêm
     `activityRows`. Kích thước gói Firebase không cần sửa thêm: `pushNow()` đã đo
     cỡ, cảnh báo khi gần giới hạn và từ chối kèm thông báo rõ khi vượt.
  2. `login(input, clientId)`: máy chính là `app-desktop`, máy trạm là `lan:<ip>`
     (cả phiên LAN mang `clientId` này, nên mọi dòng nhật ký của phiên ghi đúng
     máy). Đăng nhập sai ghi dòng "Đăng nhập thất bại" với lý do (sai mật khẩu /
     tài khoản không tồn tại / tài khoản bị khoá) và nơi thử, không ghi mật khẩu.
     Vì cột `client_id` không hiện ở trang Nhật ký hay CSV, nơi đăng nhập được ghi
     kèm trong phần chi tiết.
  3. Chế độ vận hành (`db/operation-mode.ts`, khoá `operationModeAt`/`operationModeBy`
     trong `app_meta`): bật ở Cài đặt → Quản trị dữ liệu, qua xác nhận + xác thực
     lại mật khẩu; không có thao tác tắt. Khi bật, `resetOperationalData` trả lỗi
     `operation-mode` và giao diện thay thẻ "Xóa sạch dữ liệu test" bằng trạng thái
     chế độ vận hành. Phục hồi backup và tải từ Firebase giữ lại cờ
     (`keepOperationMode`), để không thể tắt bằng cách nạp dữ liệu cũ hơn lúc bật.
- **Lệch so với phương án:** `enableOperationMode` nằm ở `settings-handlers.ts`
  (bảng thao tác nghiệp vụ, kênh `settings:enableOperationMode`, không mở qua LAN)
  thay vì handler backup, để bản xem trước chạy thật thay vì thêm một hàm
  "not-available" (test `browser-preview-coverage` canh ngưỡng này).
- **Test:** `app/tests/audit-integrity.test.mjs` (đăng nhập sai, `lan:<ip>`, chế
  độ vận hành, phục hồi backup cũ); `audit-handlers.test.mjs` mục 10 nay kiểm vượt
  ngưỡng không xoá dòng nào; `lan-http-server.test.mjs` kiểm `clientId` của máy trạm.

## GV4 — Huỷ điểm của run bị loại và xem xét định kỳ (N4, ISO 7.3.7.2, P0, M–L) — mục 1 đã làm 02/11/2026, mục 2 và 3 đã làm 03/11/2026

**Đã làm mục 1 (cùng N10 của GV8):**

- Huỷ điểm thuộc lần chạy bị loại (chính điểm Loại bỏ, hoặc mức khác của lần chạy
  vi phạm) cần lý do ≥ 10 ký tự với mọi loại huỷ (`rejectedRunVoidReasonError`,
  `voidReasonMinimum` ở `domain/entry-validation.ts`; modal Huỷ điểm báo trước và
  đòi cùng ngưỡng). Lần chạy đạt giữ quy tắc cũ. "Nhập sai dữ liệu" vẫn không mở NCE.
- Bằng chứng lưu bền trên chính điểm đã huỷ: cột `qc_points.void_rejection_json`
  (migration 9) = `{rules, rejectedLevels}`; nhật ký ghi "Thuộc lần chạy … bị loại
  (luật …), mức vi phạm …". Không dùng bảng sự kiện riêng: điểm đã huỷ không bao giờ
  bị xoá, nên nó là nơi giữ bằng chứng tự nhiên; biên bản xem xét (mục 2) đọc
  `voided=1 AND void_rejection_json<>''`. Điểm huỷ trước migration 9 để rỗng.
- **Mục 3 — đã làm 03/11/2026:** `lockPeriod` kiểm việc còn tồn của kỳ (`domain/period-review.ts`):
  lần chạy bị loại trong kỳ chưa có hồ sơ NCE (hàng chờ NCE dùng chung, `nceQueueRows`)
  và hồ sơ NCE chưa đóng có lần chạy trong kỳ (hồ sơ không có lần chạy, vd ngoại kiểm,
  xét theo ngày phát hiện). Còn tồn thì trả `period-open-items` kèm danh sách; người
  khoá xác nhận (`acknowledge: true`) mới khoá, nhật ký ghi "Khoá khi còn: …". Chọn
  cảnh báo có xác nhận thay vì chặn: CAPA có thể kéo dài quá một tháng mà báo cáo kỳ
  vẫn phải chốt. Test: `period-lock-review.test.mjs`.
- **Mục 2 — đã làm 03/11/2026:** khung "Biên bản xem xét QC tháng" ở trang Báo cáo.
  Main tổng hợp theo xét nghiệm × mức × lô (`report-handlers.ts`, `domain/monthly-review.ts`):
  số kết quả, dùng thống kê, bị loại, chưa đánh giá; Mean/SD/CV quan sát trên kết quả
  được chấp nhận so với Mean/SD/CV đích (ảnh chụp trên điểm mới nhất, đánh dấu khi đích
  đổi trong tháng), độ dịch Mean theo SD đích, Bias %; điểm huỷ và điểm huỷ thuộc lần
  chạy bị loại; hồ sơ NCE có lần chạy trong tháng. Kết luận Westgard lấy đúng nguồn của
  các trang khác (lô đang vận hành, lô cũ, lô song song). Không tự đặt ngưỡng đạt/không
  đạt — tiêu chí do SOP của PXN. Người có `qc.config` ký: Đạt / Cần theo dõi / Cần hành
  động (hai mức sau bắt buộc nhận xét ≥ 10 ký tự); bảng `qc_month_reviews` lưu mỗi lần
  ký kèm ảnh chụp số liệu, ký lại thì giữ lịch sử. In PDF theo biểu mẫu mới
  "Biên bản xem xét QC tháng" (BM-XX-01). Khoá kỳ chưa có biên bản là việc còn tồn cần
  xác nhận. Test: `monthly-review.test.mjs`.
  Danh sách điểm đã huỷ ở Nhập QC chưa hiện dấu "lần chạy bị loại".
- **Test:** `app/tests/void-rejected-run.test.mjs`; `entry-handlers` thêm ca "nhập sai
  dữ liệu" điểm Loại bỏ thiếu lý do bị từ chối.

**Phương án gốc (31/10/2026):**

- **Căn cứ:** ISO 15189:2022 7.3.7.2 (xử lý khi IQC không đạt và xem xét dữ liệu
  QC định kỳ), 7.5/8.4 (sửa hồ sơ phải có lý do và người có thẩm quyền).
- **Phương án:**
  1. Khi huỷ một điểm có kết luận `rej` hoặc thuộc run bị loại: bắt buộc lý do
     ≥ 10 ký tự với mọi loại huỷ (kể cả "nhập sai dữ liệu"); lưu bền sự kiện "run
     bị loại đã được huỷ/nhập lại" để không còn phụ thuộc hàng chờ NCE tính lại.
     Loại "nhập sai dữ liệu" vẫn không mở NCE (đúng thiết kế hiện tại).
  2. Thêm **biên bản xem xét dữ liệu QC theo tháng**: tổng hợp CV, dịch Mean, run
     bị loại, các lần huỷ điểm của run bị loại, NCE còn mở; người có `qc.config`
     ký xem xét.
  3. `lockPeriod` cảnh báo (hoặc chặn) khi kỳ còn NCE mở hay run bị loại chưa
     được xem xét.
- **Tệp:** `domain/entry-validation.ts`, `ipc/entry-handlers.ts`,
  `VoidPointModal.tsx`, `ipc/report-handlers.ts`, trang Báo cáo; migration cho
  bảng sự kiện và biên bản xem xét.
- **Test:** huỷ điểm của run bị loại thiếu lý do bị từ chối; sự kiện vẫn còn sau
  khi nhập lại; khoá kỳ cảnh báo khi còn mục chưa xem xét.

## GV5 — Phiên và quyền truy cập (A1, A3, A10, Q1, P0, M)

**Đã làm 02/11/2026.**

- **Cổng quyền `ipc/access-gate.ts`, chạy trước mọi thao tác** (IPC máy chính, RPC LAN, bản
  xem trước):
  - đọc lại tài khoản từ CSDL ở mỗi lời gọi; tài khoản không còn hoặc đã khoá thì coi như
    chưa đăng nhập;
  - handler nhận vai trò mới nhất, không phải vai trò lúc đăng nhập;
  - chỉ 7 kênh công khai: `hasAnyUsers`, `currentUser`, `bootstrapAdmin`, `login`,
    `logout`, `getLoginBrand`, `log:clientError`;
  - chặn theo trang dựa trên `page-roles.ts`. Áp cho Nhật ký, Người dùng, các thao tác ghi
    của Cấu hình chung, Six Sigma, So sánh hoá chất, Ngoại kiểm, hồ sơ NCE chi tiết, Báo
    cáo, các thao tác ghi của Nhập QC và Cài đặt. Dữ liệu dùng chung nhiều trang (danh mục,
    điểm QC, tóm tắt Westgard, tóm tắt NCE, hồ sơ đơn vị) chỉ cần đăng nhập;
  - tài khoản đang phải đổi mật khẩu chỉ được đổi mật khẩu và đăng xuất.
- **Phiên LAN:** giữ dấu vân tay mật khẩu (`lan/session-check.ts`) và kiểm lại ở mỗi yêu cầu,
  kể cả luồng sự kiện.
  - Khoá, xoá tài khoản, đặt lại mật khẩu hay phục hồi bản sao lưu đều thu hồi phiên ngay;
    hạ quyền có hiệu lực ở yêu cầu kế tiếp.
  - Tự đổi mật khẩu giữ phiên đang dùng; các phiên khác của tài khoản đó bị thu hồi.
- **Bản đóng gói:** `devTools: false`, `Menu.setApplicationMenu(null)`, không nhận
  `QCLAB_DEV_SERVER_URL`.
- **Đổi mật khẩu:** thêm màn bắt buộc đổi mật khẩu (`ChangePasswordPage`). Trước đây cờ
  `must_change_password` có trong CSDL nhưng giao diện chưa hề có chỗ tự đổi mật khẩu. Nút
  "Đổi mật khẩu" của chính mình ở trang Người dùng dùng form tự đổi, không còn mở hộp "Đặt
  lại mật khẩu" của admin.
- **Client LAN (`lan/http-api.ts`):**
  - 401 thì về màn đăng nhập kèm lý do;
  - thao tác đọc lỗi (`readFailed`) thì ném lỗi;
  - màn đăng nhập không gọi RPC khi chưa có phiên;
  - mọi nơi nghe dùng chung một `EventSource` (Q2).
- **Test:** `access-gate.test.mjs`, `lan-session-revoke.test.mjs`, `lan-http-api.test.mjs`.
  E2E `lan.e2e.mjs` kiểm KTV mới phải đổi mật khẩu khi đăng nhập trên máy trạm.
- **Phần còn lại của A10, đã làm 03/11/2026:**
  - `importLisResult` chỉ lấy `messageId` từ client rồi đọc lại bản ghi từ hàng chờ
    `pending` của Gateway; bản ghi đã nhận hoặc bỏ ở máy khác trả `not-pending`;
  - đăng nhập bằng tên không tồn tại vẫn băm đủ vòng với một hash giả, nên thời gian trả
    lời như sai mật khẩu;
  - xác thực lại và tự đổi mật khẩu dùng chung bộ đếm theo tài khoản: 5 lần sai trong 15
    phút thì khoá 15 phút (`too-many-attempts`), cùng ngưỡng với đăng nhập LAN.
  - Test: `lis-handlers.test.mjs`, `auth-attempts.test.mjs`.

- **Phương án:**
  1. `LanSession` chỉ giữ `userId` và dấu vân tay `pass_hash`. Hàm
     `session(req)` của `lan/http-server.ts` (điểm vào duy nhất của mọi yêu cầu
     LAN) đọc lại người dùng mỗi lần: tài khoản không còn, đã khoá, hoặc mật khẩu
     đã đổi thì thu hồi phiên và trả 401; vai trò, quyền trang, capability lấy từ
     dòng mới đọc. Cách này phủ luôn trường hợp phục hồi backup.
  2. Thao tác đọc qua IPC/LAN phải gọi `ctx.actor()` (trừ `hasAnyUsers`,
     `getLoginBrand`); thêm cổng quyền theo trang ở main dựa trên `page-roles.ts`.
  3. Bản đóng gói: `Menu.setApplicationMenu(null)` (hoặc menu tối giản không có
     DevTools) và `devTools: false` khi `app.isPackaged`; bỏ nhận
     `QCLAB_DEV_SERVER_URL` khi đã đóng gói.
  4. Main chặn mọi thao tác trừ đổi mật khẩu khi `must_change_password = 1`.
  5. Client LAN (`renderer/lan/http-api.ts`): gặp 401 thì phát sự kiện hết phiên
     để app về màn đăng nhập; với thao tác đọc nhận `{ok:false}` thì ném lỗi.
     Dùng chung một `EventSource` cho mọi nơi nghe (Q2).
- **Test:** khoá tài khoản thì phiên LAN đang mở bị từ chối ngay ở yêu cầu kế
  tiếp; đọc khi chưa đăng nhập bị từ chối; test cho `createLanHttpApi`.

## GV6 — Đồng bộ Firebase an toàn (A4, A5, P0, M) — mục 1, 2, 4 đã làm 03/11/2026

**Đã làm 03/11/2026:**

- **Mục 1:** gói đẩy lên bỏ các khoá riêng của máy (`domain/cloud-backup.ts`,
  `MACHINE_LOCAL_META_KEYS`): cấu hình LIS Gateway kèm token, cấu hình/trạng thái
  Firebase. Bỏ trạng thái đồng bộ cũng làm hai máy cùng dữ liệu ra cùng checksum.
- **Mục 2 (khác phương án gốc):** máy cài mới cũng đã có admin vừa tạo, nên
  "máy đã có người dùng thì giữ `users`" sẽ làm mất danh sách nhân viên khi khôi
  phục. Thay bằng `mergeUsersForPull`: máy chưa có tài khoản nhận nguyên danh sách;
  máy đã có thì giữ nguyên tài khoản của máy (mật khẩu, vai trò, trạng thái), tài
  khoản chỉ có trên đám mây được thêm ở trạng thái **khoá** để admin xem rồi mở.
  Khoá riêng của máy không bị bản đám mây ghi đè. Nhật ký ghi số tài khoản giữ/thêm.
- **Mục 4:** `signIn` lấy cả refresh token; `client.refresh()` đổi token qua
  `securetoken.googleapis.com` khi idToken còn dưới 5 phút. Refresh token lưu mã hoá
  bằng `safeStorage` ở tệp `firebase-session.bin` (`sync/firebase-secret-store.ts`),
  ngoài CSDL, nên sao lưu tự động chạy tiếp sau khi mở lại app. Lỗi 400/401/403 khi
  đổi token: quên phiên, xoá tệp, trạng thái "Phiên đám mây đã hết hạn — cần kết nối
  lại"; lỗi mạng/5xx thì thử lại ở chu kỳ sau.
- **Mục 3 (ký HMAC) — tạm bỏ, người dùng chốt 03/11/2026:** cần thêm một mật khẩu ký
  của phòng trên mọi máy, và mất mật khẩu đó thì bản đám mây không tải về được.
  Rủi ro còn lại đã được giảm bằng: kéo về là thao tác admin có xác thực lại và luôn
  chụp bản an toàn trước; tài khoản không cài được qua đám mây (mục 2); quyền ghi
  Firebase giới hạn bằng Firebase Rules theo tài khoản của phòng. Xem lại khi có
  nhiều máy cùng ghi lên một mã phòng.
- **Test:** `firebase-security.test.mjs`.

**Phương án gốc (31/10/2026):**

- **Phương án:**
  1. Gói đẩy lên không chứa token LIS và các khoá bí mật trong `app_meta`.
  2. Khi kéo về máy **đã có người dùng**: giữ nguyên bảng `users` cục bộ, chỉ
     thay dữ liệu vận hành. Máy mới cài (chưa có người dùng) vẫn nhận `users` để
     dựng lại hệ thống.
  3. Ký gói bằng HMAC với khoá của phòng xét nghiệm (nhập khi kết nối, lưu bằng
     `safeStorage`); gói sai chữ ký thì từ chối kéo về.
  4. Lưu `refreshToken` bằng `safeStorage` và đổi token qua
     `securetoken.googleapis.com` trước mỗi lần đẩy; lỗi 401 báo rõ "phiên đám
     mây hết hạn, cần kết nối lại".
- **Tệp:** `sync/firebase-payload.ts`, `ipc/firebase-handlers.ts`,
  `domain/firebase-client.ts`, `db/table-io.ts`.
- **Test:** gói không chứa token; kéo về không đổi `users` ở máy đã có tài khoản;
  gói sai chữ ký bị từ chối; token được làm mới.

## GV7 — Sửa nghiệp vụ EQA (N5, N6, P1, S–M) — N5, N6 đã làm 03/11/2026

- **N5:** "Cần chú ý" xét **mọi mẫu** của đợt mới nhất của từng chương trình;
  dòng hiện kết quả nặng nhất, hợp mọi tín hiệu và số mẫu có tín hiệu.
- **N6:** "2/3 đợt" và "6 đợt liên tiếp" đếm đợt, không đếm mẫu: đợt vượt ±2
  khi có mẫu vượt; phía của đợt là dấu chung của mọi mẫu (mẫu trái dấu cắt
  chuỗi). Điểm J và |z| ≥ 3 vẫn theo từng kết quả. `enough` đếm số đợt của
  chương trình có đợt mới nhất. Chuỗi tách theo chương trình khi tính, sắp
  theo năm–số đợt, ngày báo cáo chỉ phân định khi số đợt trùng (số đợt luôn
  có, ngày có thể trống). Test: `eqa-series`, `eqa-handlers`.
- Chốt mâu thuẫn N-15 (Bias có dấu) với SG21 (RMS) trước khi nối Bias EQA vào Sigma.

## GV8 — Sửa nghiệp vụ Westgard, lô, dải (P1, M)

- **N7 — đã làm 03/11/2026:** `allowedRuleScopes(ruleId, levelCount)` chỉ trả phạm vi engine
  chạy được: kênh liên mức cần ≥ `scopeMin` mức đang vận hành; 2of3-2s có cả kênh
  trong-mức. Giao diện chỉ đưa các phạm vi đó, `saveRuleScope` từ chối phạm vi thiếu mức
  (`scope-needs-levels`). Cấu hình đã lưu không bị tự sửa ở bước đánh giá (không hồi
  tố, GV2); ô chọn vẫn giữ phạm vi cũ kèm nhãn "không chạy được" để lưu form không âm
  thầm đổi luật. Test: `rule-scope-levels.test.mjs`.
- **N9 — đã làm 03/11/2026:** `addPoint` chặn ngày sau hôm nay (giờ địa phương) và
  kết quả chạy sau hạn dùng của lô (đúng ngày hết hạn vẫn nhận). Điểm nhập lùi về
  trước lần đổi dải gần nhất lấy Mean/SD hiệu lực trong `[effectiveFrom, effectiveTo)`
  của `mean_sd_history_json` (`meanSdOnDate()`), nhật ký ghi dải đã dùng. Test:
  `entry-date-gates.test.mjs`.
- **N10 — đã làm 02/11/2026:** `evaluateRangeCandidate()` tính Mean/SD trên các
  lần chạy không bị loại, vẫn đòi n ≥ 20 và ≥ 20 ngày độc lập đếm trên chính các điểm
  được tính; lần chạy bị loại không còn chặn. Cảnh báo 1-2s vẫn được tính. Trang
  Nhập QC và hộp thoại lập dải ghi số điểm đã bỏ. Test: `range-workflow.test.mjs`.
- **N11:** Sigma chỉ cảnh báo khi đích đổi trong nhóm IQC, không đánh `unstable`.
- **N12 — đã làm 03/11/2026:** chấp nhận lô mới đòi mỗi xét nghiệm/mức có ≥ 10 kết
  quả chạy song song trên ≥ 10 ngày (giá trị tạm thời theo CLSI C24-Ed4/Westgard;
  đủ 20/20 thì lập dải PXN), không tính lần chạy bị loại (cùng nguyên tắc N10).
  Cổng đếm đúng cột song song của Nhập QC (`ipc/parallel-columns.ts`, dùng chung)
  theo Mean/SD ứng viên đang lưu; nhật ký ghi số liệu. Chuyển thẳng Dự kiến →
  Chấp nhận bị chặn vì chưa có dữ liệu. Test: `lot-acceptance-parallel.test.mjs`.
- **N13:** ngưỡng so sánh lô hoá chất lấy từ TEa của xét nghiệm, đánh giá theo từng mức nồng độ.
- **N14 — phần ngày hiệu lực đã làm 03/11/2026:** `applyLabRange`/`revertManufacturerRange`
  ghi ngày theo giờ địa phương. Còn lại: tiêu chí đợt EQA không đạt, CLIA Urea/pH.

**N8 — phần còn lại đã làm 03/11/2026:** bảng `tea_ref_versions` lưu ảnh chụp mỗi
lần lưu/xoá hồ sơ TEa PXN (hồ sơ có từ trước được chụp làm bản gốc ở lần sửa đầu),
hiện ở hộp sửa hồ sơ; ngày hiệu lực không được sau hôm nay (chỉ có một phiên bản
hiện hành); Bảng TEa tham chiếu gắn nhãn "Quá hạn xem xét" khi qua ngày xem lại.
TEa vận hành (cổng lập dải, EQA, danh mục xét nghiệm, Six Sigma) ưu tiên hồ sơ
PXN — `resolveOperationalTea()`. Test: `tea-ref-versions.test.mjs`, `operational-tea.test.mjs`.

## GV9 — Modal, focus, màu (U2–U6, P1, M) — phần U2, U3, U7 đã làm 02/11/2026

**Đã làm (U2, U3 và U7 vốn thuộc GV11):**

- `lib/layer-stack.ts`: một ngăn xếp lớp phủ (Modal, hộp xác nhận/xác thực lại,
  lịch chọn ngày) thay cho ba bộ nghe Esc riêng; Esc chỉ đến lớp trên cùng, bỏ qua
  khi ô bên trong đã tự xử lý (`preventDefault`), khi đang gõ dấu, khi danh sách
  `select` đang mở. Danh sách gợi ý tên xét nghiệm `preventDefault` khi tự đóng.
- `useFocusTrap`: chụp nút đã mở lớp ngay lần render đầu (trước khi React focus ô
  `autoFocus`), giữ focus nếu đã nằm trong lớp, nếu chưa thì focus ô nhập đầu tiên
  (không rơi vào ✕); đóng thì trả focus về nút đã mở.
- `Modal`: Esc, ✕ và bấm ra nền đi qua `decideModalClose()` (`lib/modal-close.ts`) —
  đang lưu thì bỏ qua, form đã sửa thì hỏi "Bỏ thay đổi chưa lưu?"; nút "Hủy/Đóng" ở
  chân form vẫn đóng thẳng. "Đã sửa" = có sự kiện `input`/`change` trong modal, hoặc
  `DateField` đổi ngày qua lịch (sự kiện `qc-field-edit`). `guardUnsaved={false}` cho
  modal thao tác tức thì (Hoá chất: chọn nhanh/phép so sánh/thêm hoá chất; Ảnh đại
  diện). Bấm ra nền khi lịch chọn ngày đang mở chỉ đóng lịch.
- `AsyncButton` + `useAsyncAction` (`components/AsyncButton.tsx`): khoá thao tác tới
  khi xong (kể cả hộp xác nhận/xác thực chen giữa), chặn cú bấm thứ hai trong cùng
  khung hình bằng ref, báo Modal đang bận. Áp cho Nhật ký (lưu trữ), Huỷ điểm, Lập dải,
  Mở khoá kỳ, 4 modal Sigma, 2 modal Người dùng và 7 form Cấu hình chung (máy, lô, nhóm
  lô, Panel, xét nghiệm, chuyển lô, 2 form TEa). NCE truyền `busy` sẵn có vào Modal.
  Hai modal EQA (nhập kỳ, huỷ kỳ) đã tự khoá nút nhưng chưa báo Modal — để nguyên vì
  phân hệ EQA đang được làm dở.
- **Test:** `app/tests/modal-layers.test.mjs`; e2e `app/e2e/modal-ux.e2e.mjs` (gõ ngay
  vào ô đầu, Esc trên hộp hỏi không đóng form, bấm ra nền hỏi, hai cú bấm Lưu liền chỉ
  tạo một máy, focus về nút mở, Esc khi lịch mở chỉ đóng lịch).
- **Ghi nhận ngoài phạm vi:** e2e `reload-count` đỏ từ trước (đã thử lại trên commit
  `7e615d3` và `16e1a0d`): nhập một điểm làm `entry:queryPoints` chạy 4 lần thay vì 2.

**U4 — đã làm 02/11/2026:** vòng focus 2px, nằm ngoài control 2px (`--focus-ring-offset`)
nên nút teal đặc vẫn thấy vòng trên nền trang (teal-500: 4,97:1 trên trắng, 4,63:1 trên
nền trang). Ô nhập liệu, `.datebox`, nút trong `.dayseg` và mọi thứ trong sidebar vẽ
vòng vào trong (`--focus-ring-offset-inset: -2px`) để không thành hai viền và không bị
khung cha cắt. Nền tối (sidebar, nút phân đoạn đang chọn) dùng `--focus-ring-on-dark` =
dark-accent (6,4–8,6:1). Test: `design-system.test.mjs`.

**U8 (thuộc GV11) — đã làm 02/11/2026:**

- Lỗi thao tác dùng `errorDialog()` (hộp thoại kiểu `error`, nền đỏ, `role="alertdialog"`)
  thay cho kiểu `warn` vàng; `warn` chỉ còn cho lưu ý/hướng dẫn ("Hãy tạo lô QC trước…").
  Lỗi trong khung trang (Nhập QC, Lập dải, Sigma, khoảng ngày báo cáo) dùng `alert rej`
  như NCE; `field-error` có `role="alert"`.
- Lưu thành công: `showToast()` (`state/toast-store.ts`, `components/ToastHost.tsx`) — dòng
  tự tắt 4–8 giây ở góc dưới phải, tối đa 3 dòng. Giữ hộp thoại cho thông báo phải đọc kỹ:
  đường dẫn backup/log/bản sao lưu, tải từ Firebase (có thể phải đăng nhập lại), bật chế
  độ vận hành, Mean/SD dự kiến (hướng dẫn bước tiếp).
- Hộp xác nhận: thao tác không xoá/không mất dữ liệu truyền `danger: false` (nút teal): đính
  chính ngày phát hiện, gắn lần chạy vào hồ sơ, vẫn lưu giá trị bất thường, khoá kỳ, ngắt
  Firebase, kích hoạt/dừng nhóm lô, đổi số lô. Mặc định vẫn là nút đỏ.
- **Test:** `app/tests/notifications.test.mjs`.

**U7 phần còn lại — đã làm 02/11/2026:** mọi cặp nhãn–ô trong `.field` có `htmlFor`/`id`
(trừ nhãn của cả bảng, ảnh xem trước, ô đệm); `DateField` tự sinh `id` khi không truyền.
Lưu thất bại: `lib/field-error.ts` + `lib/useInvalidField.ts` đổi mã lỗi của main (bảng mã
→ tên ô ở từng form: máy, xét nghiệm, lô, nhóm lô, Panel, chuyển lô, TEa, người dùng) thành
`aria-invalid` + `aria-describedby` tới dòng lỗi + focus vào ô; sửa ô thì tự gỡ. Viền đỏ
dùng `--danger-accent`. Test: `app/tests/field-error.test.mjs`, e2e `modal-ux.e2e.mjs`.

**U10 (thuộc GV11) — đã làm 02/11/2026:** `.qc-sheet` một sàn `min-width:780px` (bỏ sàn
1080/840px theo cửa sổ khiến 1366px cuộn ngang 340px, nay 40px); `.qc-sheet-wrap`
`max-height:max(360px,calc(100vh - 208px))` thay 574px; rule 1050px của sidebar dùng
`.app-shell:not(.nav-collapsed)` để thắng rule 1280px (trước cột vẫn rộng 196px), và
`AppShell` theo dõi `(max-width: 1050px)` để mục điều hướng có `title`/`aria-label` khi chỉ
còn icon. Test: `design-system.test.mjs`.

**U9 (thuộc GV11) — đã làm 02/11/2026:**
- Phân trang chung `components/Pagination.tsx` (Nhật ký, điểm QC trong Lịch sử, danh sách
  lô và nhóm lô). Bỏ `ListPagination` và CSS `.lot-list-pagination`/`.lot-page-*`. Chỉ hiện
  khi có từ hai trang.
- Thẻ số liệu chung `components/StatCard.tsx` (`.stat-card`) cho Tổng quan và So sánh hoá
  chất. Bỏ `.dash-kpi`, `.rc-stat-card`. Thẻ Sigma tô nền theo vùng nên vẫn riêng (U5).
- Dải tiêu đề panel cấp một dùng token `--panel-header-px` (= `--panel-padding`) thay cho
  14/16/20px: quy tắc chung, Tổng quan, Nhập QC, Westgard, Six Sigma.
- Ô ngày: `.datebox` `box-sizing:border-box;height:var(--control-h)`, ô bên trong `height:100%`.
  Trước khung cao 38px. Bỏ các chỗ trang đặt lại chiều cao ô ngày.
- Hộp trống tự dựng đã được luật `EmptyState` chặn từ trước.

Test: `design-system.test.mjs`.

**U11 (thuộc GV11) — đã làm 02/11/2026:**
- Bỏ khối `*::-webkit-scrollbar*` và token `--scrollbar-size`, `--scrollbar-thumb-hover`.
- 531 khai báo padding/margin/gap viết px trùng thang đổi sang `var(--space-*)`. Giá trị tính
  ra không đổi. Còn 13 giá trị lẻ ngoài thang (căn chỉnh quang học).
- Biểu đồ L-J, CUSUM, nhiều mức và So sánh hoá chất dùng chung `CHART_TEAL`
  (`lib/chart-colors.ts`, = `--teal-500`), thay ba mã teal khác nhau.

Test: `design-system.test.mjs`. `eqa.css` chưa đổi vì thuộc phần EQA đang làm.

**U12 (thuộc GV11) — đã làm 02/11/2026:**
- Dấu thanh đặt trên âm chính ở vần mở (QĐ 1989/QĐ-BGDĐT 2018): "Xoá", "Huỷ", "khoá", "hoá",
  "tích luỹ"… trong mã nguồn, chú thích và test.
- Chừa ra:
  - phần EQA;
  - `main/db/schema.ts`: SQL migration, tên migration đã ghi vào CSDL;
  - mẫu băm cố định của `sha256-parity`.
- Nhật ký cũ vẫn ghi "Hủy điểm QC": tìm kiếm so khớp đã bỏ dấu nên vẫn tìm thấy.
- "backup" → "bản sao lưu", "app" → "phần mềm", "dữ liệu test" → "dữ liệu thử",
  "Tìm test" → "Tìm xét nghiệm".
- Khu Khắc phục sự cố: nút đóng biểu mẫu đổi "Huỷ" → "Bỏ qua", hộp xác nhận dùng "Quay lại".
  Ở đây "Huỷ" là thao tác nghiệp vụ (huỷ hồ sơ, huỷ hành động).
- Tiêu đề trang theo nhãn menu: "Nhập QC & Biểu đồ", "So sánh hoá chất", "Cài đặt & Đám mây",
  "Người dùng".
- Còn lại: tên "kỳ/đợt/vòng" và chữ "app" trong EQA, làm sau khi commit phần EQA.

Test: `app/tests/vietnamese-text.test.mjs`.

**U6 — đã làm 02/11/2026.** Biểu đồ không còn dùng màu làm tín hiệu duy nhất (WCAG 2.2 mục
1.4.1); màu giữ nguyên.
- Hình theo kết luận (`lib/qc-marker.ts`): Đạt tròn, Cảnh báo tam giác, Loại vuông. Điểm không
  vào thống kê vì cả lần chạy bị loại vẽ rỗng cùng hình. Áp cho L-J một mức và nhiều mức. CUSUM
  vượt ngưỡng h cũng vẽ vuông.
- Biểu đồ nhiều mức tách mức bằng kiểu nét (liền, gạch, chấm); chú giải trên canvas vẽ đúng
  kiểu nét đó.
- L-J một mức ghi tên luật cạnh điểm Loại, tối đa hai luật. Nhãn đặt về phía giữa biểu đồ,
  nhãn đè lên nhau thì bỏ (tooltip vẫn có đủ luật).
- Chú giải HTML dùng chung `QcChartLegend` ở Nhập QC và Westgard (cả nhóm lô đã dừng).
  Bỏ CSS `.legend` của entry.css.
- Nhãn chú giải nói theo luật, không theo khoảng SD (người dùng duyệt 02/11/2026). "Trong ±2SD",
  "Cảnh báo 2–3SD", "Loại bỏ ngoài 3SD" đổi thành:
  - "Đạt · không vi phạm luật đang bật"
  - "Cảnh báo · vi phạm luật chỉ cảnh báo (thường là 1-2s)"
  - "Loại bỏ theo luật Westgard · kèm tên luật"

  Lý do: điểm trong ±3SD vẫn bị loại theo 2-2s/R-4s, còn 1-2s có thể cấu hình thành luật loại.
- Chưa làm: cam cảnh báo đậm hơn để đạt 3:1 (đổi sắc độ màu trạng thái, cần người dùng duyệt).
  Biểu đồ EQA dùng chung `QcChart` nên đổi hình theo, nhưng chưa có chú giải.

Test: `app/tests/qc-marker.test.mjs`.

**Còn lại của GV9:** U5 (màu Sigma): người dùng quyết định bỏ qua (02/11/2026).

**Phương án gốc:**

- `useFocusTrap`: nếu `activeElement` đã nằm trong modal (React đã focus ô
  `autoFocus`) thì giữ nguyên; trả focus về nút đã mở modal khi đóng.
- Ngăn xếp lớp: chỉ lớp trên cùng xử lý Esc; hỏi xác nhận khi đóng form đã sửa.
- Vòng focus 2px, offset dương, tương phản ≥ 3:1 trên cả nền teal.
- Đưa màu Sigma về token, dùng một bảng màu cho trang, biểu đồ, Excel, PDF; chữ
  tối trên nền vàng/cam.
- Biểu đồ Levey-Jennings: điểm Loại bỏ khác hình dạng với Cảnh báo; nhiều mức
  phân biệt bằng hình dạng/nét.

## GV10 — Đóng gói, phát hành, phụ thuộc (Q3, A9, P1, M)

- Nâng Electron lên bản vá mới nhất của dòng đang dùng; `npm audit fix` cho
  vite/zod; xử lý `exceljs`; ghim phiên bản Node ở CI và `engines`.
- Electron fuses (tắt RunAsNode, NODE_OPTIONS; bật kiểm toàn vẹn asar); kiểm
  `senderFrame` ở IPC; cửa sổ in PDF tắt JavaScript.
- Ký số bộ cài (cần chứng chỉ code-signing — quyết định mua thuộc về bạn), sau đó
  mới bật cập nhật tự động.

## GV11 — Dọn dần (P2)

Bật `noUnusedLocals` và `no-floating-promises`; tách test kiểu script khi sửa
tệp đó; gom ngưỡng độ dài lý do về hằng số dùng chung; gỡ export chết; đồng bộ
component (thẻ số liệu, phân trang, header panel, `EmptyState`); gắn nhãn
`htmlFor`; thống nhất chữ tiếng Việt ("Xóa/Hủy", "kỳ/đợt"); xử lý bố cục cửa sổ
1024–1366px; bỏ khối `::-webkit-scrollbar*` chết; neo hash nhật ký ra ngoài CSDL (A6).

## Cần bạn xác nhận

1. **Firebase dùng để làm gì?** Kế hoạch GV6 giả định Firebase vừa là sao lưu
   đám mây vừa để dựng lại máy mới cùng phòng xét nghiệm. Nếu bạn dùng nó để
   nhiều máy cùng ghi song song thì cần thiết kế lại phần xung đột.
2. **Chứng chỉ ký số (GV10)** có chi phí hằng năm; cần bạn quyết có mua không.
