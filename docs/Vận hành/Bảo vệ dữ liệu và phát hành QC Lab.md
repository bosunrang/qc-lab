# Bảo vệ dữ liệu và phát hành QC Lab

## Đợt 1 đã triển khai trong mã nguồn

| Hạng mục | Hành vi và phạm vi |
| --- | --- |
| Nhật ký CSV | Cả tệp đầy đủ và tệp lưu trữ dùng chung cách xuất. Với ô có tiền tố dễ bị bảng tính diễn giải thành công thức, kể cả sau khoảng trắng hoặc ký tự định dạng, ứng dụng đặt một dấu nháy đơn ở đầu văn bản. Các ô vốn bắt đầu bằng dấu nháy đơn cũng được bảo vệ. Trên dòng `format_version=3`, sau khi phân tích CSV, bỏ đúng một dấu nháy đơn đầu ô nếu có để đối chiếu với dữ liệu gốc. Dòng không cần chuyển đổi giữ phiên bản 2. Không chỉnh tệp bằng bảng tính trước khi đối chiếu. Xem [hướng dẫn CSV của OWASP](https://owasp.org/www-community/attacks/CSV_Injection). |
| Đăng nhập | Máy chính giữ bộ đếm trong tiến trình. LAN dùng bộ đếm trên máy chủ theo địa chỉ máy trạm. Trong cửa sổ 15 phút, ngưỡng là 5 lần sai cho một tài khoản trên một máy hoặc 20 lần sai trên máy đó. Thời gian tạm khoá là 15 phút. Thoát hẳn tiến trình làm mất bộ đếm. |
| Phiên LAN | Đăng xuất đóng các luồng thông báo của cùng phiên. Máy chủ kiểm tra hạn phiên và kiểm tra lại tài khoản trước khi gửi thay đổi. Phiên đang khoá không nhận chi tiết thay đổi. Tự đổi mật khẩu giữ phiên vừa thao tác. |
| Nâng cấp | Khi khởi động máy chính với cơ sở dữ liệu cũ, tạo tệp `before-migration-v…sqlite` trong thư mục chứa `qclab.sqlite`. Kiểm tra toàn vẹn và phiên bản trước khi nâng cấp. Nếu có lỗi thì dừng. Cơ sở dữ liệu trống hoặc đã đúng phiên bản không cần chụp. Bản chụp vẫn chứa dữ liệu nhạy cảm. |
| Thư viện | Cập nhật Electron, electron-builder, electron-updater, Vite, React Router và các phụ thuộc gián tiếp. Kiểm tra lại các ràng buộc `overrides` khi nâng phiên bản. Kết quả npm chỉ áp dụng cho cây thư viện được nhận diện tại thời điểm kiểm tra. Kiểm kê riêng thư viện đã đóng gói sẵn trong các tệp phân phối như ExcelJS khi chuẩn bị phát hành. |

### Cách xử lý cảnh báo nhật ký

Máy chính Electron tạo mốc `audit-checkpoint.bin` cạnh tệp dữ liệu sau khi kiểm tra chuỗi. Mốc chứa mã giao dịch, mốc lưu trữ và thông tin dòng cuối. Khi mở lại, ứng dụng chỉ nhận tệp chờ `.pending` nếu khớp giao dịch đã hoàn tất trong SQLite. Trước khi gỡ nhật ký đã lưu trữ, ứng dụng kiểm tra lại cả mốc và chuỗi.

Nếu có cảnh báo, tạm ngừng gỡ nhật ký. Ứng dụng vẫn cho truy cập để kiểm tra, giữ nguyên mốc cũ và không xác nhận các dòng ghi thêm trong thời gian có cảnh báo. Quản trị viên nên giữ nguyên hồ sơ máy, bản sao gần nhất và tệp mốc, ghi lại thời điểm cảnh báo, đối chiếu trên bản sao tách biệt với các CSV đã lưu và báo cáo đã ký. Không tự xoá mốc. Dùng chức năng phục hồi của ứng dụng khi chuyển dữ liệu giữa các máy.

Mốc đầu tiên chỉ xác nhận trạng thái quan sát được lúc khởi tạo. Các dòng lịch sử chưa có hash vẫn chưa được xác minh. Trên Windows, [safeStorage của Electron](https://www.electronjs.org/docs/latest/api/safe-storage) sử dụng DPAPI theo người dùng. Mốc cục bộ không bảo đảm phát hiện việc hoàn nguyên đồng thời toàn bộ hồ sơ hoặc can thiệp với quyền của chính tài khoản Windows đó. Bản xem trước trên trình duyệt không có mốc hệ điều hành. Với phòng xét nghiệm cần đối chứng độc lập, đề xuất lưu thêm mốc định kỳ vào kho chỉ cho ghi nối tiếp do tài khoản khác quản lý.

## Đợt 2 trong mã nguồn

### Trạng thái và điều kiện sử dụng

Tính năng bảo vệ là tuỳ chọn trên máy chính Electron cho Windows x64. Cài bản mới không tự chuyển đổi hồ sơ. Bản xem trước trên cổng 5174 vẫn dùng sql.js và dữ liệu của trình duyệt. Kho riêng của LIS Gateway, các tệp Excel, PDF, CSV, nhật ký chẩn đoán và các bản sao tạo trước khi bật bảo vệ nằm ngoài phạm vi mã hoá này.

1. Trước khi áp dụng, chuẩn bị một bản sao đã thử phục hồi, dừng ghi từ máy trạm và bố trí đủ dung lượng cho tệp gốc, tệp mới, bản sao an toàn và các tệp tạm. Dùng bản đã ký và đã nghiệm thu. Không dùng hai phiên bản truy cập cùng một hồ sơ.
2. Đăng nhập quản trị trên máy chính. Mở menu biểu tượng QC Lab ở khay hệ thống Windows, chọn **Bảo vệ dữ liệu…** rồi **Tạo khoá mới…**. Lưu tệp `.qckey` trên thiết bị ngoại tuyến được kiểm soát, chọn lại đúng tệp và xác nhận. Chọn **Dùng khoá có sẵn…** nếu đang thiết lập máy khôi phục. Khoá là bí mật dạng có thể đọc được, ai có cả khoá và bản sao đều có thể đọc dữ liệu. Cất hai bản khoá ở nơi độc lập, giới hạn người giữ, không đặt cùng thư mục sao lưu hay đồng bộ lên đám mây.
3. Thoát hẳn từ khay rồi mở lại. Ứng dụng tạo `qclab.protected.sqlite`, so khớp dữ liệu, kiểm tra toàn vẹn và thử mở bản an toàn `before-protection-…sqlite` trước khi sử dụng. Kiểm tra lại trạng thái trong menu, đối chiếu máy, số điểm QC, lịch sử, NCE và báo cáo. Hồ sơ `qclab.sqlite` cũ vẫn ở nguyên vị trí, chưa mã hoá và ngừng nhận ghi mới. Đơn vị phải quản lý riêng quyền truy cập và lịch lưu giữ bản này. Không quay về bản cũ để tiếp tục nhập liệu.
4. Sau chuyển đổi, các bản sao SQLite mới giữ đuôi `.sqlite` và chỉ mở qua chức năng phục hồi của QC Lab có khoá phù hợp. Tệp gốc trước chuyển đổi không chứa các giao dịch mới. Nếu khởi động gặp lỗi, dừng nhập, giữ toàn bộ thư mục hồ sơ, tệp mốc và tệp chờ để đối chiếu. Không xoá tệp bảo vệ để thử mở dữ liệu.
5. Khi đổi máy, tạo hồ sơ mới tách biệt trên máy chính, thiết lập quản trị, chọn **Dùng khoá có sẵn…**, chọn `.qckey` của đơn vị, xác nhận, thoát hẳn và mở lại. Trong Cài đặt, kiểm tra và phục hồi bản sao mới nhất. So khớp dữ liệu, tài khoản, phân quyền, kỳ khoá, biên bản và mốc nhật ký trước khi chuyển máy trạm. Không sao chép riêng tệp `.bin` từ hồ sơ cũ. Nếu mất cả khoá ngoại tuyến và khả năng mở hồ sơ cũ, không có quy trình cấp lại khoá để đọc bản sao đã mã hoá.
6. Khi dùng Firebase, nâng cấp tất cả máy ghi trước, thống nhất cùng khoá và giữ bản dự phòng. Lần đẩy thành công sau khi bật bảo vệ mới ghi gói v3. Các bản rõ đã tồn tại trên dịch vụ cần được đơn vị kiểm soát riêng. Khi đổi khoá vật lý lưu trữ, xác nhận bản sao khoá còn đọc được trước khi thu hồi thiết bị cũ. Đổi khoá mã hoá gốc đang dùng chưa có thao tác trực tiếp trong app.

### Cơ chế lưu trữ và xác minh

Máy chính dùng [SQLite3 Multiple Ciphers ở chế độ sqlcipher](https://utelle.github.io/SQLite3MultipleCiphers/docs/ciphers/cipher_sqlcipher/) với cấu hình mặc định của bộ kết nối, qua [better-sqlite3-multiple-ciphers](https://github.com/m4heshd/better-sqlite3-multiple-ciphers). Không giả định có thể mở tệp bằng công cụ SQLCipher khác. Khoá gốc ngẫu nhiên 32 byte được lưu cục bộ bằng [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage). Phạm vi khoá của hồ sơ Electron khác với khoá ngoại tuyến. Dữ liệu đang mở vẫn có thể bị truy cập bởi chương trình kiểm soát cùng tài khoản Windows.

Bản sao v1 dùng lớp AES-256-GCM bên ngoài tệp SQLite đã mã hoá. Mỗi tệp và gói Firebase dùng salt riêng và khoá dẫn xuất theo mục đích. Tác vụ nền nhận khoá qua kênh tiến trình nội bộ. Trình duyệt, máy trạm, nhật ký và app_meta không nhận khoá. Tham khảo [API mật mã Node.js](https://nodejs.org/api/crypto.html). Sau khi chuyển đổi, chỉ đưa bản mới vào vận hành nếu đã thử khôi phục độc lập trên máy Windows khác.

### Cấu hình ký và phát hành

Ký số là tuỳ chọn cho cả `npm run dist` và `npm run dist:publish`. Khi chưa cấu hình ký, quy trình thông báo và ghi bộ cài vào `dist/unsigned-…`. Windows có thể cảnh báo về nhà phát hành. Đối chiếu bộ cài với mã băm lấy qua kênh tin cậy trước khi cài đặt.

Khi có cấu hình ký, quy trình bắt buộc ký thành công và xác minh chữ ký. Thiếu thông tin hoặc lỗi ký sẽ dừng quá trình. Nếu muốn bắt buộc ký ngay cả khi thiếu toàn bộ thông tin, đặt `QCLAB_REQUIRE_SIGNING=1` ở máy đóng gói hoặc trong môi trường GitHub `release`. Để trống hoặc đặt `0` cho phép đóng gói chưa ký khi chưa có cấu hình.

Chỉ cấu hình tên pháp nhân thực tế trùng tên đơn trên chứng thư ở `QCLAB_PUBLISHER`. Máy quản trị Windows dùng `QCLAB_SIGNING_THUMBPRINT` trỏ đến chứng thư có quyền ký trong kho Windows. Hoặc thiết lập Microsoft Artifact Signing bằng `QCLAB_SIGNING_ENDPOINT`, `QCLAB_SIGNING_ACCOUNT`, `QCLAB_SIGNING_PROFILE` và bí mật xác thực Azure trong môi trường GitHub `release`. Bảo vệ môi trường bằng phê duyệt phát hành và giới hạn tag được phép chạy. Không đưa khoá riêng vào dự án.

Với bản có ký, quy trình ghi vào `dist/signed-…`, kiểm tra chữ ký Authenticode của tệp chính, bộ gỡ và NSIS, tên nhà phát hành và dấu thời gian. Cả hai chế độ đều kiểm tra tệp ứng dụng, bộ cài và blockmap, rồi tạo `latest.yml` từ chính bộ cài cuối cùng.

`npm run dist:publish` còn cần GitHub CLI đã xác thực, tag có sẵn và quyền phát hành. Lệnh này tạo bản nháp kèm bộ cài, blockmap và latest.yml rồi mới công bố. Không dùng lệnh phát hành để kiểm thử. Đối chiếu với [hướng dẫn ký Electron](https://www.electronjs.org/docs/latest/tutorial/code-signing) và [Get-AuthenticodeSignature](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.security/get-authenticodesignature).

## Tiêu chí nghiệm thu trước triển khai thực tế

### 2A. Nghiệm thu khi chọn ký bản phát hành Windows

1. Xác định tên pháp nhân phát hành, người được phép ký và dịch vụ chứng thư hỗ trợ pháp nhân đó. Dùng dịch vụ ký được Windows tin cậy hoặc chứng thư ký mã có khoá riêng trên thiết bị bảo mật. Giới hạn quyền ký cho công việc phát hành đã phê duyệt. Không đưa khoá vào mã nguồn, bản cài hoặc nhật ký.
2. Cấu hình electron-builder bắt buộc ký khi phát hành. Ký tệp thực thi, bộ gỡ và bộ cài NSIS kèm dấu thời gian. Kiểm tra chuỗi chứng thư, tên nhà phát hành và dấu thời gian bằng [SignTool của Microsoft](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool). Chỉ công bố thông tin cập nhật sau khi kiểm tra chữ ký và đối chiếu tệp cuối cùng. Tham khảo [hướng dẫn ký của Electron](https://www.electronjs.org/docs/latest/tutorial/code-signing).
3. Trên máy Windows sạch, thử cài mới, cập nhật từ bản cũ chưa ký, cập nhật giữa hai bản đã ký, xử lý chứng thư mới và từ chối gói không đúng nhà phát hành. Xác định riêng cách xác minh lần chuyển tiếp đầu tiên khi bản cũ chưa có cấu hình nhà phát hành đáng tin cậy. Nếu không bảo đảm, phân phối bản đầu tiên đã ký qua kênh quản trị có xác minh độc lập.
4. Điều kiện phát hành gồm biên bản xác minh chữ ký, kết quả cài đặt và cập nhật, gói quay lui đã ký và thử nghiệm phục hồi tương ứng. Giai đoạn này giữ nguyên định dạng dữ liệu.

### 2B. Mã hoá bản sao và chuẩn bị khôi phục

1. Ưu tiên tệp có thể mang khỏi máy. Thử định dạng có phiên bản, có xác thực toàn vẹn bằng thư viện đã được duy trì, khoá riêng cho từng bản sao. Áp dụng cho xuất tay, tự động, bản chụp an toàn, bản nâng cấp và luồng sao lưu đám mây. Kiểm tra cả tệp tạm và chính sách lưu bản cũ.
2. Bảo vệ khoá cục bộ bằng kho bí mật của Windows. Tạo phương án khôi phục độc lập với tài khoản Windows và máy gốc, lưu riêng tại đơn vị, phân quyền người giữ và người phê duyệt. Có quy trình đổi khoá và quản lý phiên bản khoá. Kiểm tra khả năng khôi phục trên máy khác **trước khi** cho phép bật mặc định.
3. Duy trì khả năng đọc bản cũ có kiểm soát. Thử sai khoá, thiếu khoá, bản bị hỏng hoặc không đầy đủ, hết dung lượng và mất điện. Mọi lần phục hồi lỗi phải giữ nguyên dữ liệu đang vận hành. Kiểm tra luồng Firebase bằng môi trường thử riêng, gồm thiết bị cũ và mới.
4. Tách chính sách cho Excel, PDF, CSV do người dùng chủ động xuất. Việc mã hoá SQLite không bảo vệ các tệp báo cáo đó.

### 2C. Mã hoá cơ sở dữ liệu đang vận hành

1. Làm nguyên mẫu [SQLCipher](https://www.zetetic.net/sqlcipher/sqlcipher-api/) trên Windows x64. Xác minh giấy phép, bộ kết nối tương thích với phiên bản Electron, đóng gói module gốc và thay thế các điểm dùng `node:sqlite`. Rà đủ máy chủ LAN, tác vụ nền, bản sao tự động, Firebase, nhập liệu, phục hồi, WAL, tệp tạm và xử lý quá trình cập nhật. Bản trình duyệt sql.js cần đánh giá riêng.
2. Dừng ghi trên các máy trạm trong cửa sổ chuyển đổi. Chụp và thử phục hồi bản an toàn đã mã hoá. Chuyển sang tệp mới, giữ nguyên tệp gốc đến khi nghiệm thu. Kiểm tra phiên bản schema, thiết lập SQLite, số dòng từng bảng, khoá ngoại, chuỗi và mốc nhật ký, hồ sơ NCE, kỳ khoá và biên bản tháng. Xác minh bằng cách mở lại độc lập trước khi đổi tệp sử dụng.
3. Chạy thử tải một năm, nhiều máy trạm, cập nhật và phục hồi trên máy khác. Đối chiếu kết quả QC và báo cáo trước và sau. Diễn tập ngắt điện tại từng mốc chuyển đổi. Nếu có lỗi, dừng ghi, đối chiếu giao dịch mới và khôi phục theo biên bản. Không mở tệp mới bằng bản cũ chưa hỗ trợ mã hoá.
4. Chỉ triển khai rộng sau khi một máy thí điểm vượt qua kiểm thử khôi phục, không mất giao dịch và không còn bản rõ ngoài phạm vi lưu giữ được phê duyệt. Lập lịch xử lý các bản sao rõ cũ sau khi đơn vị nghiệm thu.
