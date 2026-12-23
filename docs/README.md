# Tài liệu QC Lab

## Tra cứu nhanh

| Tài liệu | Nội dung |
| --- | --- |
| [Hiện trạng và nguyên tắc phát triển](APP-PLAN.md) | Kiến trúc, nghiệp vụ hiện hành và quy ước sửa ứng dụng |
| [Hệ thiết kế](DESIGN-SYSTEM.md) | Token, thành phần giao diện và kiểm thử giao diện |
| [Thẩm định tính toán](VALIDATION.md) | Cách chạy bộ ca, đối chiếu đáp án và đọc biên bản |

## Nghiệp vụ

- **Kho vật tư & hoá chất** · [Hướng dẫn kho chung](<Nghiệp vụ/KHO-CHUNG.md>) và [Kế hoạch mở rộng và đối chiếu sổ Excel](<Nghiệp vụ/INVENTORY-PLAN-2026-12-15.md>).
- **Ngoại kiểm** · [Kế hoạch phân hệ](<Nghiệp vụ/EQA-PLAN-2026-10-28.md>) và [căn cứ nghiệp vụ](<Nghiệp vụ/EQA-REVIEW-2026-10-28.md>).
- **Khắc phục sự cố** · [Thiết kế hồ sơ NCE hiện hành](<Nghiệp vụ/NCE-REDESIGN-2026-10-12.md>) và [căn cứ, thuật ngữ, nguyên tắc NCE](<Nghiệp vụ/NCE-PLAN-2026-09-27.md>).
- **Westgard** · [Rà soát lần 1](<Nghiệp vụ/WESTGARD-REVIEW-2026-09-22.md>) và [lần 2, gồm quyết định WG-26](<Nghiệp vụ/WESTGARD-REVIEW-2026-09-22-lan2.md>).
- **Six Sigma** · [Rà soát lần 1](<Nghiệp vụ/SIGMA-REVIEW-2026-09-22.md>), [lần 2](<Nghiệp vụ/SIGMA-REVIEW-2026-09-22-lan2.md>) và [quyết định về Bias từ ngoại kiểm](<Nghiệp vụ/SIGMA-REVIEW-2026-11-17.md>).

## Vận hành

- [Cài đặt và vận hành LIS Gateway](<Vận hành/LIS-GATEWAY.md>).
- [Thông tin kết nối Gateway gửi nhà cung cấp LIS](<Vận hành/Thong-tin-ket-noi-QC-Lab-Gateway-gui-LIS.docx>).
- [Kích hoạt, đóng gói và phát hành](<Vận hành/SOFTWARE-LICENSE-AND-UPDATES.md>).

## Lịch sử dự án

- **Xác minh phương pháp (đã gỡ)** · [Kế hoạch EP15 và bản thử Natri](<Nghiệp vụ/METHOD-VERIFICATION-PLAN-2026-11-24.md>).
- [Kế hoạch tối ưu kiến trúc tháng 9/2026](<Lịch sử/ARCHITECTURE-PLAN.md>).
- [Đánh giá 31/10](<Lịch sử/APP-REVIEW-2026-10-31.md>) và [kế hoạch khắc phục](<Lịch sử/APP-REMEDIATION-PLAN-2026-10-31.md>).
- Rà soát tháng 11/2026 · [05/11](<Lịch sử/APP-REVIEW-2026-11-05.md>), [09/11](<Lịch sử/APP-REVIEW-2026-11-09.md>), [10/11](<Lịch sử/APP-REVIEW-2026-11-10.md>), [kiểm tra lại 10/11](<Lịch sử/APP-REVIEW-2026-11-10-RECHECK.md>) và [12/11](<Lịch sử/APP-REVIEW-2026-11-12.md>).

### Tra cứu tệp đã bỏ

Quy tắc giao diện hiện hành nằm trong [Hệ thiết kế](DESIGN-SYSTEM.md). Các ca hồi quy chính thức nằm trong [`app/tests/`](../app/tests/) và chạy bằng `npm test`.

Kế hoạch giao diện cũ và năm script tái hiện lỗi còn trong lịch sử Git tại `47be2af5`. Dùng `git show 47be2af5:docs/<tên-tệp>` để xem nội dung gốc.
