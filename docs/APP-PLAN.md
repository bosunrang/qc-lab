# QC Lab — hiện trạng và nguyên tắc phát triển

## 1. Mục đích

QC Lab là ứng dụng desktop phục vụ nội kiểm xét nghiệm: cấu hình danh mục,
nhập điểm QC, đánh giá Westgard, theo dõi Six Sigma, quản lý sai lệch và lập
báo cáo. Tài liệu này mô tả **ứng dụng hiện tại** và là căn cứ chung khi mở
rộng hoặc chỉnh sửa mã nguồn.

### Các thay đổi sau rà soát ngày 24/12/2026

- Khi xét nghiệm đã có Mean/SD, đích dự kiến, tiêu chí chuyển lô, dữ liệu QC, Sigma, ngoại kiểm hoặc NCE, việc thay đơn vị hoặc chuyển máy cần mã xét nghiệm mới. Biên bản tháng dùng độ chính xác đã ghi theo điểm, lấy số chữ số lớn nhất trong nhóm. Có thể đổi tên máy, giữ nguyên mã máy.
- Khi ký biên bản tháng, máy chủ đối chiếu cả dữ liệu đã xem và mã lần ký gần nhất. Trước khi khoá kỳ, máy chủ kiểm tra khả năng đọc lại bản đã ký. Thống kê lần bị loại phân biệt phạm vi lô chính và song song.
- Tổng quan bỏ máy đã ngừng khỏi danh sách theo dõi trong ca. Khi một mức chưa chạy lại sau lần bị loại hoặc sau khi huỷ điểm do sự cố, thẻ máy vẫn cảnh báo và việc nằm trong Cần xử lý. Dấu vết gốc của từng điểm được giữ lại.
- Ở So sánh hoá chất, đối chiếu Bias với ngưỡng trước khi làm tròn. Trung bình lô gốc bằng 0 không đủ điều kiện sàng lọc. Hệ số hoặc kiểm định không xác định được trả về bằng `null`.
- Ngoại kiểm dùng ngày của từng mẫu cho Bias, kiểm tra ánh xạ trước khi ghi và giữ quan hệ giữa các bước ký. Khi đối chiếu hiệu lực hành động, kiểm tra ngày phát hành báo cáo của từng mẫu.
- Một tệp PDF ngoại kiểm chỉ được tính một lần, cho một máy, nhận ra bằng mã băm trên mọi đợt chưa huỷ. Nhập lại tệp trong cùng đợt với mã mẫu khác là sửa mã mẫu: cần lý do, mã mới thay mã cũ, phiếu của máy đó cần ký lại, hồ sơ NCE đã lập vẫn gắn với kết quả, kể cả khi chỉ đổi cách viết mã mẫu. Nhập lại cho máy khác trong cùng đợt là chuyển kết quả sang máy đó. Tệp đang dùng ở đợt hoặc năm khác bị chặn cho tới khi huỷ đợt nhập sai. Mở lại đợt đã huỷ không đưa lại mẫu có tệp đang dùng ở đợt khác. Lượt nhập cũ chỉ ghi mã băm theo máy vẫn được nhận ra khi máy đó còn đúng một mẫu chưa rõ nguồn.
- Ánh xạ xét nghiệm ngoại kiểm dùng tiếp sau khi đổi tên máy. Khi so lần nhập lại với kết quả đang lưu, không so tên máy. Bảng tổng hợp VEQAS được đối chiếu theo cả mã và đơn vị của trang chi tiết, nhận đơn vị trống hoặc nhiều từ.
- Lịch ngoại kiểm: nhật ký ghi từng trường cũ và mới, chỉ phân công được tài khoản vào được trang Ngoại kiểm, không gỡ máy cuối khi đợt đã có báo cáo của máy khác.
- Ngày nhận báo cáo không được trước ngày phát hành ghi trên báo cáo. Báo cáo không ghi ngày phát hành (VEQAS, hoặc RIQAS thiếu Issue Date) chỉ có ngày tạo tệp PDF, nên khi ngày nhận sớm hơn, ứng dụng hỏi lại trước khi ký và không chặn.
- Lược đồ 26 giữ tên người nhận việc NCE theo mã tài khoản. Lược đồ 27 giữ hạn dùng cũ của dòng kho, thông tin huỷ nháp kiểm kê và lịch sử xử lý yêu cầu sửa phiếu. Tài khoản phải bàn giao việc đang mở trước khi xoá.
- Gateway và QC Lab cùng phiên bản hỗ trợ giữ bản tin LIS trong lúc nhận. Bản gộp Firebase đã phục hồi nhưng chưa đẩy lên có thể thử lại riêng bước đẩy. Mã máy nhận LIS và mốc sao lưu thuộc máy cục bộ.

Xem [bảng đối chiếu các sửa đổi và kiểm thử](<Lịch sử/2026-12-24-kiem-tra/sau-khi-sua.md>).

## 2. Kiến trúc đang dùng

- Mã nguồn sản phẩm chỉ nằm trong `app/`.
- Electron là lớp desktop; React renderer dùng `createHashRouter`; SQLite chạy ở
  main process.
- Hợp đồng IPC tập trung tại `app/shared/qc-api.d.ts`. Dữ liệu đọc từ SQLite
  giữ `snake_case`; dữ liệu nháp biểu mẫu dùng `camelCase`.
- Bản xem trước chạy bằng Vite và sql.js/WASM. Bản Electron dùng `node:sqlite`.
- Renderer chỉ gọi API đã công bố qua preload; không tự thực hiện SQL hoặc
  lặp lại nghiệp vụ của main process.
- Phân hệ EP15 đã ngừng sử dụng. Hai bảng hồ sơ và lịch sử cũ chỉ được giữ
  để sao lưu, phục hồi dữ liệu và kiểm tra nguy cơ mất hồ sơ. Quyền của trang
  đã gỡ không cấp quyền vào trang khác. Nếu không còn trang nào, quản trị viên
  cần cấp lại quyền trước khi tài khoản đó đăng nhập.
- Westgard, Six Sigma và Báo cáo nội kiểm theo ngày dùng chung máy và
  xét nghiệm đã chọn trong phiên đăng nhập. Thẻ mở đầu tiên xác định máy mặc định.
  Nếu máy này không có trong danh sách của một thẻ, thẻ đó tạm dùng máy
  mặc định của mình. Đổi máy sẽ bỏ lựa chọn xét nghiệm của máy trước.
  Hai thẻ phân tích dùng chung xét nghiệm gần nhất theo mã, kể cả khi
  người dùng chuyển báo cáo sang “Tất cả xét nghiệm”.
- Westgard và báo cáo ngày đồng bộ nhóm lô QC đã chọn cho từng xét nghiệm.
  Khi đổi xét nghiệm trên cùng máy, giữ nhóm cùng mã và trạng thái nếu có,
  dùng đúng các mức của xét nghiệm mới. Nếu không có, ưu tiên nhóm đang
  vận hành. Đổi máy hoặc đăng xuất sẽ bỏ lựa chọn nhóm lô. “Tất cả các lô”
  và bộ lọc nhóm lô khi xuất nhiều xét nghiệm chỉ áp dụng cho báo cáo.
- Khi mở đầu bằng Phân tích Westgard, ưu tiên máy có xét nghiệm đang
  vận hành. Ô xét nghiệm chỉ hiện tên xét nghiệm của máy đã chọn.
  Danh sách nhóm lô dùng cùng phạm vi với
  báo cáo nội kiểm, ưu tiên nhóm đang vận hành, tiếp đến nhóm chạy song song
  và lịch sử. Chỉ đọc phân tích lô cũ khi chọn nhóm hoặc mở đối chiếu từng mức.
  Khi đang đối chiếu lô cũ, mức dùng chung lô hiện cả các lần chạy trước khi
  đổi lô. Lô cũ lấy theo hồ sơ chuyển tiếp đã chấp nhận, hoặc theo lịch sử
  Mean/SD khi thay bằng kích hoạt nhóm lô hay gán lại lô. Bảng nhập tính kết
  luận và đủ mức của ngày cũ gồm cả điểm lô cũ của chính mức đó.
  Nhập QC đọc một lượt điểm thuộc tháng
  của bảng hoặc khoảng ngày của biểu đồ. Main đánh giá trên toàn bộ chuỗi
  và các mức liên quan trước khi lọc điểm gửi về, đồng thời tính thống kê
  tích luỹ từ đầu lô tới ngày kết thúc khoảng biểu đồ.
  Các bảng điểm ghép hàng theo ngày và mã lần chạy của các mức, lô đang xem.
  Xếp ngày mới nhất trước, cùng ngày xếp lần chạy sau trước. Dùng chung thanh
  phân trang, 10 lần chạy mỗi trang, mở ở trang 1.
  Mức chưa nhập hiển thị “—”, điểm đã huỷ hiện “Đã huỷ” trừ khi đã nhập lại
  cùng mức, lô và lần chạy. Chuyển trang không đổi biểu đồ hay thống kê tích luỹ.
- Lần đầu mở Nhập QC từ menu sau khi đăng nhập, danh mục thu gọn tất cả máy.
  Bảng nhập và biểu đồ chỉ hiện khi chọn xét nghiệm. Quay lại từ menu trong
  cùng phiên giữ lựa chọn và các nhánh đã mở. Lựa chọn tại Nhập QC độc lập
  với Westgard, Six Sigma và báo cáo ngày. Liên kết từ Tổng quan mở đúng máy,
  nhóm lô và xét nghiệm đích.
- Khi chọn xét nghiệm ở bảng nhập hoặc bấm “Tới hôm nay”, cuộn trong bảng
  để thấy hàng hôm nay cùng tên xét nghiệm, số lô và tiêu đề cột. Khi đang
  xem biểu đồ hoặc phần bên dưới, đổi xét nghiệm giữ vị trí của phần đang xem.
- Máy ngừng hoạt động vẫn hiện trong danh mục để xem điểm QC và biểu đồ.
  Bảng ẩn ô nhập và nút thêm lần chạy. Khi lưu, ứng dụng kiểm tra trạng thái
  máy của xét nghiệm, chặn cả nhập lùi ngày, lô song song và kết quả từ LIS
  nếu máy đã ngừng. Bật lại máy cho phép nhập theo các điều kiện QC hiện có.
- Tìm theo tên xét nghiệm hoặc máy trong danh mục sẽ tạm mở các máy và nhóm
  lô có kết quả, trong phạm vi bộ lọc máy. Xoá từ khoá khôi phục các nhánh
  đã mở trước lúc tìm và giữ xét nghiệm vừa chọn trên bảng nhập.
- Tại Nhập QC, hàng hôm nay, tháng hiện tại và các kỳ chọn nhanh dùng ngày
  máy chủ. Sửa ngày thủ công chỉ giữ nút sáng nếu khớp đúng khoảng. Khi
  Từ ngày sau Đến ngày, báo lỗi tại bộ lọc, ẩn biểu đồ và số liệu theo
  khoảng, vẫn cho nhập theo tháng. Lần ghi gửi kèm số lô trên cột.
- Cột Chấp nhận tổng hợp điểm mới nhất chưa huỷ của từng mức lô chính
  trong ngày. Một lần đạt cũ không che lần bị loại sau đó. Điểm thuộc
  lần chạy bị loại vẫn cần chạy lại dù mức đó không tự vi phạm.
  Mức chưa nhập được đánh dấu riêng. Thiếu căn cứ đánh giá thì ghi
  Chưa đánh giá. Lô cũ và lô song song không tham gia cột này.
- Tổng quan mở sẵn biểu đồ Z-score. Chọn máy trực tiếp từ danh sách đã lọc,
  chọn ngày QC và lần chạy trên biểu đồ. Trên màn hình đủ rộng, danh sách
  máy bên trái và biểu đồ bên phải chia phần chiều cao còn lại theo cùng
  một hàng. Cuộn dọc trong danh sách máy, cuộn ngang trong biểu đồ khi có
  nhiều xét nghiệm và giữ trục SD ở bên trái. Cửa sổ hẹp xếp biểu đồ bên
  dưới danh sách, cửa sổ thấp cho phép cuộn trang để xem đủ nội dung.
  Trục ngang ưu tiên mã viết tắt đã khai báo trên xét nghiệm, sau đó là
  mã trong danh mục liên kết của PXN hoặc danh mục có sẵn. Khi thiếu mã
  hoặc mã trùng tên hay mã khác trên máy, dùng tên xét nghiệm. Rê chuột
  hoặc đặt tiêu điểm vào cột để xem tên đầy đủ, lần chạy và Z từng mức.
  Từ 10 xét nghiệm, biểu đồ rút gọn chú giải thành M1–M6, tính số nhóm
  cột vừa khung theo số mức và cho phép tìm theo tên hoặc mã để chuyển
  tới cột mà vẫn giữ thứ tự. Nếu còn cột ngoài khung, hiện khoảng đang xem
  và hai nút chuyển nhóm. Cuộn ngang dừng tại ranh giới xét nghiệm. Khi
  cột có tiêu điểm, dùng phím trái, phải, Home và End để chuyển xét nghiệm.
  Phóng to dùng toàn bộ cửa sổ và tính lại số nhóm vừa khung theo số mức.
  Nút Thu nhỏ hoặc Esc trả về bố cục hai khung, giữ ngày QC, lần chạy
  và xét nghiệm đang xem.
  Mặc định dùng ngày QC gần nhất của máy, hoặc hôm nay
  nếu máy chưa có điểm. Chế độ gần nhất lấy một lần chạy
  cho mỗi xét nghiệm trong ngày, không ghép các mức từ lần khác. Chỉ đọc
  điểm chưa huỷ thuộc lô đang vận hành, ưu tiên Mean/SD lưu cùng điểm như
  Levey-Jennings. Không có Z thì để trống. Mũi tên chỉ giá trị vượt khung
  ±5 SD, dòng chi tiết vẫn hiện giá trị thực. Người có quyền Nhập QC
  có thể bấm xét nghiệm để xem
  Levey-Jennings trong 30 ngày kết thúc ở ngày đã chọn.
- Thiết lập dải PXN tách đủ dữ liệu thống kê (ít nhất 20 kết quả trên 20
  ngày độc lập, SD dương) khỏi điều kiện áp dụng. Phần chi tiết ghi kỳ của
  các điểm được tính, tổng số điểm đúng lô và mức, số huỷ, số thuộc lần
  chạy bị loại, số được tính và cảnh báo. Cảnh báo 1-2s riêng lẻ vẫn được tính.
  Rà soát bổ sung 7T và 10x (1–2 mức) hoặc 12x (từ 3 mức) trên từng chuỗi
  cùng đích, cùng giai đoạn, ngắt khi gặp lần chạy bị loại hoặc thiếu Z.
  Tín hiệu, thiếu đích hoặc chuỗi quá ngắn cần xác nhận rà soát theo SOP.
  Bước này giữ nguyên kết luận Westgard và tập điểm tính Mean/SD.
- Thiết lập và hoàn dải QC dùng khung trượt bên phải, rộng tối đa 800px.
  Tiêu đề và thanh thao tác cố định, phần nội dung cuộn độc lập.
  Bảng so sánh hiển thị mỗi giá trị Mean và SD trên một dòng. Đơn vị đi
  cùng tên xét nghiệm, mức và lô. Chọn dải đề xuất hoặc chỉnh thủ công
  ngay cạnh tiêu đề bảng. Mở chi tiết thống kê và quay lại trong cùng
  khung vẫn giữ các giá trị đang nhập. Khi Mean lệch hơn 1 SD hoặc SD
  lớn hơn 1,5 lần mốc đối chiếu, yêu cầu giải trình riêng từ 10 ký tự.
  Đây là ngưỡng nội bộ, đối chiếu cả đề xuất và giá trị chỉnh tay với dải
  hiện hành, đồng thời so chỉnh tay với đề xuất. Main kiểm tra lại phiên
  bản dữ liệu trong giao dịch lập và hoàn dải. Khi dữ liệu đổi, người dùng
  tải lại để duyệt từ đầu. Nhật ký lưu căn cứ, kết quả rà soát và giải trình.
- Westgard dùng mặc định theo số mức QC đang vận hành. Quản trị viên trên máy
  chính có thể đổi hành động từng luật cho xét nghiệm trên máy đang chọn.
  Danh mục xét nghiệm và Phân tích Westgard đọc cùng thiết lập riêng.
  `saveTestRuleActions` kiểm tra phiên bản và ghi toàn bộ thay đổi trong một
  giao dịch, tạo một phiên bản lịch sử và một dòng nhật ký. Khi có xung đột,
  giữ nháp để đối chiếu. Rời màn hình còn nháp phải xác nhận.
- Bước nâng cấp 33 chốt cấu hình chung cũ theo thứ tự nhập điểm QC, giữ nguyên
  hành động riêng và phạm vi từng luật. Lần chạy đã có giữ kết luận cũ. Luật
  PXN từng đặt ở cấu hình chung không còn áp cho lần chạy mới. Nhật ký ghi một
  dòng nêu các luật đó.
- Form Xét nghiệm gửi luật đã đổi kèm lệnh `saveTest`, ghi cùng giao dịch với
  xét nghiệm. `planRuleChanges()` là đường ghi luật chung của mọi màn hình.
- Xét nghiệm từ 3 mức: hai mức vượt 2SD cùng phía trong một lần chạy thì vi
  phạm 2of3-2s ngay, không chờ nhập mức còn lại. Kênh trong mức cũng vậy: hai
  lần đầu chuỗi (hoặc đầu dải Mean/SD mới, sau mốc khắc phục) vượt cùng phía
  thì loại ngay. Nhờ đó điểm nhập sau không đổi kết luận của lần trước.
- Luật đang bật nhưng phạm vi không chạy được với số mức hiện tại (`runnable`)
  không nằm trong dòng Luật áp dụng. Không tự đổi phạm vi đã lưu.
- Levey–Jennings và CUSUM tại Phân tích Westgard dùng danh sách chọn khoảng ngày
  có biểu tượng lịch. Các khoảng 7, 14, 30, 60, 90 ngày tính đến hôm nay theo
  ngày máy chủ, bao gồm cả hai đầu. **Toàn bộ** bỏ giới hạn ngày. **Tuỳ chỉnh**
  hiện Từ ngày/Đến ngày với giá trị của khoảng đang xem.
- Levey–Jennings mặc định xem 30 ngày gần nhất cho nhóm lô đang vận hành.
  Chỉ lọc điểm sau khi main đánh giá đầy đủ, giữ nguyên kết luận, bằng chứng
  và Mean/SD đích. Biểu đồ, bảng từng mức và file xuất dùng chung khoảng
  xem; thống kê quan sát ghi rõ theo khoảng. Lô cũ đang mở cũng được lọc;
  Nhóm song song và lịch sử mặc định xem toàn bộ lô, dùng khoảng ngày
  riêng với nhóm đang vận hành. Khoảng đảo ngày báo lỗi
  ngay tại ô Đến ngày và chặn xuất. Biểu đồ rỗng nêu rõ khoảng chưa có điểm.
  Chỉ cho xuất khi có điểm và đã nạp đúng lô người dùng yêu cầu ở mọi mức.
  Nếu không đọc được lịch sử, báo lỗi kèm nút Thử lại ngay tại tab đang xem.
- Excel Westgard dùng mẫu in A4 ngang như PDF trên một trang tính, gồm
  thông tin đơn vị, mã biểu mẫu, khoảng hiển thị, biểu đồ Levey–Jennings,
  bảng 13 cột và phần ký duyệt. Giá trị đo, Mean/SD đích và Z vẫn là số
  khi có dữ liệu. Định dạng hiển thị Z theo độ chính xác của bản PDF.
- CUSUM tổng hợp và từng mức dùng chung khoảng xem, mặc định **Toàn bộ**.
  Khi đổi biểu đồ, CUSUM và Levey–Jennings giữ riêng khoảng đã chọn.
  Chỉ lọc hiển thị theo chỉ số điểm sau khi main đã tính toàn bộ chuỗi.
  Giữ nguyên cộng dồn, trung bình động, ngưỡng k/h, các mốc reset và kết luận.
  Khi Mean/SD không hợp lệ, nêu rõ mức chưa tính được và không vẽ chuỗi
  thay thế bằng 0. Điểm chưa đánh giá không tự thành điểm bị loại.
- Thông báo nhập/huỷ QC dùng cùng toast góc dưới phải với Cài đặt, tự tắt
  sau 4–8 giây theo độ dài. Giữ màu thành công/cảnh báo/loại bỏ; lỗi không
  lưu được vẫn hiện ở ô nhập hoặc hộp thoại. Không đặt thông báo dưới bảng.
- Phần nền Gateway chạy độc lập trong `app/main/gateway/`, dùng SQLite riêng
  `gateway.sqlite`: API tiếp nhận QC chuẩn hoá, token phân quyền/gắn nguồn,
  ánh xạ chính xác, hàng chờ bền vững, quyết định nhận/bỏ, nhật ký và sao lưu.
  Cổng QC Lab/quản trị chỉ nghe loopback 8787. Có thể bật cổng ingress HTTPS
  riêng, chỉ nhận token nguồn LIS. Không tự thêm dữ liệu mẫu khi chạy thật.
  Bộ chuyển đổi theo giao thức của từng LIS chưa nằm trong phần nền này.
  Xem [hướng dẫn vận hành LIS Gateway](<Vận hành/LIS Gateway - Hướng dẫn vận hành.md>) để thiết lập kết nối và bàn giao thông tin tích hợp.
- Bản cài từ 1.1.0 xác minh giấy phép offline Ed25519 gắn với mã máy ở main;
  máy chưa kích hoạt hoặc hết hạn bị chặn cả IPC nghiệp vụ và máy trạm LAN.
  Khoá bí mật cấp mã nằm ngoài repository; bộ cài chỉ có khoá công khai.
- Công cụ cấp key có giao diện riêng trong `app/license-issuer/`, đóng gói
  bằng `npm run license:dist` ra `dist-issuer/`. Chỉ bên phát hành giữ công
  cụ và khoá bí mật; không thêm công cụ vào app của khách hàng. Công cụ
  không mở CSDL QC hoặc cổng LAN. GUI và CLI dùng chung bộ ký QCL1. Giao diện
  công cụ bundle trực tiếp `tokens.css`, `app.css`, `DateField` và
  `DatePickerPopup` của app chính; CSS riêng chỉ quản lý bố cục.
- Bản cài Windows dùng electron-updater lấy thông tin từ GitHub Releases
  public `bosunrang/qc-lab`. Tự phát hiện và tải trong nền, tải xong hỏi khởi
  động lại để cài; trước cài phải sao lưu và ghi nhật ký thành công. Không
  thêm thẻ kích hoạt/cập nhật vào Cài đặt hoặc bản xem trước trình duyệt.
- Khi dữ liệu trên máy và Firebase xung đột, trạng thái chờ chọn hướng được
  lưu riêng trên máy. Tạm dừng mọi lần tự đẩy, kể cả khi thoát, cập nhật hoặc
  mở lại app. Có thể chọn hướng sau trong Cài đặt; chỉ bỏ trạng thái chờ sau
  khi đồng bộ theo lựa chọn đã xác nhận thành công.
- Bản sao an toàn trước phục hồi, xoá dữ liệu thử hoặc tải từ Firebase dùng
  cùng định dạng SQLite với bản xuất thủ công. Có thể chọn các tệp này qua
  chức năng phục hồi. Bản an toàn cũ chưa có phần mô tả được nhận diện theo
  tên gốc và schema QC Lab. Mọi lần phục hồi vẫn kiểm tra toàn vẹn và áp dụng
  quy tắc bảo toàn hồ sơ của chế độ vận hành.
- Máy chính tự sao lưu mỗi ngày, mặc định 17 giờ, giữ 14 bản, trong
  `auto-backup` cạnh dữ liệu. Quản trị viên đổi giờ, số bản và thư mục trong
  Cài đặt. Không cần ai đăng nhập; máy tắt lúc hẹn thì chạy bù sau khi mở app.
  Tiến trình phụ (`db/auto-backup-worker.ts`) chụp bằng kết nối chỉ đọc, kiểm
  tra toàn vẹn, chép sang thư mục đích và so mã băm rồi mới dọn bản cũ. Tệp tên
  `qclab-tu-dong-<tên máy>-<mã nguồn>-<ngày>-<giờ>.sqlite`. Mã nguồn suy từ mã
  máy và thư mục dữ liệu (`autoBackupSourceId()`), không lưu trong CSDL. Chỉ dọn
  bản và tệp chép dở khớp trọn tên của đúng nguồn, để nhiều máy ghi chung một
  thư mục mạng không xoá bản của nhau. Không dọn tệp theo tên cũ chưa có mã
  nguồn. Lỗi hiện trong Cài đặt, ở khay hệ thống và
  nhật ký; thử lại sau 30 phút. Lịch và thư mục là cấu hình riêng của máy.
- Phiên không thao tác trong 15 phút thì tự khoá, ở cả máy chính và máy trạm;
  quản trị viên chọn 5–60 phút hoặc không tự khoá. Main giữ đồng hồ
  (`domain/session-lock.ts`) và cổng quyền chặn mọi thao tác khi khoá; tải lại
  cửa sổ vẫn khoá. Màn khoá phủ lên trang đang mở nên phần đang nhập còn nguyên.
  Chính người đang đăng nhập mở bằng mật khẩu, người khác phải đăng xuất. Mỗi
  phiên máy trạm khoá riêng qua `/api/session/lock|touch|unlock`.
- Phiên máy trạm kết thúc sau 8 giờ không thao tác, tối đa 24 giờ từ lần nhập
  mật khẩu. Đăng xuất có ghi nhật ký. Tên đăng nhập không phân biệt hoa thường.
  Máy chính lên phiên bản mới thì máy trạm tự tải lại ở màn đăng nhập.

## 3. Nguyên tắc dữ liệu và nghiệp vụ

- Lần chạy từ LIS xếp theo `measuredAt`. Mã gốc xếp đúng thì giữ nguyên. Nếu
  sai thứ tự, mã lưu có dạng `<lần trước>~<HHMMSS>~<mã LIS>`, mã gốc vẫn nằm
  trong dấu vết LIS và nhật ký. Lần nhập tay trong ngày lấy giờ nhập làm mốc,
  lần nhập bù khác ngày xếp theo thứ tự nhận. Không xếp lại điểm đã lưu.
- Nhận QC từ LIS dùng lô đã ánh xạ rõ ràng: chỉ lô đang dùng hoặc lô song
  song hợp lệ của đúng xét nghiệm/mức. Đơn vị nguồn phải khớp đơn vị danh mục;
  không tự quy đổi hoặc thay lô. Giá trị thiếu, rỗng, boolean hay sai định dạng
  bị từ chối; số 0 thật vẫn hợp lệ.
  Schema 13 thêm `lis_imports`: mã bản tin theo nguồn Gateway, ảnh chụp nguồn
  và điểm QC được ghi trong cùng transaction. Nhận lại chỉ trả điểm cũ và gửi
  lại xác nhận, kể cả sau khởi động lại, chuyển lô, khoá kỳ hoặc huỷ điểm.
  Hàng chờ tự gửi lại tối đa 20 xác nhận mỗi lượt đọc khi Gateway phục hồi;
  bản tin cùng mã nhưng thay nội dung bị giữ để đối chiếu. Bản tin đã tạo điểm
  không được Bỏ ở Gateway; muốn huỷ điểm phải dùng quy trình Huỷ QC.
  Dấu vết LIS nằm trong backup và được bảo vệ khi phục hồi ở chế độ vận hành.
  Không tự gán bản tin vào điểm nhập tay hoặc điểm cũ chưa có dấu vết LIS chỉ
  vì trùng lần chạy; các trường hợp này phải được đối chiếu để tránh nhận nhầm.
- Mỗi cổng ghi IPC thực hiện theo thứ tự: kiểm tra quyền, kiểm tra dữ liệu
  thuần, transaction, `writeAudit()`, rồi `notifyChanged()`.
- Không xoá cứng điểm QC. Khi cần loại bỏ, dùng quy trình huỷ điểm hiện có để
  giữ dấu vết, lý do và liên kết khắc phục sai lệch.
  Hộp thoại huỷ đọc phân loại Westgard và luật làm căn cứ từ main theo toàn
  bộ lần chạy trước huỷ, cùng ảnh chụp dùng khi lập NCE; tách lô song song
  khỏi lô chính. Chỉ luật thực sự gây loại quyết định RE/SE, cảnh báo không
  tự thành căn cứ. Thiếu căn cứ thì báo rõ, không tự điền loại hoặc lý do huỷ.
- Kỳ đã khoá không được sửa dữ liệu QC liên quan. Mọi thay đổi có ảnh hưởng
  đánh giá phải tôn trọng cổng khoá kỳ.
- Schema 25 lưu luồng, nhóm lô và số mức lúc nhập trong `qc_points.run_context`
  và `run_level_count`. Các mức bổ sung vào cùng lần chạy dùng thiết kế ban
  đầu. Kênh liên mức chỉ ghép điểm trong cùng luồng và nhóm lô. Kênh trong
  mức theo chuỗi của chính lô đó. Khi thay lô, đọc đủ mức của lần gốc trước
  khi lọc điểm hiển thị. Giữ riêng luồng song song kể cả sau khi duyệt.
  Kiểm tra hồi tố trước và sau nhập hoặc huỷ trong cùng giao dịch, bao gồm
  cả lô cũ và lô song song. Điểm nhập trước schema
  25 được ghép theo nhóm lô gom được nhiều mức nhất của chính lần chạy, tính
  cả nhóm lưu trữ. Nhập thêm điểm mới không đổi cách ghép này.
- Bảng điểm Westgard tách hàng theo luồng khi lô song song trùng mã lần với
  lô chính. Cả Westgard và Nhập QC hiện “Đã huỷ” đúng mức, lô và lần chạy,
  ưu tiên điểm nhập lại và để “—” khi chưa nhập. Lần chỉ còn điểm đã huỷ
  hiện trong “Tất cả”, không tính vào thống kê. Nếu mức khác làm loại cả
  lần chạy, nhãn “Bị loại ở Mức …” nêu mức gây loại.
- Gán thêm máy chép luật riêng của máy nguồn. Nhật ký ghi ngưỡng
  CUSUM cũ và mới. Nhập lô mới vào ngày đã có QC lô cũ phải xác nhận.
- Đổi k, h của CUSUM không hồi tố, mốc theo thứ tự nhập như luật Westgard
  (`cusum_config_history`). Lần chạy đã có giữ giá trị và tín hiệu; lần nhập
  sau xét cả chuỗi theo ngưỡng mới. Biểu đồ vẽ vạch ±h theo từng đoạn. Nhập QC
  ghi một dòng nêu mức và hướng lệch khi lần mới nhất có tín hiệu CUSUM.
- Báo cáo Six Sigma tính theo nguồn TEa vận hành và in kèm TEa lúc lưu kỳ:
  cột riêng ở Excel, Phụ lục A ở PDF (kèm nguồn). Kỳ chưa lưu TEa ghi "—".
- Danh mục Nhập QC ghi “Chưa chạy” khi xét nghiệm chưa có điểm theo ngày máy
  chủ, không mượn “Đạt” của ngày trước. Loại, Cảnh báo và Chưa đánh giá của
  lần gần nhất vẫn được giữ. Nhóm lô chạy một phần ghi “Chưa đủ mức”.
- Gán lại một lô đã từng dùng thì nối tiếp mốc Mean/SD trước đó, hoặc tính từ
  hôm nay nếu đổi số. Không lấy lại ngày mở lô vì sẽ che các dải cũ khi nhập bù.
- Luật tại điểm phát tín hiệu quyết định kết luận và các điểm làm bằng chứng,
  kể cả khi thay cấu hình giữa chuỗi. So sánh Z trước khi định dạng. Phân
  biệt ngưỡng Westgard cần vượt với ngưỡng tích luỹ CUSUM cần đạt.
- Thống kê dải dùng SD mẫu khi có ít nhất hai kết quả. Mean bằng 0 thì CV
  chưa xác định. Chuỗi hằng có SD bằng 0, không dùng lập dải hay tính Sigma
  từ IQC. Dải PXN đang áp chỉ được thay hoặc hoàn ở Nhập QC & Biểu đồ.
- Danh mục xét nghiệm, máy, lô QC và mức QC là nguồn dữ liệu chung. Các trang
  Nhập QC, Westgard, Six Sigma và Báo cáo không tự tạo danh mục theo dõi riêng.
- Thêm xét nghiệm cho máy mới giữ thông số riêng của từng máy đã gán.
  Nếu đã có xét nghiệm trên máy được chọn, người dùng phải mở thao tác sửa.
- Bảng Mean/SD đối chiếu phiên bản từng mức và bản dự kiến trước khi ghi
  cả đợt. Lưu dự kiến chỉ ghi số cho lô đích, kể cả mức chưa từng được gán.
  Nhóm đang chạy có thể áp riêng các bản dự kiến. Khi một nhóm có nhiều lô
  cùng mức, người dùng chọn lô cần áp cho mức đó trước khi xác thực.
- Hồ sơ chuyển tiếp chỉ áp cho đúng tập xét nghiệm đã kiểm tra trong Panel.
  Chỉ cho một hồ sơ chạy song song trên cùng xét nghiệm và mức. Thẩm định
  lại đúng lô đích theo Mean/SD xin duyệt. Bảng, biểu đồ và lịch sử vẫn dùng
  Mean/SD đã chốt trên từng điểm.
  Mỗi hồ sơ duyệt cho một Panel. Lô cũ chỉ hết dùng và nhóm lô chỉ lưu trữ
  khi không còn xét nghiệm nào dùng. Lô cũ kết thúc ở ngày thay thật.
  Chuyển lô giữ mốc NSX riêng theo lô, dọn đúng bản dự kiến đã áp và giữ
  các mốc lịch sử kể cả khi Mean/SD quay về giá trị từng dùng.
- Nhóm lưu trữ chỉ cho đổi tên. Số lô và mức có điểm QC được bảo vệ khỏi
  xoá hoặc tái sử dụng, kể cả khi điểm đã huỷ. Đổi nhãn chính lô đang có
  vẫn theo quy trình đếm và xác nhận các điểm bị ảnh hưởng.
- Kết luận Westgard, Sigma, TEa, Bias, CV và độ không đảm bảo đo phải do main
  process tính hoặc xác thực; renderer chỉ trình bày kết quả.
  Khi mở Thiết kế QC, chỉ đối chiếu nếu `governingSigmaLevel` đã chọn được
  mức quyết định. Dùng hành động hiệu lực từ `listRuleScopes(testId)` cho
  từng mã trong danh sách gợi ý chính, tách luật tắt, chỉ cảnh báo và chưa
  xác định. So sánh với cấu hình hiện hành, không thay đổi cấu hình hay
  đánh giá lại điểm QC. Không suy diễn phạm vi hoặc tần suất từ tên luật.
  Khi sửa, đổi tháng hoặc xoá kỳ Sigma, thao tác mang dấu phiên bản của dữ
  liệu lúc mở. Nếu kỳ đã thay đổi, main từ chối thao tác và trang nạp lại số
  liệu để người dùng đối chiếu trước khi sửa tiếp. Quy tắc áp dụng cho cả
  Electron và máy trạm LAN, kể cả kỳ tạo từ phiên bản cũ.
  Bias từ ngoại kiểm dùng bộ lọc chung lúc đề xuất và lưu mẫu mới, đối chiếu
  NCE bằng khoá nội dung nguồn và chặn mã kết quả trùng trong mỗi mức.
  Tỷ lệ u/σp ước tính > 0,3 chỉ cảnh báo để rà soát giá trị ấn định, không tự
  loại mẫu khỏi Bias Sigma; mẫu vẫn phải đạt điều kiện thời gian, số liệu và NCE.
  Bias chung lấy mọi mẫu hợp lệ trong số tháng người dùng chọn (nguyên từ 1
  trở lên, mặc định 3), đến hết tháng Sigma, bỏ lọc
  ±25% nồng độ. Thao tác áp dụng Bias chung cập nhật các mức trong đúng kỳ,
  giữ CV/TEa/Mean riêng. Khi sửa CV/MU,
  giữ mã, nhãn và số liệu các vòng đã lưu; không tự lọc lại lịch sử theo
  báo cáo, NCE hoặc Mean mới. Xem [quyết định về Bias từ ngoại kiểm](<Nghiệp vụ/SIGMA-REVIEW-2026-11-17.md>).
  Số tháng được chụp cùng căn cứ khi áp dụng và khôi phục khi mở lại; sửa
  CV/MU không đổi khoảng đã lưu. Đổi số tháng yêu cầu lấy lại mẫu trước khi
  áp dụng, không dùng danh sách của khoảng cũ.
- Giữ đủ mẫu ngoại kiểm đã chốt cho từng mức khi sửa kỳ Sigma. Muốn thay
  mẫu phải lấy lại bộ hợp lệ hoặc xác nhận chuyển sang tay. Không đổi tháng
  của kỳ đã chốt mẫu ngoại kiểm hay dữ liệu lô IQC. Mức Mean mục tiêu bằng
  0 không ngăn tạo kỳ cho các mức hợp lệ, nhưng chưa có Sigma phần trăm
  và chưa đủ căn cứ để gợi ý thiết kế chung. Thay đổi liên tiếp trên một
  cửa sổ chỉ kế thừa phiên bản mà chính cửa sổ đó vừa lưu thành công.
- Hai ô tại Sigma và danh mục đều là Nguồn TEa vận hành, dùng cùng tên nguồn
  của Sigma và đồng bộ hai chiều cho đúng cặp xét nghiệm–máy. Nguồn chung
  lưu ở `tests.operational_tea_source`, đồng thời ghi `tests.tea_source` để
  giữ tương thích. Hỗ trợ TEa chuẩn hóa PXN, CLIA PT, Ricos và EFLM nhập từ
  database; EFLM giữ riêng giá trị và thông tin truy vết đã nhập. Nguồn đã
  chọn không bị nguồn khác ghi đè khi thiếu giá trị. Cấu hình cũ chưa chọn
  riêng giữ thứ tự PXN rồi nguồn Sigma đã khai. Cổng Bias và ngoại kiểm dùng
  cùng lựa chọn; thay đổi ở Sigma là đổi nguồn vận hành, không phải so sánh.
  Màn Sigma đọc chế độ `operational`: toàn bộ bảng, Tình trạng, biểu đồ và
  báo cáo tính lại theo nguồn vừa chọn, giữ CV/Bias/Mean của từng kỳ. Không
  cần nút tính lại. Chế độ đọc `stored` giữ căn cứ đã lưu để truy vết; màn
  hiện hành mang `savedTea` và `teaSnapshot` gốc để sửa CV/Bias không ghi
  nguồn đang tính lên dữ liệu TEa lịch sử. Thiếu nguồn hiện hành thì báo
  thiếu, không tiếp tục hiện Sigma theo nguồn cũ.
  Snapshot kỳ cũ giữ nguyên. Kỳ cũ chưa chụp TEa được giữ giá trị đang hiển
  thị cùng nguồn thực đã giải trong chính giao dịch đổi cấu hình. Mức chưa
  có TEa (null) vẫn được giải từ nguồn hợp lệ để tính Sigma; không khóa
  trạng thái thiếu, kể cả cờ teaLocked cũ đã ghi nhầm cho null.
  Form đặt Nguồn TEa và Tiêu chí CLIA/TEa% cùng hai
  cột với Tên/Đơn vị và Phương pháp/Số thập phân, trên ô Hoá chất. Giá trị
  đọc từ catalog/hồ sơ PXN; CLIA tuyệt đối giữ đơn vị và quy đổi tại đúng
  nồng độ của từng mức QC hoặc mẫu ngoại kiểm. Danh mục giữ thêm giới hạn
  theo đơn vị gốc của văn bản CLIA (`cliaAbsoluteOther`), ví dụ glucose
  6 mg/dL. Chỉ tự đổi tiền tố của cùng một đơn vị. Không khớp đơn vị hoặc
  thiếu Mean thì tiêu chí có vế tuyệt đối chưa tính được và nêu lý do,
  không lấy riêng vế phần trăm.
  Ở Sigma, dưới từng mức ghi TEa% quy đổi và Mean kèm đơn vị thực dùng.
  Mean lấy từ căn cứ giải TEa/snapshot của mức; kỳ cũ chưa lưu căn cứ Mean
  thì báo "Chưa lưu Mean", không gán Mean hiện hành cho snapshot lịch sử.
  Trong danh sách, TEa chuẩn hoá của phòng xét nghiệm đứng đầu và là mặc
  định khi thêm mới; ô chưa có giá trị chỉ ghi "Chưa có", không có chú thích
  dài bên dưới hàng TEa.
- Bảng TEa tham chiếu chỉ lưu khi giá trị số thực sự đổi; bấm vào/rời ô hoặc
  đổi cách viết số không tạo ghi đè hay nhật ký. Nhãn Đã sửa/Khôi phục chỉ
  hiện khi CLIA hoặc Ricos khác giá trị mặc định trong danh mục. Nhập lại
  mặc định gỡ ghi đè của riêng ô đó, giữ hồ sơ PXN và giá trị còn lại.
- Khi đổi lô từng mức, báo cáo và cổng huỷ điểm giữ ngữ cảnh đầy đủ của lần
  chạy cũ, kể cả nhóm lô vẫn vận hành ở mức khác. Các mức còn gán hiện hành
  trong lần chạy đó không được nhận kết luận từ một tập đang thiếu mức cũ.
- Chi tiết Lịch sử dữ liệu giữ cột Z và dùng cột Kết luận QC lấy từ cùng
  nguồn đánh giá với báo cáo nội kiểm, trước khi chia bảng theo mức/lô hoặc
  phân trang. Hiển thị Đạt/Cảnh báo/Loại/Chưa đánh giá; một mức không tự
  vi phạm nhưng thuộc lần chạy bị loại vẫn hiện Loại, kèm mức gây loại.
  Luật vi phạm và mức gây loại hiển thị ngay dưới nhãn, không chỉ trong tooltip.
  Dòng phụ chỉ ghi tên luật (ví dụ 4-1s); điểm bị loại do mức khác ghi
  "Bị loại theo Mức 1", không lặp lời giải thích dài của tooltip.
  Không suy kết luận QC từ khoảng Z của điểm riêng lẻ.
- Thay đổi danh mục theo nhiều máy và chuyển lô giữa các nhóm cũng phải giữ
  lần chạy bị loại chưa lập hồ sơ trong hàng chờ NCE. Tạo nhóm mới bằng lô
  đang dùng không được bỏ qua cổng này; bị chặn thì hoàn nguyên cả lần ghi.

### Quy tắc bổ sung sau rà soát 14 thẻ ngày 02/01/2027

Căn cứ và kết quả nằm trong [báo cáo rà soát](<Lịch sử/2027-01-02 - Rà soát toàn bộ 14 thẻ.md>).

**Nhập QC và Westgard**

- Ô số dùng chung `DecimalInput`, nhận cả dấu phẩy và dấu chấm. Chuỗi không
  đọc được thì báo lỗi, không tự bỏ ký tự.
- Thứ tự lần chạy trong ngày tính bằng `runOrdinals()`, đếm cả lần đã huỷ và
  mọi mức. Mức nhập tay sau mặc định ghép vào lần LIS mới nhất còn thiếu mức.
- Nhập tay được bù vào lô cũ cho ngày lô đó còn vận hành, gồm cả ngày đổi lô,
  với Mean/SD của ngày ấy. Ngày vận hành lấy theo lúc đổi thật trên ứng dụng
  (`replacedLotOnDate()`). Lần nhập bù bị loại vào hàng chờ NCE.
- LIS chỉ nhận lô đang dùng hoặc song song. Nhận giá trị vượt ±5 SD phải xác
  nhận đúng độ lệch. Điểm làm đổi kết luận lần khác phải có lý do.
- Panel chỉ áp cho màn hình vận hành: Nhập QC, Westgard, Tổng quan và hàng chờ
  NCE. Báo cáo, biên bản tháng, chữ ký, khoá kỳ và Sigma đánh giá theo lô.
- Chuỗi liên mức bị cắt khi một mức đổi đích mà đợt hiện tại đã có điểm theo
  đích cũ của mức đó. Mức nhập muộn không tạo thêm mốc cắt.

**Cấu hình chung**

- Sửa Mean/SD của lô chưa có điểm QC là đính chính: thay số, giữ ngày hiệu lực,
  không thêm lịch sử. Lô đã có điểm thì mặc định đổi dải từ hôm nay. Chọn đính
  chính phải có lý do, áp từ đầu dải sai và bị chặn nếu chạm kỳ đã khoá.
  Mean/SD đã chốt trên điểm không đổi.
- Chỉ đưa vào vận hành lô đã tới ngày mở, còn hạn và chưa hết dùng. Không xoá
  hồ sơ chuyển lô đã có kết luận.
- Chất TEa tự thêm không được trùng tên, viết tắt hoặc tên khác của danh mục.

**Khắc phục sự cố và ngoại kiểm**

- QC theo dõi CAPA và nội kiểm cùng ngày ngoại kiểm đọc theo lô lúc chạy. Lô đã
  thay vẫn tính, lô song song đang chờ thì không. Đánh giá ký trước 02/01/2027
  được đối chiếu thêm theo cách đọc cũ.
- Ngày kết luận Hiệu quả không được trước QC xác minh muộn nhất và giờ sửa xong.
- Huỷ hồ sơ NCE không xoá yêu cầu xử lý của lần bị loại. Huỷ điểm của lần chạy
  đã có hồ sơ đóng bao đủ điểm thì liên kết hồ sơ đó, không mở hồ sơ mới.
- Hàng chờ NCE kèm tên máy khi trùng tên xét nghiệm. Mốc chỉ biết ngày không
  hiện giờ.
- Hồ sơ ngoại kiểm chỉ bao các mẫu đi cùng đã ghi lúc lập (`covered_keys`). Mẫu
  thêm sau phải xem xét riêng. Đính chính mẫu đứng tên không làm mẫu đi cùng mất
  hồ sơ. Huỷ hồ sơ thì phiếu phân tích và phiếu năm phải xem xét lại.
- Phiếu năm của một máy tính cả đợt đã ký theo phạm vi Tất cả máy.

**Báo cáo, kho và so sánh hoá chất**

- Biên bản tháng nêu số điểm chưa đánh giá khi lớn hơn 0. Báo cáo của một nhóm
  lô nêu số điểm và hồ sơ thuộc nhóm lô khác. Bản in Six Sigma có U tại Mean kèm
  đơn vị, thành phần tương đối ghi %.
- Sửa hoa thường của số lô là đổi cách viết chính lô đó. Hồ sơ đang nhập và sự
  kiện của kỳ còn mở đổi theo, hồ sơ đã chốt giữ nguyên. Đổi hẳn số lô ở phiếu
  nhập cuối phải xác nhận: hồ sơ đang nhập đi theo, hồ sơ đã chốt và sự kiện ở
  lại lô cũ.
- Tên mặt hàng so không phân biệt hoa thường và khoảng trắng. Số lượng có đúng ba
  chữ số sau một dấu phải xác nhận.
- Passing–Bablok giữ các cặp cùng x khác y với độ dốc ±vô cực.

**Quản trị**

- Máy trạm không có thẻ Người dùng và Nhật ký. Cấu hình chung và Cài đặt chỉ xem
  (`useCanManage()`), riêng hàng chờ LIS vẫn nhận hoặc bỏ được.
- Firebase dừng tự đẩy khi máy khác đã đưa bản mới. Sau nâng cấp, lần đẩy đầu
  nhận bản đang có làm mốc.
- Sao lưu tự động báo lỗi khi giờ máy sớm hơn bản gần nhất và giữ bản vừa tạo.
- Chế độ vận hành chặn phục hồi làm mất hoặc đưa về bản cũ kỳ Sigma, phép so sánh
  hoá chất và hồ sơ chuyển lô.

## 4. Giao diện và báo cáo

- Các màn đăng nhập, khởi tạo quản trị, đổi mật khẩu bắt buộc và kích hoạt
  dùng chung nền `.auth-overlay` với mẫu Naviva xanh đậm nằm ngang
  (trang 1 của PDF được cung cấp), kết xuất thành ảnh trong `renderer/assets`.
  Nền phủ kín và giữ tỷ lệ; khung biểu mẫu trắng ở giữa. Tài nguyên được đóng
  gói cùng ứng dụng, không phụ thuộc đường dẫn OneDrive hay kết nối mạng.
- Thanh điều hướng dùng ảnh Naviva `naviva-sidebar-pattern.png` ở cả chế độ
  mở rộng và thu gọn. Ảnh phủ kín, giữ tỷ lệ và căn theo đỉnh chữ V.
  Chữ, nhãn nhóm và biểu tượng dùng màu sáng, mục đang chọn có điểm nhấn xanh ngọc.
- Tổng quan chọn điểm gần nhất theo ngày và mã lần chạy tự nhiên dùng chung;
  thiếu Mean hoặc SD không được coi là đủ dải QC. Khi chưa có xét nghiệm
  đang vận hành, hiện hướng dẫn cấu hình. Xét nghiệm chưa có điểm
  QC chưa được đánh giá Westgard. Bấm vào thẻ máy để xem Z-score.
  Nút ba chấm ở góc phải thẻ chọn máy và mở danh sách xét nghiệm
  trong khung trượt từ cạnh phải màn hình. Danh sách máy giữ vị trí cuộn.
  Tổng quan và Kho theo ngày của máy chủ. Khi phiếu nháp
  qua nửa đêm, cần kiểm tra ngày trước khi lưu.
  Nếu đã có điểm QC nhưng mức tương ứng thiếu Mean/SD hợp lệ, Tổng quan
  báo “Chưa đánh giá”, đồng thời vẫn ưu tiên các tín hiệu cảnh báo hoặc loại
  bỏ từ mức đã được đánh giá.
  Tổng quan và Ngoại kiểm chỉ
  nhận dữ liệu/lỗi của lượt tải mới nhất; biên bản tháng phải mở lại nút tải
  khi đọc lỗi, không để trạng thái đang tổng hợp bị treo.
- Tổng quan nhóm xét nghiệm đang vận hành theo mã máy. Mỗi thẻ đếm xét
  nghiệm đã nhập đủ các mức hôm nay trong cùng lần chạy mới nhất, tách khỏi
  kết luận của điểm gần nhất.
  Thẻ đang chọn dùng nền nhạt. Vạch trái luôn theo trạng thái QC của máy,
  kể cả khi mở khung trượt hoặc chọn máy khác. Nhãn trạng thái chỉ dùng
  màu và chữ. Từng số đếm có màu riêng ngay cả khi cùng máy vừa có xét
  nghiệm bị loại (đỏ), vừa có cảnh báo (vàng cam). Trên mọi thẻ máy, thanh
  tiến độ nằm trọn một dòng dưới các số đếm. Thanh tiến độ lấy tổng số
  xét nghiệm của máy làm mẫu số. Chỉ phần đủ mức hôm nay được tô theo
  kết luận gần nhất của từng xét nghiệm, mỗi xét nghiệm tính một lần.
  Xám đậm là đủ mức nhưng chưa đánh giá được, xám nhạt là chưa đủ mức.
  Danh sách xét nghiệm cuộn riêng trong khung trượt. Ô tìm theo tên hoặc
  mã viết tắt không phân biệt chữ hoa và dấu tiếng Việt. Lọc giữ nguyên
  thứ tự ưu tiên, số liệu tổng hợp và biểu đồ Z-score. Đóng khung trượt
  sẽ xoá từ khoá.
  Tiêu đề danh sách hiển thị ngày máy chủ. Thẻ máy chỉ hiện ngày gần nhất
  khi khác ngày này. Trong khung trượt, mỗi cảnh báo hoặc vi phạm
  giữ quy tắc và chỉ hiện ngày nếu điểm của chính mức đó thuộc ngày khác.
  Rê chuột lên máy hoặc dòng cảnh báo để xem ngày đầy đủ.
  Các bộ lọc Vi phạm và Cảnh báo xét kết luận gần nhất. Chưa chạy là máy
  chưa có điểm hôm nay, Chưa đủ mức là máy đã bắt đầu nhưng còn xét nghiệm
  thiếu mức. Các nhóm này có thể giao nhau. Máy thiếu dải có thêm bộ lọc
  Thiếu Mean/SD. Đạt yêu cầu đủ mức và không còn cảnh báo, vi phạm hay
  thiếu dải. Chọn dòng trong khung trượt để mở bảng nhập đúng tháng, cuộn
  tới ngày và mức QC của kết quả rồi đánh dấu đúng điểm theo mã điểm.
  Dòng “Chưa nhập hôm nay” dẫn tới mức còn thiếu của ngày máy chủ.
  Ngày gần nhất là ngày QC, không suy ra giờ chạy từ thời điểm lưu.
- Biểu đồ 7, 14 hoặc 30 ngày dùng ngày máy chủ, chỉ tính điểm chưa huỷ thuộc
  lô đang vận hành có Mean/SD hợp lệ. Tỷ lệ đạt mỗi ngày là số điểm đạt
  trên tổng số điểm đã đánh giá. Điểm cảnh báo (kể cả CUSUM) và mọi điểm
  thuộc lần chạy bị loại đều nằm trong mẫu số và không tính vào tử số.
  Mặc định chọn Hôm nay theo ngày máy chủ. Tỷ lệ, thanh màu và ba số đếm
  chỉ tính điểm hôm nay, biểu đồ vẫn hiển thị 7 ngày gần nhất để đối chiếu.
  Nhãn dưới biểu đồ ghi rõ kỳ xu hướng giữa ngày đầu và ngày cuối.
  Chú thích khi rê chuột phân biệt số điểm QC, số xét nghiệm và số máy.
  Khi chọn 7, 14 hoặc 30 ngày, cả khung cùng dùng kỳ đã chọn đến hết hôm nay.
  Tỷ lệ cả kỳ lấy tổng số điểm đạt chia cho tổng số điểm đã đánh
  giá. Chỉ hiện 0% và 100% khi tỷ lệ thực đúng bằng hai giá trị này.
  Nếu làm tròn đến một chữ số thập phân chạm biên thì hiện `<0,1%` hoặc
  `>99,9%`. Ngày trống không góp vào mẫu số. Tiến độ trên thẻ máy vẫn theo
  hôm nay. Phần trăm dùng màu chữ trung tính. Thanh bên cạnh chia theo
  số điểm đạt, cảnh báo và bị loại. Một điểm cảnh báo trong lần chạy bị
  loại chỉ tính vào nhóm bị loại. Nếu máy chủ cũ chưa trả đủ thông tin
  để phân loại thì chỉ hiển thị tỷ lệ và số điểm đạt trên tổng số điểm.
  Không nối qua ngày thiếu dữ liệu. Các bộ đếm theo ngày lấy từ lượt
  đánh giá có sẵn, không truy vấn từng máy hoặc từng mức từ giao diện.
- Khung Công việc trong ca nhận thêm nhắc việc từ `dashboard:reminders`.
  Máy chính lọc theo quyền từng trang trước khi trả kết quả. Với tháng liền
  trước có điểm QC và chưa khoá, nhắc ký hoặc ký lại khi bản đã ký không còn
  khớp. Khi bản ký còn khớp, nhắc quản trị viên khoá kỳ. Chỉ máy chính của
  quản trị viên đọc lịch sao lưu tự động. Dùng lại `autoBackupDue` và trạng
  thái lỗi của lần chạy, không suy từ thời gian xuất bản sao lưu thủ công.
- Tồn kho tính tới ngày máy chính, loại giao dịch đã huỷ, tính phiếu đảo
  từ ngày đảo. Nhắc từng lô còn tồn đã hết hạn hoặc còn tối đa 30 ngày.
  Tổng tồn tối thiểu cộng các lô còn dùng được theo mã mặt hàng. Lô còn
  dùng được đã xuất lần đầu, chưa có hồ sơ hoặc sự kiện miễn còn hiệu lực
  được nhắc so sánh theo mã lô, không xét tên. Chỉ đọc khi có quyền tương ứng.
- Quản trị viên đặt số lượng tối thiểu và ngày bảo trì tiếp theo trong
  Cài đặt trên máy chính. Lưu từng mốc trong `app_meta` theo loại và mã,
  kiểm tra giá trị cũ khi ghi. Mốc tồn chung `shiftReminder:minimum:*` là
  số nguyên theo đơn vị từng mặt hàng, kể cả hàng mới. Ưu tiên mốc riêng,
  bỏ mốc riêng thì dùng lại mốc chung. Không có mốc thì không nhắc. Bảo trì nhắc
  trước 7 ngày, ẩn khi có sự kiện bảo trì còn hiệu lực từ ngày hẹn trở đi.
- Đầu trang Tổng quan đặt Công việc trong ca cạnh tỷ lệ điểm QC đạt, tiếp
  đến là Giám sát theo máy. Số máy đã chạy và số xét nghiệm đủ mức hôm nay
  nằm cạnh tiêu đề, luôn tính trên toàn bộ máy dù đang lọc. Chuông trên tiêu đề và
  Xem tất cả mở chung khung trượt. Giờ cập nhật trên tiêu đề là giờ cục bộ
  khi nạp thành công QC và NCE, độc lập với lịch ngoại kiểm và ngày chạy QC.
  Chuông đếm tổng, tiêu đề công việc tách số cần xử lý và số theo dõi, trang
  chính hiện tối đa ba dòng. Cần xử lý gồm các mức QC bị loại trước, rồi
  các hồ sơ NCE, lịch ngoại kiểm và lô đã quá hạn theo hạn sớm nhất.
  Theo dõi gồm mức thiếu Mean/SD, cảnh báo QC, biên bản, khoá kỳ, so sánh lô
  và hạn sắp tới. Tồn dưới mức tối thiểu, sao lưu lỗi hoặc quá hạn, vật tư
  hết hạn và bảo trì quá hạn thuộc Cần xử lý.
  Nút Xem QC trên trang chính và trong khung Công việc trong ca mở bảng
  nhập đúng tháng, cuộn tới và đánh dấu điểm QC của dòng đã chọn.
  Tổng quan đọc NCE qua `listNceSummary`, chỉ gồm mã, xét nghiệm, trạng thái,
  hạn và người phụ trách. Mô tả chỉ kèm khi người đọc mở được Khắc phục sự cố.
  Danh sách đầy đủ `listNce` theo quyền thẻ đó.
  Danh sách và chuông cập nhật khi hồ sơ NCE thay đổi. Lịch ngoại kiểm
  cập nhật cả khi đổi tên máy. Người chỉ có quyền Tổng quan vẫn xem được
  mức và trạng thái xét nghiệm nhưng không có liên kết sang Nhập QC.
  Lô đang dùng chung chỉ đếm một lần theo mã lô. Chỉ tính hạn dùng khi
  ngày hợp lệ theo lịch. Người có quyền cấu hình
  mở đúng lô từ nút Xem lô. Khi đặt cạnh nhau, hai khung dùng chung chiều
  cao và hàng tiêu đề kể cả khi không có việc. Khi xếp dọc, mỗi khung
  cao theo nội dung riêng.
- Mỗi lịch ngoại kiểm hiện loại mẫu, đợt, máy, hạn nộp và nút mở lịch
  nếu có quyền truy cập. Đọc ngoại kiểm độc lập
  với lượt tổng hợp QC, chỉ nhận phản hồi mới nhất; không báo hết việc khi
  còn lịch cần nộp, đang tải hoặc đọc lịch lỗi. Nút mở từng lịch định vị theo
  mã lịch riêng, chọn đúng tháng/ngày hạn nộp, bỏ lọc loại mẫu và đưa chi tiết
  đợt vào tầm nhìn; các lịch cùng chương trình–đợt vẫn phân biệt theo nhóm máy.
- Khi đăng nhập, tài khoản có quyền vào Ngoại kiểm nhận một hộp nhắc chung
  cho các lịch quá hạn, đến hạn hôm nay và còn 1–3 ngày. Quản trị xem mọi lịch
  cần nộp, các tài khoản khác chỉ nhận lịch mình phụ trách. Máy chủ lưu ngày
  đã nhắc trong `app_meta` theo mã tài khoản, dùng chung trên các máy trạm.
  Không có lịch cần nhắc thì không ghi ngày. Hộp nhắc chỉ liệt kê máy còn
  thiếu kết quả, xếp hạn sớm nhất trước. Bấm tên chương trình để mở đúng
  lịch đó. Nút Mở lịch ngoại kiểm định vị lịch đầu tiên trong bảng.
  Cảnh báo thường trực trên Tổng quan và Lịch vẫn dùng ngưỡng 7 ngày.
- Lịch sử dữ liệu giữ thứ tự mức QC; trong từng mức, lô đang dùng đứng đầu,
  các mốc lô cũ xếp theo ngày bắt đầu hiệu lực từ mới đến cũ. Mốc thiếu ngày
  đứng cuối; khi trùng hoặc cùng thiếu ngày thì mốc ghi sau đứng trước.
  Thanh lọc phía trên bảng luôn hiện máy, Panel QC, ô tìm xét nghiệm theo tên
  hoặc số lô và danh sách mức QC. Chỉ vô hiệu hoá ô Panel QC khi máy chưa có
  panel. Khi đổi máy, ưu tiên cùng xét nghiệm và đơn vị nếu có. Bộ lọc trở
  về Tất cả panel để tra được cả xét nghiệm chưa thuộc panel. Khi chọn panel,
  giữ xét nghiệm đang xem nếu thuộc panel đó. Nếu không, chọn xét nghiệm
  đầu tiên theo thứ tự đã cấu hình.
  Đổi máy, panel hoặc xét nghiệm trở về Tất cả mức. Lọc mức chỉ
  thay đổi phần hiển thị, giữ nguyên thứ tự lô và dữ liệu chi tiết.
  Bảng điểm QC trong Chi tiết xếp ngày mới nhất trước, cùng ngày xếp lần chạy
  sau trước (thứ tự số tự nhiên, ví dụ 10 trước 2), rồi mới phân trang.
  Cột Mean và SD ưu tiên cặp giá trị đã lưu tại điểm QC. Người thực hiện
  ưu tiên họ tên lúc nhập. Nếu điểm cũ thiếu họ tên hoặc chỉ lưu tên đăng
  nhập, tra họ tên theo mã tài khoản rồi mới dùng tên đăng nhập nếu cần.
  Thứ tự biểu đồ và chuỗi đánh giá QC giữ nguyên từ cũ đến mới.
  Góc phải phía trên bảng điểm có bộ lọc Tất cả/Đạt/Cảnh báo/Loại, dùng đúng
  Kết luận QC đang hiển thị (gồm loại theo mức khác). Lọc trước phân trang,
  đổi bộ lọc về trang đầu; mở lô khác trở về Tất cả. Tất cả gồm cả điểm chưa
  đánh giá. Số điểm hiển thị dạng số khớp/tổng khi lọc; số liệu tích luỹ giữ
  toàn bộ điểm của lô, không phụ thuộc bộ lọc kết luận.
- Hồ sơ TEa chuẩn hoá dùng một trang. Khối Thiết lập TEa có hai nút radio
  liền nhau. TEa chung nằm cạnh tên xét nghiệm và đơn vị. TEa theo mức
  có sáu cặp ô chọn và ô nhập phía dưới. Căn cứ áp dụng và Hiệu lực và
  phê duyệt nằm cạnh nhau, xếp dọc khi khung hẹp. Khi sửa, mở Lịch sử
  phiên bản ở cuối biểu mẫu để xem các lần lưu trước.
  Chế độ theo mức không có TEa chung/dự phòng và gửi
  `labValue` rỗng khi lưu; chỉ chế độ chung mới lưu giá trị chung. Đổi qua
  lại vẫn giữ bản nháp trong lần mở biểu mẫu; không tự sửa các hồ sơ cũ.
- Người chuẩn bị và người duyệt hồ sơ TEa chọn từ tài khoản đang hoạt động,
  hiển thị họ tên kèm tên đăng nhập. Hồ sơ vẫn lưu bản tên tại thời điểm lập;
  tên đã lưu hiện riêng khi sửa, không đổi theo tài khoản bị đổi tên/ngừng dùng.
- Ứng dụng được tối ưu cho desktop. Màu sắc, kích thước, khoảng cách, tiêu đề
  và control sử dụng token trong `app/renderer/styles/`.
  Thang chữ màn hình: nội dung chính/ô nhập/nút 14px, nội dung bảng/tiêu đề
  cột/nhãn/bộ lọc 13.5px, chữ phụ/thông tin nguồn 13px. Chữ phụ cũ 11–12px
  dùng lại cỡ 13px; tiêu đề lớn và KPI giữ cấp bậc riêng. Rà bố cục ở cửa sổ
  hẹp khi đổi thang, cho nhãn xuống dòng hoặc cuộn bảng thay vì cắt chữ.
- Khi sửa giao diện, ưu tiên component và token dùng chung thay vì thêm giá trị
  cục bộ. Giữ các thao tác nguy hiểm có xác nhận rõ ràng.
- Ô tìm/chọn xét nghiệm và gợi ý tên trong form Thêm xét nghiệm dùng chung
  kiểu danh sách nhẹ có đường phân cách. Bấm vào tên đã chọn sẽ chọn toàn bộ
  chữ để gõ thay, có nút × để tìm lại nhanh trong toàn app. Với ô chọn có sẵn,
  nút này chỉ xoá nội dung tìm, giữ xét nghiệm đang xem cho tới khi chọn mục
  mới; Escape hoặc rời ô khôi phục tên đã chọn. Với ô tên trong form thêm/sửa,
  nút × xoá tên trong bản nháp và gỡ liên kết gợi ý TEa như khi xoá bằng bàn phím.
  Tab không tự mở danh sách. Các ô chọn chỉ nhận xét nghiệm
  có sẵn, giữ lựa chọn cũ khi huỷ tìm kiếm; form tạo mới vẫn cho nhập tên tự
  do. Nút xuất trên cùng hàng căn theo ô chọn, không dùng nhãn trống để đẩy nút.
- Danh sách xổ xuống mở bằng chuột không có vòng focus quanh mục được chọn,
  kể cả lần mở đầu. Thao tác bàn phím khôi phục vòng focus chung ngay khi
  điều hướng; giữ nguyên nền mục đang chọn và hành vi chọn giá trị.
- Lỗi nhập liệu trong biểu mẫu dùng `useInvalidField` để đánh dấu viền đỏ và
  focus vào ô cần sửa. `FormErrorMessage` đặt lời nhắc ngay dưới trường đó,
  gỡ lời nhắc khi người dùng sửa ô; không gom lỗi nhập liệu ở đầu biểu mẫu.
  Đây là quy tắc bắt buộc cho toàn app, kể cả đăng nhập, kích hoạt, danh mục,
  nhập QC, Sigma, EQA, báo cáo và hồ sơ NCE. Kiểu dáng duy nhất nằm ở khối
  `QUY TẮC LỖI BIỂU MẪU TOÀN APP` trong `styles/app.css`; không tạo dải lỗi
  riêng ở đầu modal. Lỗi thao tác không gắn với ô nhập (quyền, mạng nội bộ,
  kết nối, lỗi ghi...) dùng `reportFormError`/`errorDialog` mở hộp thoại lỗi
  chung, luôn thấy được khi cuộn biểu mẫu và giữ dữ liệu đang nhập. Dải
  `.alert` chỉ dành cho trạng thái nghiệp vụ cần hiển thị liên tục như lỗi tải,
  dữ liệu nguồn không hợp lệ, xung đột phiên bản hoặc kết quả chưa xác định.
  Các trường nằm cùng một hàng phải căn từ trên; lời nhắc dưới một trường chỉ
  làm hàng đó cao thêm để đẩy hàng kế tiếp xuống, không được kéo lệch trường
  bên cạnh. `.field`, các helper hàng/lưới dùng chung và lưới biểu mẫu đặc thù
  đều phải giữ `align-self/align-items: start` cho nguyên tắc này.
- Màn kích hoạt dùng cùng `AuthBrand`, khung đăng nhập, control và focus chung.
  Tiêu đề có cấp bậc riêng, mã máy có thao tác sao chép; chỉ hiện cảnh báo khi
  giấy phép lỗi/hết hạn. Không dùng nhãn nhỏ của khối thiết lập làm tiêu đề.
- Giấy phép đã kích hoạt hiển thị hạn dùng tại chân menu trái (thu gọn thì
  có biểu tượng và tooltip). Từ 7 ngày lịch Việt Nam trở xuống, nhắc gia hạn
  dưới tiêu đề trang bằng trạng thái warning chung; không đưa nhắc này vào
  bản in. Giấy phép vĩnh viễn không có cảnh báo. Trạng thái lấy từ main và
  được nạp lại mỗi phút; giao diện không tự quyết định quyền sử dụng.
- Lưu trữ nhật ký trên máy chính cố định mốc và đoạn đầu của chuỗi ngay khi xem trước.
  Sau xác thực, người thao tác chọn lại CSV vừa lưu để đối chiếu từng byte. Mọi
  khác biệt hoặc huỷ chọn đều giữ nhật ký. Khi ghi phải khớp đúng người, mã
  xem trước dùng một lần, số tháng và nội dung đoạn đã xuất trong giao dịch.
- Nhật ký lọc theo thời gian, người dùng, loại hành động và từ khoá ở truy vấn,
  trước khi đếm và phân trang. Kiểm chuỗi hash, xuất CSV và lưu trữ luôn tính
  trên toàn bộ nhật ký, không theo bộ lọc.
- Nhật ký hiển thị và tìm kiếm theo tên đối tượng khi tra được tên từ mã.
  Dòng gốc và CSV vẫn giữ giá trị đã ghi tại thời điểm thao tác.
- Khi tạo hoặc sửa người dùng, chữ viết tắt được lấy từ họ tên. Biểu mẫu
  nhóm các thẻ theo chức năng trong phạm vi cho phép của vai trò đã chọn.
- Sửa người dùng, máy xét nghiệm và phép so sánh hoá chất gửi phiên bản đã đọc.
  Khi dữ liệu gốc thay đổi, đối chiếu bản mới trước khi lưu. Khoá tài khoản
  chỉ cập nhật trạng thái. Các cặp đo đang xung đột được giữ trên biểu mẫu.
  Phép so sánh hoá chất nối các lần ghi liên tiếp của chính biểu mẫu
  (`renderer/lib/version-chain.ts`). Riêng xác nhận độ bao phủ luôn gửi đúng
  phiên bản đang xem.
- Khi thay hoá chất, lô, loại mẫu, đơn vị hoặc dữ liệu đo, người thực hiện
  phải xác nhận lại độ bao phủ. Nhật ký lưu phiên bản bộ đo được xác nhận.
- Lịch ngoại kiểm hỏi lại khi năm hạn nộp cách năm chương trình trên một năm.
  Các quy tắc ngày hợp lệ và thứ tự ngày vẫn áp dụng. Thời điểm sao lưu trên
  trang Cài đặt dùng giờ Việt Nam và năm đủ bốn chữ số.
- Báo cáo Excel và PDF lấy dữ liệu tại thời điểm xuất. Tiêu đề đơn vị, địa chỉ,
  biểu mẫu và thông tin ký duyệt lấy từ phần cài đặt hiện hành. Biên bản QC tháng
  đã ký lấy thông tin từ bản chụp lúc ký.
- PDF và Excel dùng chung tên tiếng Việt có dấu qua renderer/lib/report-filenames.ts.
  Tên gồm loại báo cáo, thông tin phân biệt và thời gian của báo cáo. Ngày ghi
  DD-MM-YYYY, kỳ tháng ghi MM-YYYY, tổng kết năm giữ YYYY. Khoảng có hai
  mốc khác nhau nối bằng “đến”. So sánh hoá chất dùng ngày thực hiện, nếu chưa
  nhập thì dùng ngày xuất theo đồng hồ nghiệp vụ.
  Nội kiểm ngày, Westgard và Sigma thêm máy, nhóm lô nếu có. Khi buộc rút
  gọn tên, giữ ngày và thêm mã phân biệt cho phần chữ đã rút gọn.
- Các mẫu in/PDF dùng Arial và thang chữ chung ở `app/main/domain/report-typography.ts`:
  tiêu đề 14pt, tiêu đề mục 11pt, nội dung 10pt, bảng 9,5pt; bảng nhiều cột
  8,5pt, chú thích 9pt và thông tin phụ 8pt. Nội kiểm, Westgard, Sigma,
  so sánh hoá chất, biên bản tháng và phiếu ngoại kiểm cùng dùng thang này.
  Word ngoại kiểm lấy cỡ chữ từ cùng nguồn; chân trang PDF cũng dùng cỡ
  thông tin phụ. Các thay đổi chỉ trình bày, không tính lại dữ liệu/kết luận.
- Báo cáo theo kỳ chỉ biểu diễn dữ liệu của kỳ được chọn; báo cáo nhiều kỳ chỉ
  dùng khi người dùng yêu cầu phạm vi tổng hợp.
- PDF So sánh hoá chất chỉ xuất phép so sánh đang chọn, chờ các ô vừa sửa lưu
  xong và đọc lại dữ liệu trước khi dựng báo cáo. Bản in gồm đủ thông tin đánh
  giá, mọi dòng đo bắt cặp (kể cả dòng thiếu), thống kê, tiêu chí, kết luận và
  hai biểu đồ tương quan/Bland–Altman. Màn hình và PDF dùng chung component
  trình bày kết quả và biểu đồ; thống kê luôn lấy từ main. Khi thiếu cỡ mẫu,
  giữ thông báo chưa đủ dữ liệu, không tạo kết quả hoặc biểu đồ giả. Bảng đo
  lặp tiêu đề khi qua trang; từng biểu đồ và khu vực ký được giữ nguyên khối.
  Stylesheet PDF hoá chất nằm riêng ở `renderer/print/reagent.css`, nạp bằng
  `?raw` vào HTML bản in, không đưa vào cascade CSS của màn hình.
- Báo cáo nội kiểm theo ngày mặc định chọn tất cả xét nghiệm cho tới khi
  người dùng chọn một xét nghiệm cụ thể ở một trong ba thẻ. Máy chỉ có một
  Panel đang dùng thì tự chọn Panel đó, trừ khi xét nghiệm đã chọn nằm ngoài Panel.
  Có thể chọn lại tất cả Panel để xem cả xét nghiệm chưa được gán. Khi chọn
  một Panel, danh sách xét nghiệm và thứ tự trang Excel theo cấu hình Panel,
  nhóm lô chỉ lấy từ các xét nghiệm trong Panel.
- Báo cáo nội kiểm theo ngày lọc nhóm lô QC theo xét nghiệm. Mặc định chọn
  nhóm đang vận hành, nếu không có thì chọn tất cả. Có thể chọn nhóm song
  song, nhóm cũ, đã dừng hoặc lưu trữ. PDF và Excel dùng cùng phạm vi sau
  khi đánh giá đủ chuỗi. Khi chọn một nhóm cụ thể, phụ lục NCE chỉ lấy hồ
  sơ liên kết với lần chạy của nhóm trong khoảng ngày, ưu tiên điểm trong
  ảnh chụp. Chọn tất cả để xem thêm hồ sơ chỉ có ngày phát hiện.
- PDF và Excel nội kiểm theo khoảng ngày dùng chung biểu đồ Levey–Jennings
  với Westgard. Mỗi mức/lô là một đường riêng, tối đa bốn đường mỗi biểu đồ.
  Tên mức và lô nằm ở góc trên bên trái và tự xuống dòng khi dài. Mỗi biểu đồ
  có chú giải ngay bên dưới. Điểm đã huỷ chỉ giữ ở bảng chi tiết.
  Main cung cấp Z/kết luận từ các chuỗi đang chạy, song song, lô cũ và nhóm
  lưu trữ trước khi cắt ngày hiển thị. Bảng chi tiết chia theo mức, tiêu đề
  mức/cột lặp lại khi sang trang. Excel dùng
  mẫu PDF A4 ngang, nhúng ảnh biểu đồ và giữ bảng chi tiết, phụ lục NCE
  tuỳ chọn cùng khu vực ký. Trong Excel, mỗi bảng chỉ có một tiêu đề và
  một hàng tên cột ở đầu bảng, kể cả khi in qua nhiều trang.
  Xuất riêng có một trang “Báo cáo nội kiểm”. Mặc định chọn “Tất cả xét nghiệm”
  để xuất một tệp Excel, mỗi xét nghiệm trong bộ lọc máy có một trang riêng,
  kể cả khi chưa có điểm. Mỗi trang dùng nhóm mặc định của xét nghiệm đó
  hoặc tất cả các lô theo lựa chọn. Khi đã chọn máy, có thể chọn nhóm lô
  cụ thể để chỉ xuất các xét nghiệm thuộc nhóm. Mỗi trang vẫn lọc theo
  các mức/lô thực tế của xét nghiệm, kể cả phụ lục NCE.
  Tệp Excel có tên tiếng Việt kèm phạm vi
  và khoảng ngày, không kèm trang dữ liệu thô. In PDF áp dụng cho từng xét nghiệm.
  Khi kèm phụ lục NCE, lọc theo
  xét nghiệm và ngày lần chạy gốc hoặc lần bị loại tiếp theo. Không tính
  lần chạy lại để mở trả kết quả. Hồ sơ không có lần chạy gốc hoặc lần
  bị loại tiếp theo thì dùng ngày phát hiện.
- Biên bản và khoá kỳ dùng chung tháng, độc lập với khoảng ngày xuất
  nội kiểm. Giữ nháp nhận xét riêng cho từng tháng và nháp cấu hình
  riêng cho từng loại biểu mẫu. Khi ký từ màn hình, đối chiếu số liệu,
  NCE, việc còn tồn và lần ký mới nhất với bản đang xem. Nếu đã thay đổi,
  yêu cầu xem lại trước khi ký. Bản chưa ký đọc lại số liệu lúc in.
- Biên bản xem xét QC tháng chọn tháng và năm riêng, dùng chung kỳ với phần khoá kỳ.
  Bộ lọc máy áp dụng cho bảng số liệu, PDF và Excel. Khi chọn một máy,
  tên tệp và tiêu đề ghi rõ máy, số liệu, hồ sơ NCE và việc còn tồn được
  lọc theo máy. Danh sách NCE trên màn hình và chữ ký vẫn áp dụng toàn kỳ.
  Bản trích từ lần ký ghi rõ kết luận của toàn tháng. Bản ký mới lưu mã máy,
  tên và số sê-ri, kèm danh sách đầy đủ các lần chạy thiếu hồ sơ. Dùng mã
  máy để đối chiếu khi đổi tên. Bản cũ thiếu mã máy chỉ xuất Tất cả máy.
  Nhóm thay đổi đích trong tháng có nhãn ở chi tiết, PDF và Excel. Dịch và
  Bias tiếp tục so với đích cuối của nhóm theo cách tính hiện hành.
  Khi khoá kỳ, xác nhận gắn với cả danh sách việc còn tồn và bản ký mới nhất.
  Nếu có thay đổi, hiển thị lại cảnh báo trước khi ghi. Nhật ký khoá giữ đủ
  các mục người dùng đã xác nhận.
  Nút Xuất Excel cạnh nút in tạo một trang tính A4 ngang gồm số liệu theo máy,
  xét nghiệm, mức và lô, hồ sơ NCE, việc còn tồn và kết luận. Tên tệp ghi
  trạng thái chưa ký hoặc số lần ký được chọn và kỳ báo cáo MM-YYYY.
  Mỗi máy có một bảng, mỗi xét nghiệm một hàng tổng hợp số điểm. Nút Chi tiết
  sau cột Huỷ mở bảng trượt từ phải, kèm tên xét nghiệm, máy, tháng và các
  mức/lô. Danh sách giữ nguyên vị trí, không tự mở xét nghiệm ở bất kỳ bộ lọc nào.
  Mean, SD, CV, giá trị đích, dịch và Bias giữ riêng theo mức/lô. Khi số điểm
  lớn hơn 0, dùng màu đỏ cho điểm bị loại và màu vàng cho điểm huỷ.
  Thống kê từng máy nằm ở đầu bảng của máy đó. PDF và Excel giữ các cột
  Máy, Xét nghiệm, Mức, Lô, sau đó là Điểm QC, Điểm TK, Mean, Mean đích,
  SD, CV %, CV đích %, Dịch (SD), Bias %, Bị loại và Huỷ theo cùng quy ước màu.
  Hồ sơ NCE và việc còn tồn nằm trong mục thu/mở dưới bảng, có nhãn nhắc
  rà soát khi còn việc. Mỗi lần chạy bị loại chưa có hồ sơ được hiển thị
  riêng theo ngày, xét nghiệm, máy và mã lần chạy, trước danh sách hồ sơ đã lập.
  In và xuất Excel bản đã ký mặc định lấy lần ký mới nhất, có thể chọn bản ký trước theo tháng.
  Số liệu, hồ sơ NCE, việc còn tồn, chữ ký, tên đơn vị, logo và biểu mẫu của
  bản in và tệp Excel đều lấy theo lần ký được chọn. Bản ký cũ chưa lưu nhận diện đơn vị
  và biểu mẫu vẫn in được nội dung đã lưu, kèm dòng nêu phần chưa được chụp.
  Khi chưa ký, bản in được ghi rõ là bản chưa ký. Màn hình và cổng khoá kỳ
  tiếp tục dùng số liệu hiện tại.
  Trạng thái ký nằm cạnh tiêu đề. Mục nhận xét và ký cho phép xem lại kỳ,
  tổng số điểm, việc còn tồn và kết luận trước khi xác nhận ký.
  Bản in gộp dọc các ô liền nhau theo máy và định danh xét nghiệm, giữ riêng
  số liệu từng mức/lô.
  Các xét nghiệm khác định danh không gộp dù trùng tên.
  Trong mỗi nhóm máy, xét nghiệm xếp theo thứ tự thêm trong danh mục (cũ
  trước, mới sau), rồi theo mức/lô; không tự sắp lại theo tên xét nghiệm.

## 5. Các khu vực nghiệp vụ

| Khu vực | Trách nhiệm chính |
| --- | --- |
| Cấu hình chung | Máy, xét nghiệm, panel, lô, Mean/SD, TEa và quyền cấu hình |
| Nhập QC | Ghi điểm, theo dõi lần chạy, ghi chú, huỷ điểm và dải vận hành |
| Phân tích Westgard | Đánh giá luật, cảnh báo, lịch sử lô và biểu đồ |
| Six Sigma & Sai số | Kỳ đánh giá, TEa, CV/Bias, MU, OPSpecs và xuất báo cáo |
| Sổ sự kiện máy | Hiệu chuẩn, đổi lô hoá chất, bảo trì và sửa chữa theo máy hoặc xét nghiệm; vạch trên Levey-Jennings và danh sách trong hồ sơ NCE |
| Kho vật tư & hoá chất | [Hướng dẫn vận hành kho](<Vận hành/Kho vật tư và hoá chất.md>), nhập xuất, tồn theo lô, kiểm kê và chốt số dư, danh mục, đối chiếu Excel và xuất báo cáo |
| Phân tích ngoại kiểm | Tổng quan, lịch, báo cáo xem xét và khắc phục: nhập PDF, đối chiếu z/nhóm so sánh, liên kết kết quả cần điều tra với hồ sơ NCE và căn cứ đã chụp |
| Khắc phục sự cố | Hồ sơ NCE theo lần chạy: kiểm soát, cho phép hoạt động trở lại, CAPA, hiệu lực và duyệt độc lập |
| Báo cáo & Biểu mẫu | Nội kiểm theo ngày, biên bản tháng, khoá kỳ và cấu hình biểu mẫu |
| Cài đặt & Kết nối | Hồ sơ đơn vị, sao lưu thủ công và tự động, tự khoá phiên, đồng bộ và cấu hình tích hợp |

Liên kết lô kho, so sánh và đổi lô (lược đồ 30–31)

- `reagent_tests.inventory_lot_id` và `instrument_events.inventory_lot_id` trỏ đến
  mã lô trong kho. Dữ liệu cũ và hồ sơ nhập tay để trống, không suy liên kết
  từ tên hoặc số lô. Khi liên kết hồ sơ nháp, xác nhận độ bao phủ được đặt lại.
- So mã lô bằng `lotKey()` ở kho, so sánh và sự kiện: không phân biệt hoa thường,
  khoảng trắng thừa và dạng Unicode, giữ số 0 đầu. Kho không tạo lô thứ hai chỉ
  khác cách viết. Lô trùng đã có từ trước vẫn tách riêng và chọn theo đúng mã.
- Hồ sơ so sánh giữ danh sách xét nghiệm áp dụng kèm máy và tên lúc chốt trong
  `extra_json.testScope`. Hồ sơ liên kết kho phải có phạm vi mới được chốt, đổi
  phạm vi làm mất xác nhận độ bao phủ. Sự kiện đổi lô chỉ dùng hồ sơ cho xét
  nghiệm trong phạm vi trên đúng máy, không dùng cho toàn máy. Sau khi ghi, không
  đổi máy hay thêm xét nghiệm. Hồ sơ cũ chưa có phạm vi không làm căn cứ mới.
- Nhật ký sửa hồ sơ so sánh ghi giá trị trước và sau của từng trường và từng cặp.
- Với từng mã lô, lấy hồ sơ tạo gần nhất chưa huỷ theo thứ tự danh sách
  So sánh hoá chất. Hồ sơ đang nhập hoặc không đạt không được thay bằng
  một kết quả đạt cũ. Khi ghi đổi lô từ kho, máy chính đối chiếu quyền,
  mã hồ sơ, cả hai số lô, ngày thực hiện, trạng thái chốt và kết quả sàng lọc.
- Khi đủ 20 cặp, `calculateReagentComparison()` tính thêm Bias có dấu ở ba vùng
  nồng độ thấp, giữa, cao theo hạng của lô cũ. Mẫu cùng nồng độ ở chung một vùng.
  Kết luận sàng lọc giữ nguyên. Hồ sơ đạt sàng lọc mà có vùng chạm hoặc vượt
  ngưỡng Bias thì `needsReview` bật, máy chính từ chối ghi đổi lô cho tới khi quản
  trị viên trên máy chính ghi lý do bằng `reviewReagentZones`. Quyết định và số liệu
  lúc đó nằm trong `extra_json.zoneReview`, chỉ ghi một lần sau khi hồ sơ đã chốt.
  Sự kiện đổi lô đã ghi trước đó không bị xét lại.
- Bảng Tồn kho kết thúc bằng Trạng thái hạn dùng và Thẻ kho. Người có quyền
  lập hồ sơ so sánh có thể mở Thẻ kho của lô để lập hồ sơ. Phiếu xuất sử dụng
  hiển thị ô so sánh khi chọn lô có số, không xét tên hoặc nhóm hàng.
  Sau khi lưu, dùng dấu `is_first_out` để hiện nhãn trên dòng Lô mới trong
  nhật ký Nhập xuất. Nhãn có mũi tên mở hồ sơ hoặc tạo hồ sơ mới. Chỉ mã lô
  xác định liên kết, không tự tạo hồ sơ khi xuất.
- Khi chưa có phiếu xuất sử dụng còn hiệu lực và chưa có hồ sơ so sánh,
  phiếu xuất cho chọn **So sánh** (mặc định) hoặc **Không yêu cầu so sánh**.
  Lưu `inventory_lots.comparison_not_required` cùng giao dịch xuất, theo mã lô.
  Các lần sau chỉ hiện trạng thái, kể cả khi nhập bù. Lô không yêu cầu
  so sánh không phát sinh nhắc so sánh trên Tổng quan. Lô đã xuất mà chưa có
  hồ sơ hoặc chưa được miễn vẫn nhắc khi hết tồn hoặc hết hạn. Lô có dấu
  `legacy_issue` chỉ nhắc khi còn tồn. Hồ sơ chưa huỷ
  luôn được ưu tiên hiển thị. Khi không còn phiếu xuất có hiệu lực sau sửa,
  xoá hoặc đảo, đặt lại lựa chọn. Không suy trạng thái từ ghi chú phiếu cũ
  và không dùng lựa chọn của kho để miễn căn cứ đổi lô trên máy.
- Lược đồ 32 đánh dấu `inventory_lots.legacy_issue` cho lô có số đã xuất sử dụng
  còn hiệu lực trước nâng cấp và chưa được miễn. Quản trị viên máy chính
  có thể miễn một lần trong Thẻ kho cho lô còn tồn, chưa có hồ sơ so sánh
  hoặc sự kiện miễn còn hiệu lực. Ghi lý do và người thao tác vào nhật ký.
  Xoá dấu khi đã miễn hoặc đã đảo hết phiếu xuất. Không dựa vào ngày nhập bù.
- Nút Chốt hồ sơ ở cuối phần Đánh giá dùng chung điều kiện với máy chính.
  Hộp xác nhận hiển thị cặp lô, kết quả, số cặp và Bias. Chốt đúng phiên bản
  đã xem. Nút Ghi đổi lô thay nút Chốt hồ sơ khi hồ sơ đủ điều kiện và người
  dùng có quyền thao tác ở cả ba thẻ.
- `instrument_events.comparison_id` lưu đúng căn cứ lúc ghi. Khi chưa có
  hồ sơ còn hiệu lực, quản trị viên có thể ghi lý do không yêu cầu so sánh
  cho riêng sự kiện trong `exemption_reason`. Giữ nguyên căn cứ khi sửa
  ghi chú. Huỷ và ghi lại nếu chọn sai lô. Xuất kho không tự tạo sự kiện.

Sổ sự kiện máy (bảng `instrument_events`, từ lược đồ 29) theo các quy tắc sau:

- Thanh Danh sách sự kiện đặt ô tìm kiếm, bộ lọc máy, loại sự kiện, trạng thái
  và thời gian cạnh nút Ghi sự kiện. Tiêu đề cột luôn hiện khi sổ trống hoặc
  không có sự kiện phù hợp với bộ lọc. Hai cột đầu hiển thị riêng Ngày
  (dd/mm/yyyy) và Thời điểm so với lần chạy QC trong ngày. Cột Trạng thái
  sau Người thực hiện ghi Còn hiệu lực hoặc Đã huỷ. Rê chuột hoặc dùng phím
  Tab đến nhãn Đã huỷ để xem lý do và người huỷ. Cột Nội dung giữ thông tin
  lô và ghi chú ban đầu.
- Điểm QC không lưu giờ đo, nên sự kiện khai `after_run`: 0 là trước lần chạy
  QC đầu tiên trong ngày, n là sau lần chạy thứ n. `eventMarks()` đổi giá trị
  này thành vị trí giữa hai điểm liền nhau. Sự kiện ngoài khoảng ngày đang xem
  không vẽ. Vạch dùng màu trung tính, không ảnh hưởng luật Westgard hay thống kê.
- `tests_json` giữ mã và tên xét nghiệm lúc ghi, rỗng nghĩa là toàn máy. Sự
  kiện khai đích danh vẫn theo xét nghiệm khi xét nghiệm chuyển sang máy khác.
  Cột Phạm vi hiển thị số lượng, bấm để xem danh sách trong khung bên phải.
  Với sự kiện toàn máy, số lượng, danh sách và tìm kiếm theo tên xét nghiệm
  đều dùng danh mục hiện tại của máy.
- Khi ghi hoặc sửa sự kiện, các xét nghiệm chịu ảnh hưởng nằm trong một bảng
  có số lượng đã chọn. Chọn tất cả vẫn lưu từng xét nghiệm theo tên và mã
  lúc ghi. Với hơn 10 xét nghiệm, có thể tìm và chọn hoặc bỏ chọn riêng
  các dòng khớp, giữ nguyên lựa chọn ngoài kết quả tìm kiếm.
- KTV và quản trị được ghi, kể cả trên máy trạm. Sửa có nhật ký trước và sau.
  Sự kiện ghi nhầm được huỷ kèm lý do, không xoá. Máy đã có sự kiện thì không
  xoá được.
- Kỳ đã khoá không nhận thêm, sửa hay huỷ sự kiện, như điểm và ghi chú QC. Sửa
  ngày thì cả kỳ cũ lẫn kỳ mới đều phải còn mở.
- Nút Xem biểu đồ QC mở bảng bên phải với các xét nghiệm thuộc phạm vi sự kiện.
  Mỗi dòng có nút Xem biểu đồ, riêng xét nghiệm ngoài cây Nhập QC hiển thị
  lý do thay cho nút. Bảng có ô tìm kiếm khi có hơn 10 xét nghiệm.
  Biểu đồ hiển thị 30 ngày, kết thúc hai tuần sau sự kiện và
  không quá hôm nay (`eventChartEnd()`), để thấy QC trước và sau can thiệp.
- Nút Đối chiếu QC trước và sau mở khung bên phải cho người có quyền
  Nhập QC. Dùng cùng cửa sổ 30 ngày và `eventSplitIndex()` như vạch biểu đồ.
  Ô tìm theo tên hoặc mã viết tắt chỉ liệt kê xét nghiệm trong phạm vi sự kiện.
  Tra mã riêng của xét nghiệm rồi đến mã trong danh mục tham chiếu.
  Đọc lịch sử của xét nghiệm đang chọn, tách theo mức và lô QC. Bảng chi
  tiết giữ điểm bị loại, mặc định hiện điểm gần nhất ở mỗi phía. Thống kê
  chỉ dùng điểm được chấp nhận. Z lấy theo Mean/SD lưu cùng từng điểm,
  để trống khi thiếu dải. Không tính chênh lệch Z khi đổi dải. Không ghi
  lại kết quả hay đánh giá lại luật từ bảng này. Bộ lọc mức chỉ áp dụng cho
  bảng Điểm QC, không làm đổi số liệu tổng hợp. Chế độ Tất cả xếp ngày và
  lần chạy mới nhất trước, lọc trước khi chia 10 điểm mỗi trang. Đổi mức
  hoặc chế độ thì quay lại trang đầu. Chế độ gần nhất không phân trang.
- Menu **…** cuối thanh Danh sách sự kiện chứa In PDF và Xuất Excel.
  Cả hai lấy toàn bộ sự kiện khớp bộ lọc tại lúc bấm, dùng
  chung `filterEvents()` với danh sách trước khi phân trang. Giữ tên xét
  nghiệm lúc ghi với phạm vi đích danh, lý do và người huỷ nếu có. Dùng
  tên tệp theo máy và khoảng ngày, tiêu đề đơn vị, bố cục A4 ngang.
- Hồ sơ NCE liệt kê sự kiện từ 30 ngày trước sự cố ở bước Kiểm tra nhanh.
  Sự kiện trong 14 ngày trước sự cố thành lời nhắc ở mục tương ứng, nên nút
  đánh dấu Đạt hàng loạt bỏ qua mục đó. Cùng ngày thì so với thứ tự lần QC bị
  loại: sự kiện sau lần đó là việc khắc phục, ghi "Sau sự cố" và không nhắc.
  Hồ sơ ngoại kiểm đếm theo ngày chạy mẫu, không có thứ tự lần chạy.
- Khi duyệt đóng hoặc huỷ hồ sơ, danh sách được lưu trong quyết định
  (`instrumentEvents`). Hồ sơ đã kết thúc chỉ hiện danh sách đã lưu.
- Nhập QC, Phân tích Westgard và Báo cáo nội kiểm dùng chung chú giải Đạt,
  Cảnh báo, Loại bỏ, Không tính thống kê. Trên màn hình, rê chuột lên từng
  nhãn để đọc giải thích. Chỉ hiện Sự kiện máy khi có vạch trong khoảng xem.
- PDF và Excel Westgard đặt các mức ở góc trên bên trái, tiêu đề ở giữa.
  Khi điểm trùng nhau, bản xuất ưu tiên ký hiệu loại bỏ rồi đến cảnh báo,
  bỏ vòng nhiều màu và giữ đủ từng kết quả trong bảng. Vạch sự kiện máy
  giữ nguyên vị trí như trên màn hình, kèm nội dung từng sự kiện dưới biểu đồ.

Hai khung Thiết lập phân tích và Tình trạng của Sigma đặt cạnh nhau và cao
bằng nhau khi có tối đa hai mức QC và cửa sổ đủ rộng. Từ ba mức, Tình trạng
dùng cả chiều rộng bên dưới Thiết lập phân tích. Khuyến nghị cải thiện luôn
hiện đầy đủ bên dưới hai khung khi có mức cần cải thiện.
Trong Thiết lập phân tích, bộ lọc Máy xét nghiệm nằm trước ô Chọn xét nghiệm
và Đơn vị. Khi chưa chọn máy ở thẻ khác, Six Sigma dùng máy của xét nghiệm
đầu tiên trong danh mục.
Ô Chọn xét nghiệm chỉ hiện tên xét nghiệm thuộc máy đã chọn. Khi đổi máy,
chọn xét nghiệm đầu tiên của máy mới. Bộ lọc vẫn dùng được
khi chưa có mức QC hoặc kỳ Sigma. Nguồn TEa vận hành trải rộng dưới hai ô
Máy xét nghiệm và Chọn xét nghiệm. Ô tiêu chí TEa thẳng cột với Đơn vị.
Panel hẹp đưa Đơn vị xuống hàng và dành cả hàng cho từng ô nguồn, tiêu chí TEa.

Số liệu theo kỳ của Sigma hiển thị mỗi tháng một dòng, mới nhất trước,
6 kỳ mỗi trang. Chỉ hiện thanh phân trang khi có hơn 6 kỳ sau khi lọc.
Khi có kỳ, hai ô lọc tháng và năm luôn hiện trước nút
Xuất báo cáo. Mỗi mức QC có ba cột CV%, Bias% và Sigma. Ghép theo số
mức của dữ liệu lịch sử để các kỳ thiếu mức vẫn thẳng cột. Khi cuộn ngang,
giữ cột kỳ ở mép trái. Chọn dòng để đổi kỳ cho Tình trạng, Thiết kế QC và MU.
Tiêu đề mỗi mức hiển thị TEa% và Mean dùng để quy đổi (nếu có) của kỳ
đang chọn. Chỉ dòng được chọn hiện ô CV, Bias và thông tin nguồn theo từng mức QC.
Rời ô để lưu. Khi chuyển dòng, đổi trang, lọc tháng hoặc năm, thêm kỳ, mở MU,
xem căn cứ Bias, nạp lô, xoá kỳ hoặc xuất báo cáo, chờ lần lưu CV/Bias
đang diễn ra. Đối chiếu mã kỳ,
xét nghiệm và phiên bản vừa lưu với danh sách tính theo TEa vận hành.
Nếu lưu thất bại hoặc xung đột thì dừng thao tác đang chờ, giữ nguyên
bộ lọc và kỳ đang sửa để người dùng đối chiếu số chưa lưu. Tạo kỳ thành
công chọn ngay kỳ đó. Xuất riêng dùng kỳ đang chọn. Xuất tổng hợp dùng
tất cả các kỳ của xét nghiệm, kể cả khi lọc hoặc phân trang.

Tổng quan ngoại kiểm dùng tỷ lệ chấp nhận theo số kết quả đã nhập của đúng
máy–chương trình–năm; đây là chỉ số tổng hợp, không thay kết luận từng mẫu
hoặc trạng thái xử lý. Lọc theo xếp loại chỉ lọc xét nghiệm, giữ các đợt và
mẫu để đối chiếu; đổi phạm vi rồi quay về vẫn đặt lại bộ lọc về tất cả.
Lỗi tải có trạng thái và nút thử lại riêng, không hiển thị như danh sách rỗng
hoặc kết luận không có tín hiệu. Bảng tổng hợp z-score dùng nhãn số đợt/năm; đường z nhỏ có cùng thang đo,
tách đường theo mẫu và ngắt khi thiếu đợt. Khi chọn ô, ngăn “Kết quả đang chọn”
trượt từ cạnh phải. Bảng giữ độ rộng cột và cuộn ngang để lộ ô được chọn.
Chọn ô khác để cập nhật nội dung, dùng Esc hoặc nút đóng để quay lại bảng.
Chi tiết chỉ mở cho đúng ô, không tự thay bằng kết quả khác. Tín hiệu chuỗi vẫn lấy từ main theo toàn
bộ lịch sử chương trình. Phần tín hiệu chỉ hiển thị đúng máy–chương trình–năm
đang chọn. Nút Phân tích trên dòng tín hiệu mở đúng kết quả đại diện của
đợt và mẫu trên dòng đó, kể cả khi đã có kết quả của năm sau.
Danh sách Đợt báo cáo có bộ lọc Đợt và Máy riêng trên tiêu đề, mặc định
Tất cả đợt và Tất cả máy; kết hợp hai bộ lọc để tìm nhanh và không đổi
bảng z-score phía trên. Mỗi đợt có một dòng, cộng kết quả và xếp loại
của các máy khớp bộ lọc. Phiếu tổng hợp luôn thuộc cả đợt. Tiến độ ký
chỉ tính các phiếu máy đã ký đầy đủ còn hiệu lực. Mỗi đợt cần hiển thị
đọc mã mẫu và trạng thái ký qua `getEqaRoundSummary`. Phiếu tổng hợp có
thể bao phủ công việc của máy nhưng không thay chữ ký trên phiếu riêng.
Khi đọc lỗi, dòng đó cho phép thử lại và không tính là chưa ký.
Mặc định mở đợt đầu,
có thể thu gọn hoặc mở một đợt khác để xem máy, mẫu và ngày riêng nếu
ngày báo cáo khác nhau. Nút Xem mở đúng máy, kể cả khi tải lại.
Danh sách nhớ lựa chọn “Phiếu xem xét” hoặc “Kết quả” gần nhất của từng
tài khoản trên máy đang dùng, kể cả khi đổi phạm vi, chuyển thẻ hoặc tải
lại. Lần đầu chưa có lựa chọn thì hiện “Phiếu xem xét”.
Quay lại giữ đợt đang mở và bộ lọc danh sách, kể cả trạng thái Hiện đợt
đã huỷ. Khi ẩn đợt đã huỷ thì bỏ lựa chọn
đợt đã huỷ đang lọc. Đổi năm/chương trình đặt lại hai dropdown về Tất cả.
Thông tin, dải tổng hợp và
bảng kết quả chi tiết cùng dùng máy đã mở. Máy chưa có dữ liệu không tự
chuyển sang xem tất cả máy. Vẫn tra cứu được theo máy khi mọi đợt đã huỷ.
Chi tiết đợt không có dropdown đổi máy hoặc chế độ Tất cả máy: chỉ hiện máy
đã mở từ danh sách, chuỗi xét nghiệm hoặc lịch một máy. Liên kết cũ chỉ suy
ra máy khi có kết quả cụ thể hoặc cả đợt có một máy; nếu chưa xác định được
thì hiện nút chọn máy ngay tại trang, không gộp kết quả các máy.
Tải lại nền bị lỗi thì giữ số liệu lần trước kèm thông báo và nút thử lại.
Kỳ báo cáo dùng cùng thứ tự với thanh tỷ lệ và Tổng quan. Các ô lần lượt là
Tỷ lệ chấp nhận, Cảnh báo và Không chấp nhận của máy đã mở. Lọc xếp loại chỉ đổi bảng,
không đổi mẫu số tổng hợp.
Chi tiết đợt dùng bốn nút Chấp nhận, Cảnh báo, Không chấp nhận và Tất cả.
Số trên mỗi nút đếm theo toàn bộ kết quả của máy trong đợt. Nút đang chọn
đồng bộ với dải tổng hợp. Chi tiết chuỗi xét nghiệm giữ danh sách
xổ xuống để lọc theo đánh giá. Đổi máy, xét nghiệm hoặc phạm vi xem
đặt lại bộ lọc về tất cả. Các lượt tải kỳ chồng nhau chỉ nhận
phản hồi mới nhất, không ghi đè dữ liệu đã cập nhật bằng phản hồi cũ.
Chỉ màn chi tiết chuỗi xét nghiệm có bộ lọc “Cần xem”, gồm cả kết quả
vượt TEa nội bộ. Chi tiết đợt giữ các lưu ý và đối chiếu TEa trên từng
dòng, không thay đổi đánh giá ngoại kiểm chính thức.
Nhãn “Có lưu ý” và bộ lọc “Cần xem” ở bảng Kết quả từng đợt dùng cùng căn
cứ với chi tiết đợt: độ không đảm bảo giá trị ấn định, đối chiếu z nhà cung
cấp và cảnh báo báo cáo. Có thể đọc nhanh nội dung qua nhãn và mở đúng đợt
để rà soát; xếp loại “Chấp nhận” vẫn giữ theo đánh giá chính thức.
Bảng kết quả kỳ và bảng kết quả từng đợt dùng chung khung cuộn hai chiều,
giữ hàng tiêu đề cột trên cùng khi cuộn dọc; cuộn ngang giữ tiêu đề và dữ liệu thẳng cột.
Trong chi tiết kết quả, z tính lại nằm trong mục đối chiếu; nếu main báo lệch
hoặc ngược dấu nhà cung cấp thì nhắc ngay dưới z chính thức. Trạng thái chuỗi
phân biệt thiếu dữ liệu, chưa đủ đợt và không có tín hiệu; vẫn hiện tín hiệu
đã có khi chưa đủ đợt kết luận xu hướng. Ngăn “Kết quả đang chọn” hiển thị
trực tiếp phần đối chiếu và nhóm so sánh theo hai cột. Tên tệp nguồn nằm
trên một hàng riêng dưới mã và ngày báo cáo, tự xuống dòng khi tên dài.
Đối chiếu TEa chỉ ghi trong/vượt khi main đã trả kết luận; giá trị trống
được hiển thị là chưa đủ dữ liệu đối chiếu.
Chi tiết xét nghiệm có danh sách đổi nhanh bên trái, chuyển thành dải ngang
khi cửa sổ hẹp. Các đường z thu nhỏ dùng chung thang đo và cùng khoảng xem
với biểu đồ chính. Mỗi đợt lấy mẫu có xếp loại nặng nhất, nếu ngang nhau thì
ưu tiên |z| lớn hơn. Khi cả hai tiêu chí bằng nhau, đường thu nhỏ và biểu đồ
chọn cùng mẫu theo thứ tự tự nhiên của mã mẫu (M2 trước M10). Quy tắc này
chỉ dùng để hiển thị. Số bên cạnh là z có dấu của mẫu đại diện ở đợt mới
nhất có dữ liệu. Tìm theo tên hoặc đơn vị không làm thay đổi thang đo.

Nút quay lại nằm cạnh tiêu đề Xét nghiệm. Danh sách, biểu đồ, tỷ lệ chấp nhận
và bảng từng đợt cùng lấy năm, chương trình và máy của màn hình mở chi tiết.
Đổi xét nghiệm giữ nguyên phạm vi này. Tiêu đề biểu đồ ghi tên xét nghiệm,
tỷ lệ chấp nhận, máy và nút đổi giữa z-score và % lệch / TEa. Căn cứ đánh giá
ghi rõ năm đang xem và phạm vi tính tín hiệu trên toàn bộ lịch sử chương trình,
kể cả các đợt trước năm đang xem. Biểu đồ chính giữ từng mẫu riêng
và ngắt ở dữ liệu thiếu. Nhãn thiếu đợt lấy trạng thái của toàn bộ chương trình
từ main. Chọn điểm sẽ cuộn bảng đến đúng dòng. Chọn dòng sẽ tô sáng đợt và
mẫu tương ứng trên biểu đồ. Bảng ghi đơn vị chung ở tiêu đề nếu các mẫu cùng
đơn vị, giữ đơn vị từng giá trị khi khác nhau và thêm cột lệch ở chế độ % lệch / TEa.

Bộ lọc mặc định “Tất cả kết quả”, có các lựa chọn cần xem, chấp nhận, cảnh báo
và không chấp nhận. Bộ lọc chỉ thu hẹp bảng, giữ nguyên chuỗi và tỷ lệ chấp nhận.
Nếu bộ lọc ẩn mẫu đang chọn, tạm tô sáng dòng đầu tiên còn lại. Chọn một điểm
đang bị ẩn trên biểu đồ sẽ đưa bảng về tất cả. Nút mở đợt ở đầu bảng dẫn đến
đúng máy, đợt và mẫu của dòng tô sáng. Nút bị vô hiệu khi không có dòng phù hợp
hoặc liên kết yêu cầu một mẫu không còn trong phạm vi. Nếu liên kết cũ chỉ
ghi đợt thì chọn mẫu đại diện trong đúng đợt đó. Khi mã kết quả không khớp
với đợt, người dùng cần chọn lại một mẫu để mở báo cáo.
Danh sách xét nghiệm giữ vị trí cuộn trong cùng phạm vi khi đổi xét nghiệm
hoặc mở kỳ rồi quay lại. Xóa từ khóa tìm kiếm sẽ đưa xét nghiệm đang chọn
vào vùng nhìn thấy. Thay đổi cấu hình nạp lại cả chuỗi lẫn danh sách. Biểu đồ phần trăm có
chú giải riêng cho điểm chưa có đối chiếu TEa, không coi là trong/vượt TEa.

Đợt của chương trình mà xét nghiệm chưa có kết quả vẫn giữ một vị trí trống
trên biểu đồ chuỗi (`series-slots.ts`); đường nối không chạy qua đợt thiếu.

Nhập báo cáo PDF: mỗi tệp là báo cáo của một máy, nhận ra bằng mã băm.
Chọn lại máy khác trong cùng đợt là chuyển kết quả sang máy đó, bắt buộc ghi
lý do và không giữ bản ở máy cũ; hồ sơ NCE của máy cũ không chuyển theo.
Tệp đã có ở đợt khác hoặc chọn cho hai máy trong một lượt thì bị chặn. Ngày
báo cáo in ở tương lai bị chặn, ngày tạo tệp thì không xét. Khi lịch cùng số
đợt của năm trước còn chờ báo cáo, bước xem trước nhắc kiểm tra lại năm. Tệp
hỏng hiện lỗi riêng và bỏ được từng tệp, không chặn các tệp đọc được. Ánh xạ
và lý do nhập lại được giữ khi quay lại chọn máy hoặc mở đợt khác trong lượt.

Ghi nhận nộp lưu ngày nộp thực tế của từng máy, hoặc của cả đợt khi lịch
không khai máy. Ngày mặc định là hôm nay, sửa được về sau, không sau hôm nay
và không trước ngày chạy mẫu trong lịch. Nhật ký ghi số ngày nộp trễ theo
ngày nộp, không theo lúc bấm.

Biểu mẫu thêm và sửa lịch ngoại kiểm dùng hai khối như biểu mẫu thêm xét nghiệm.
Thông tin đợt ở bên trái. Chương trình chiếm một hàng. Loại mẫu, Ngày chạy mẫu
và Người phụ trách thẳng cột. Đợt và Năm chia chung chiều rộng của Hạn nộp
kết quả. Ghi chú cùng hàng với Người phụ trách. Danh sách Máy chạy mẫu
ở bên phải hiện số máy đã chọn và cuộn riêng. Trên cửa sổ hẹp, hai khối xếp dọc.
Người phụ trách dùng cùng dropdown với Chương trình và Loại mẫu.
Chọn tài khoản đang hoạt động bằng họ tên kèm
tên đăng nhập. Lịch lưu bản tên để giữ nguyên thông tin phân công cũ và lưu
mã tài khoản nhận nhắc hạn. Khi nâng lên schema 23, chỉ gắn mã nếu tên cũ
khớp đúng một tài khoản và tài khoản đó còn hoạt động.

Thẻ Lịch ngoại kiểm chỉ giữ hai cách xem Lịch tháng và Danh sách ở bên trái
thanh công cụ; bên phải lần lượt là tháng, năm, loại mẫu và Thêm đợt, dùng
cùng kiểu nút chuyển và ô chọn của hệ thống. Hai cách xem giữ chung
mốc năm và bộ lọc loại mẫu; bỏ tab Năm và dòng thời gian 12 tháng. Danh sách
vẫn liệt kê các lịch theo năm đã chọn. Ở cách xem Lịch tháng, ô chọn tháng nằm
ngay trước ô chọn năm trên thanh công cụ. Chỉ dùng hai ô này để chọn mốc
thời gian, bỏ dòng tháng/năm và các nút trước/sau, Hôm nay bên dưới;
không lọc danh sách cả năm theo tháng. Tháng thể hiện đủ ngày
nhận mẫu, chạy mẫu và hạn nộp, kể cả khi trùng ngày; thu gọn còn hai mốc và
báo số mốc còn lại. Chọn
ngày hiện đủ công việc, gộp các mốc cùng đợt để không lặp thao tác nộp.
Danh sách dùng viền ngoài của khung, hàng tên cột nằm sát thanh công cụ.
Mỗi trang hiển thị tối đa 8 lịch, đếm theo từng dòng sau khi lọc năm và loại mẫu.
Chân phân trang luôn ở đáy khung, kể cả khi chỉ có một trang hoặc danh sách trống.
Đổi năm hay loại mẫu về trang đầu. Chỉ phần dữ liệu cuộn khi thiếu chỗ.
Khung công việc ngày chỉ hiện trong Lịch tháng, đổi
cách xem vẫn giữ ngày đang chọn. Danh sách nhóm các lịch cùng mã chương trình thành các hàng liền nhau và
gộp ô Chương trình theo chiều dọc, hiện tên và trung tâm một lần. Trong mỗi
chương trình, nhóm tiếp theo số đợt chuẩn hoá và gộp ô Đợt, kể cả khi các
hạn nộp xen kẽ đợt khác; không gộp cùng số đợt giữa các chương trình. Loại mẫu
là cột riêng cho từng lịch; bỏ cột Nhận mẫu, giữ ngày chạy và hạn nộp riêng.
Nhóm lịch trước khi phân trang và tính số hàng gộp riêng trong mỗi trang.
Nếu một nhóm trải qua nhiều trang, đầu trang sau hiện lại tên chương trình và đợt.
Máy, trạng thái và thao tác vẫn theo từng lịch.
Ô gộp chạm đáy bảng bỏ đường kẻ cuối như các ô khác; nhóm ở giữa vẫn có
đường phân cách. Rê chuột vào ngày cuối tuần vẫn dùng nền tương tác chung,
còn ngày được chọn hoặc có hạn cảnh báo giữ nguyên màu trạng thái.
Chú giải tháng gồm Chạy mẫu, Hạn nộp, Quá hạn và Đã hoàn thành.
Hai trạng thái cuối áp dụng cho mốc hạn nộp.
Các ký hiệu công việc dùng chấm tròn đặc theo màu trạng thái, không kèm
gạch dọc bên trái.
Ô ngày có hạn nộp quá hạn dùng nền đỏ nhạt; hạn nộp chưa hoàn tất trong
7 ngày tới dùng nền vàng nhạt. Khi có nhiều công việc, quá hạn ưu tiên cao
nhất. Chọn ngày giữ nguyên nền cảnh báo và dùng viền xanh ngọc; ngày chạy
đơn thuần hoặc hạn đã nộp/đã có báo cáo không tự tạo nền cảnh báo.
Chỉ giữ lịch và chi tiết ngày, không có dải nhắc việc hoặc khung Cần xử lý.
Cảnh báo gọn chỉ xuất hiện khi main trả đợt quá hạn, lấy từ mọi năm và mọi
loại mẫu. Mở cảnh báo để chọn đợt, định vị đúng tháng/ngày và gỡ bộ lọc loại
mẫu đang che đợt. Không cảnh báo cho đợt chỉ sắp đến hạn hoặc đã nộp chờ
báo cáo; trạng thái vẫn hiện ở lịch và chi tiết. Tiến độ nộp theo máy và
trạng thái lấy từ main. Bảng danh sách nằm ngay dưới thanh lọc, không có dòng thống kê năm.
Từ schema 14, cùng chương trình–năm–số đợt có thể có nhiều lịch cho các nhóm
máy không giao nhau, mỗi lịch có loại mẫu, ngày chạy và hạn nộp riêng.
Đổi loại mẫu chỉ sửa lịch đang thao tác, không đổi nhãn các lịch khác hoặc
phân loại chương trình. Máy đã có lịch trong đợt đó không được thêm vào
lịch khác, kể cả đổi loại mẫu; lỗi chỉ rõ máy trùng ở phần chọn máy.
Lịch không khai máy là lịch chung, không cùng tồn tại với lịch khác của
đúng chương trình–năm–đợt. Chương trình gợi sẵn loại mẫu và máy từ cùng một
lịch gần nhất; đổi loại mẫu khi thêm mới gỡ lựa chọn máy gợi từ loại cũ.
Báo cáo và dấu nộp chỉ hoàn thành các lịch có đúng máy tương ứng. Lịch
chưa nộp/chưa có báo cáo của máy mình vẫn xoá được khi máy khác cùng đợt
đã có báo cáo. Nâng schema giữ
toàn bộ mã lịch, dấu nộp, ngày giờ và loại mẫu hiện có của dữ liệu cũ.
Lịch tháng luôn hiện khung công việc theo ngày đang chọn, kể cả khi chưa có lịch.
Hai khung thẳng mép trên, mép dưới và dải tiêu đề. Các tuần chia đều chiều cao
còn lại, danh sách công việc dài cuộn riêng. Khi xếp dọc, mỗi khung cao theo nội dung.
Không hiện bộ lọc loại mẫu khi chưa có dữ liệu. Ngày trống có nút Thêm đợt ngày này
để điền sẵn hạn nộp. Nút Thêm đợt trên thanh công cụ để trống cả hai ngày.
Biểu mẫu chỉ có Ngày chạy mẫu
và Hạn nộp kết quả, nằm cùng hàng theo lưới chung; đợt mới không khai ngày
nhận mẫu, sửa đợt giữ nguyên ngày nhận mẫu đã lưu. Ràng buộc ngày của dữ
liệu cũ vẫn được main kiểm tra và báo vào ô ngày đang nhập. Lỗi tải có nút thử lại riêng, dữ liệu
cũ còn hiển thị phải kèm thông báo lỗi làm mới. Quyền ghi và hộp xác nhận
xoá lịch giữ nguyên qua các cách xem.

Xem [hướng dẫn cấp phép và phát hành](<Vận hành/Cấp phép và phát hành.md>)
để quản lý khoá, cấp mã theo máy và phát hành bản cập nhật. Giấy phép là cấu hình riêng của máy,
không đồng bộ đám mây và không bị thay bằng giấy phép trong bản sao lưu.

## 6. Kiểm chứng thay đổi

Tab Khắc phục ngoại kiểm dùng bộ chọn năm/chương trình/đợt/máy và danh sách
theo trạng thái, kèm khung căn cứ. Bảng kết quả nằm ngay dưới bộ chọn,
dùng chung viền ngoài với khung danh sách. Tổng số kết quả sau lọc nằm ở
chân phân trang. Bộ lọc trạng thái và ô tìm kiếm cùng hàng với tiêu đề, tự xuống
hàng khi khung hẹp. Mỗi trang có tối đa 5 kết quả. Chân phân trang luôn
ở đáy khung, kể cả khi danh sách trống hoặc chỉ có một trang. Main phân biệt
kết quả bắt buộc điều tra với cảnh báo đơn lẻ từ chính kết quả và tín hiệu
chuỗi hiện có. Tạo hồ sơ qua quy trình NCE chung, không có bộ CAPA thứ hai;
người có quyền ghi và quyền dùng Khắc phục sự cố được lập/mở hồ sơ ngay
trong tab. Người chỉ xem được đọc danh sách và căn cứ, không ghi quyết định.
Bảng luôn chiếm trọn chiều rộng và lấp đầy chiều cao dưới bộ lọc. Chọn
một dòng, tên xét nghiệm hoặc Xem căn cứ để mở ngăn Căn cứ điều tra từ
cạnh phải. Ngăn rộng 500px, tối đa bằng cửa sổ, dùng chung cách mở với
Kết quả đang chọn ở Tổng quan. Chọn dòng khác để đổi căn cứ ngay trong
ngăn. Nút Mở hồ sơ vẫn dẫn thẳng đến hồ sơ đã lập. Bấm ngoài ngăn để
đóng hoặc dùng nút × hay Esc để trả tiêu điểm về nút vừa mở. Khi lịch
hoặc biểu mẫu đang mở, Esc xử lý lớp trên cùng trước.
Các hàng dữ liệu và phần thân ngăn cuộn độc lập. Tiêu đề và nút đóng
cố định ở đầu ngăn. Nút chính Lập hồ sơ nằm bên phải chân ngăn khi
người dùng có quyền và kết quả chưa có hồ sơ. Đổi bộ lọc hoặc tìm kiếm
đưa danh sách về trang đầu. Chuyển trang đóng căn cứ của trang trước.
Ngăn hiện kết quả, giá trị ấn định, z chính thức, lý do điều tra và mở
sẵn mục Số liệu báo cáo. Nhóm so sánh, kết quả liên quan và nội kiểm
nằm trong các mục thu gọn riêng. Ngày chạy mẫu để đối chiếu nằm trong
mục Nội kiểm, có trạng thái tóm tắt ngay khi thu gọn.
Trước khi lập hồ sơ, ngăn cập nhật ngày chạy theo lịch của đúng máy và đợt.
Chỉ lấy nét rồi rời ô vẫn giữ liên kết này. Chọn hoặc xoá ngày thủ công
giữ lựa chọn đó trong lần xem hiện tại. Khi đổi ngày hoặc nội kiểm thay đổi,
ẩn các lần chạy cũ và chờ tải xong căn cứ mới trước khi cho lập hồ sơ.
Nếu nhập ngày sai, người dùng có thể sửa ngay trong ngăn. Với hồ sơ đã lập,
chỉ hiển thị căn cứ đã lưu. Nếu không đọc được bản chụp thì báo thiếu căn cứ.

Schema 15 thêm `eqa_result_id`, `eqa_source_key`, `eqa_snapshot_json` vào
`nce_records`: chụp kết quả, tín hiệu, nhóm so sánh, đợt chấp nhận gần nhất,
ngày chạy mẫu thật và QC cùng ngày. Không lấy ngày báo cáo thay ngày chạy.
Hồ sơ trùng nội dung nguồn bị chặn kể cả khi bổ sung máy khác tạo phiên bản
mới. Báo cáo đổi số liệu giữ nguyên hồ sơ/ảnh chụp cũ và tạo việc cần xem xét
mới; không tự huỷ hồ sơ hay tự gắn hồ sơ cũ vào số liệu khác.

NCE có liên kết EQA dùng checklist hành chính, giải thích nhà cung cấp, sáu
nhóm kỹ thuật, chương trình/mẫu và 5 Whys; mỗi mục có trạng thái và bằng
chứng. Kết luận phân loại hành chính/kỹ thuật/chương trình-mẫu hoặc chưa xác
định kèm kế hoạch. Lỗi kỹ thuật không được chọn Không liên quan bệnh nhân;
quyết định ảnh hưởng vẫn cần `nce.release`. Kết luận hiệu lực Hiệu quả chỉ
được ghi khi đợt kế tiếp của cùng xét nghiệm/chương trình chấp nhận tất cả
mẫu, không còn tín hiệu, mẫu chạy sau khi hoàn thành hành động và QC cùng
ngày đủ mức, không có cảnh báo/loại bỏ. Thiếu ngày chạy hoặc QC thì yêu cầu
bổ sung, không suy là đạt. Thay đổi căn cứ sau đánh giá chặn nộp/duyệt cho
tới khi đánh giá lại; CAPA, hoàn thành hành động và duyệt độc lập giữ các
cổng NCE hiện có. Hồ sơ EQA cũ chưa liên kết không bị tự đoán nguồn hay đổi
checklist đã lưu.

Ngoại kiểm lập tay dùng cùng phân loại nguyên nhân và điều kiện kết luận
ảnh hưởng bệnh nhân với hồ sơ liên kết. Nếu thiếu xét nghiệm, có thể gắn
bổ sung một lần và phải rà soát lại ảnh hưởng. Chỉ hồ sơ có liên kết mới
đối chiếu tự động được đợt ngoại kiểm tiếp theo. Khi chưa trả kết quả,
ghi số kết quả đã rà soát. Với hồ sơ ngoài IQC có dừng/giữ, ghi riêng số
mẫu hoặc kết quả đang giữ, kể cả khi bằng 0. Nội kiểm chưa trả kết quả
cũng phải khai số này khi ghi quyết định mới, bản đã lưu không phải ghi lại.

Thiết bị, hoá chất và hiệu chuẩn dùng phạm vi xét nghiệm trên cùng máy. Phạm
vi đã chọn yêu cầu xác nhận QC gần nhất của từng xét nghiệm trước khi cho phép
hoạt động trở lại. Ngoại kiểm kỹ thuật, chưa xác định hoặc có dừng/giữ cũng
kiểm tra QC. Khi không liên quan phép đo và không dùng QC, ghi căn cứ miễn
theo SOP. Hoá chất, hiệu chuẩn đã dừng/giữ kết quả phải chọn xét nghiệm khi
lập. Thiết bị không bắt buộc vì có loại không gắn xét nghiệm nào. Hồ sơ còn
thiếu được gắn bổ sung một lần ở bước cho hoạt động trở lại, sau đó rà soát
lại ảnh hưởng. Thiết bị dùng ngày giờ hoàn thành sửa chữa và giờ đo cùng ngày
từ nhật ký. Lần xác minh theo phạm vi không tự đặt mốc cắt chuỗi cho các xét
nghiệm phụ.

Ngoài IQC, rà soát tái diễn trong cửa sổ đã cấu hình theo nguồn, phạm vi, lô,
mô tả và nhóm nguyên nhân. Nhóm "Khác" không dùng để so. Theo dõi hiệu lực từ
ngày kế tiếp ngày hoàn thành hành động cuối cùng đến hết ngày đánh giá. Kết
luận hiệu quả trước hẹn, không có lần đủ mức cho một xét nghiệm hoặc có lần bị
loại yêu cầu căn cứ riêng. Máy chính kiểm lại khi nộp và khi duyệt. Lần QC đạt
nhập thêm không làm mất đánh giá đã ghi. Lần bị loại thay đổi hoặc một xét
nghiệm mất hết dữ liệu thì phải đánh giá lại. Bộ lọc Của tôi bao gồm cả người
có hành động đang mở.

Khắc phục sự cố dùng chung một vùng bảng cho hai tác vụ. Khung bảng kéo dài
đến cuối vùng làm việc, giữ thanh phân trang ở đáy kể cả khi lọc không có
kết quả. Khi thiếu chỗ, chỉ các dòng dữ liệu cuộn dưới tiêu đề cột. Mặc định mở
**Hồ sơ NCE** ở mục Tất cả, 5 hồ sơ mỗi trang, mới lập trước. Cột
Phụ trách / nguồn hiển thị cả đợt ngoại kiểm. Tên máy, đợt, năm và chương
trình ngoại kiểm lấy từ ảnh chụp khi lập hồ sơ và có thể tìm kiếm. Hồ sơ
cũ chưa có căn cứ không tự suy đợt từ ngày phát hiện. Với nội kiểm, tên
máy tra theo danh mục hiện tại. Thanh công cụ giữ hai thẻ bên trái. Ô tìm kiếm
và hai bộ lọc theo nguồn, trạng thái nằm bên phải, ngay trước nút Lập từ nguồn khác.
Khi thiếu chỗ, nhóm này xuống hàng dưới các thẻ.
Số đếm trạng thái theo nguồn đang chọn, số trên thẻ Hồ sơ NCE tính mọi nguồn.
Tìm đợt ngoại kiểm chấp nhận cả “11/2026” và “11 / 2026”. Nếu mở hồ sơ gặp
lỗi tải, người dùng có thể thử lại hoặc quay về danh sách với bộ lọc cũ.

**Lần chạy QC** luôn hiển thị số lần bị loại chưa lập hồ sơ trên thẻ, độc lập với bộ lọc. Mỗi dòng
chứa một lần chạy cùng tất cả mức vi phạm, 6 dòng mỗi trang. Bộ lọc trạng
thái đặt cạnh xét nghiệm trên cùng thanh công cụ với nút Lập từ nguồn khác,
mặc định Chưa có hồ sơ. Có thể chuyển sang Đã có
hồ sơ hoặc Tất cả lần chạy. Mỗi lựa chọn đếm số lần trong hàng chờ theo
xét nghiệm đang chọn. Khi bộ lọc không có kết quả, “Xem mọi trạng thái” giữ
nguyên xét nghiệm và trở về trang đầu. Việc gắn lần chạy vẫn cần
gợi ý từ hệ thống và xác nhận. Hai danh sách giữ riêng bộ lọc và trang
khi chuyển tác vụ hoặc quay lại từ hồ sơ trong cùng phiên mở thẻ.

Hộp thoại **Lập hồ sơ NCE** dùng một màn hình. Lần QC bị loại hiện tên
xét nghiệm, máy, ngày, mã lần chạy và các mức, lô, luật vi phạm. Thông tin
này chỉ để đối chiếu, khi lưu hệ thống vẫn đọc lại bằng chứng. Ngày phát
hiện mặc định là ngày làm việc hiện tại. Bật Nhập hồi cứu để tự điền ngày
theo nhật ký. Hạn dự kiến tính từ ngày phát hiện theo cấu hình, dùng hạn
CAPA cho kết quả ngoại kiểm liên kết. Tài khoản không có quyền Cài đặt vẫn
lập hồ sơ được, máy chính tính hạn mặc định khi lưu. Xoá hạn tự chọn để trở về hạn tự động.
Huỷ khi đã nhập liệu cần xác nhận bỏ thay đổi.

Ở chiều rộng từ 1100 px trở xuống, bộ chọn bước thay cho cột điều hướng hồ sơ.
Hai cách điều hướng dùng chung thứ tự bước, số điều kiện còn thiếu và bản nháp.

Đầu hồ sơ tập trung mô tả sự cố, người phụ trách, hạn, phân tầng và việc
dừng/giữ kết quả. Bước ghi nhận hiển thị trước các lần QC gây sự cố, tách
khỏi QC xác minh. Số điều kiện còn thiếu áp dụng cho quyết định tiếp theo
(cho hoạt động trở lại, nộp duyệt hoặc duyệt đóng). Tiến độ kiểm tra nhanh
hiển thị số mục đã đánh giá riêng với số mục thiếu bằng chứng. Chỉ tính đủ
điều kiện sau khi có bằng chứng bắt buộc. Chọn một điều kiện còn thiếu mở
đúng nhóm và đưa con trỏ tới ô cần bổ sung nếu người dùng có quyền.
Đầu hồ sơ nội kiểm hiển thị máy theo danh mục và các mức bị loại, lô, luật
từ ảnh chụp lần khởi đầu. Máy ngoại kiểm lấy từ bằng chứng đã lưu.

Khi xem hồ sơ, chọn bước ở cột trái hoặc bộ chọn trên màn hình hẹp.
Nút Tiếp tục xử lý chỉ hiện khi cần nhảy qua bước. Nếu có thay đổi chưa
lưu ở bước khác, ưu tiên nút Về bản nháp. Các nút này không tự ghi hay
phê duyệt và ẩn khi mở biểu mẫu chỉnh sửa. Dấu kiểm chỉ thể hiện bằng chứng
đã lưu của từng bước. Bản nháp và kết quả QC xem trước không được tính
là đã ra quyết định. Kiểm tra nhanh luôn hiện đủ các mục. Bộ lọc rà soát
nguyên nhân ngoại kiểm và hành động chỉ thay đổi danh sách hiển thị.
Huỷ thay đổi trong một phần chỉ bỏ bản nháp của phần đó
sau khi xác nhận. Các nút lưu nằm cuối từng biểu mẫu và cuộn cùng nội dung.

Riêng bước **Xác minh kỹ thuật IQC**, nút Lưu nháp ghi các ô đang nhập vào
lịch sử sửa hồ sơ. Người được quyền sửa có thể mở lại qua Tiếp tục bản nháp.
Khi còn nháp đã lưu, bước này chưa hoàn tất, kể cả khi đã có đánh giá cũ.
Ghi đánh giá chính thức thành công mới kết thúc bản nháp trong cùng giao dịch.
Cỡ mẫu và độ phân tán tự động dùng cùng nhóm điểm thuộc chuỗi sự cố, cùng
mức và lô. Cần ít nhất hai điểm hợp lệ để tính SD mẫu của Bias%. Số điểm nền
được đếm riêng. Khi chỉ có một điểm, hai ô để trống cho đến khi có thêm căn
cứ. Có thể chọn một khoảng QC xác minh sau sự cố có ít nhất hai điểm cùng
mức, lô, bối cảnh và đích. Tính cỡ mẫu và độ phân tán trên toàn bộ nhóm đã
chọn, giữ riêng Bias lúc sự cố. Dùng nhóm độc lập cần ghi cỡ mẫu, độ phân tán
và nguồn. Không tự chuyển sang Không áp dụng định lượng khi thiếu số liệu.

Bias ổn định trước sự cố chỉ tự điền khi đủ 20 điểm QC nền hợp lệ gần nhất
của cùng xét nghiệm, mức và lô, thuộc các lần chạy đầy đủ được chấp nhận
trước khi bắt đầu chuỗi vi phạm. Với 1–19 điểm, hiện riêng Bias tạm tính
để tham khảo. Với 0 điểm, để trống. QC xác minh sau sự cố không bổ sung vào
nhóm nền. Cho phép lưu nháp khi thiếu Bias. Khi ghi đánh giá định lượng,
Bias nhập riêng cần căn cứ. Hồ sơ còn xử lý đã dùng Bias từ nhóm thiếu điểm
mà không có căn cứ cần đánh giá lại. Giữ nguyên lịch sử và hồ sơ đã đóng.

Với lô mới chưa thiết lập được Bias nền, bước 3 cho phép chọn xác minh
theo SOP thay thế, kể cả với sai số hệ thống. Chỉ hiện khi xác định được
lô, điểm khởi đầu chưa bị huỷ và có dưới 20 điểm nền hợp lệ. Khi dữ liệu
còn khớp, có thể bấm Theo SOP ngay trong ô Bias thay vì mở Cách đánh giá.
Chỉ chuyển sang xác minh lô mới khi người dùng chọn. Người ghi
phải nêu lý do, mã và phiên bản SOP đã phê duyệt, tiêu chí chấp nhận và
bằng chứng đối chiếu. Không gán Bias bằng 0, không tính ngưỡng hoặc dùng
nhánh này để cho phép xây lại Mean/SD. Nếu kết luận kết quả đã trả không
bị ảnh hưởng, cần giải trình theo đúng bản xác minh đang áp dụng.

Ở bước 5, người có quyền cho hoạt động trở lại phải xác nhận lô mới đạt
tiêu chí thay thế của đúng bản đánh giá. Phần mềm lưu nội dung SOP do
người dùng khai và xác nhận, không kiểm chứng tài liệu bên ngoài. Vẫn cần
kết luận đã kiểm soát, rà soát bệnh nhân, QC xác minh và các điều kiện
thông thường. Đổi bản xác minh liên quan đến SOP thay thế sau khi đã cho
hoạt động trở lại sẽ tạm dừng quyết định cũ, yêu cầu rà soát bệnh nhân
và QC mới. Khi nộp và duyệt, đối chiếu lại dữ liệu QC và bản được xác nhận.

Tín hiệu kỹ thuật so TEa với sai số tổng lúc sự cố. Khi độ phân tán tăng,
cộng cả hai phần: |Bias sự cố| + 1,65 × số lớn hơn giữa SD và độ phân tán.
Vẫn giữ phép so từ Bias ổn định để tín hiệu khớp SEobs/ΔSEcrit và
REobs/ΔREcrit. Khi nhiều mức cùng bị loại, điền sẵn mức có sai số tổng chiếm
nhiều TEa nhất. Nếu có mức thiếu số liệu để so, chọn theo |z| lớn nhất.
Chưa tính ngưỡng không đồng nghĩa với dưới ngưỡng: kết luận kết quả đã trả
không bị ảnh hưởng phải có giải trình, và phải đối chiếu lại khi ghi bản
xác minh mới.

Khi đánh giá định lượng, bước 3 hiện lưu ý nhưng không chặn ghi trong ba
trường hợp: ΔSEcrit không lớn hơn 0, Bias lúc sự cố chỉ từ 1 điểm QC, độ
phân tán tính từ dưới 20 điểm. Bản đã ghi hiện lại lưu ý tính từ số đã lưu.

Ở bước 4, kết luận chưa trả kết quả mà có mẫu đang giữ phải ghi hướng xử
lý. Kết luận cần sửa báo cáo ghi cả số bị ảnh hưởng và tổng số đã rà soát.
Ở bước 5, lần chạy lại thiếu mức đang vận hành vẫn được chọn nhưng phải ghi
căn cứ theo SOP. Ba yêu cầu này áp dụng khi ghi mới, quyết định đã lưu
không phải ghi lại.

Từ phiên bản dữ liệu 28, lưu TEa theo từng mức khi ghi điểm QC. Đổi cấu hình
cho các lần sau không tự thay thế TEa đã lưu. Điểm cũ thiếu TEa lúc nhập
cần đối chiếu nguồn. Quá trình nâng phiên bản không điền hồi tố.

Đánh giá chính thức cần chọn trạng thái kiểm soát. Chỉ kết luận Đã kiểm
soát mới đủ điều kiện kỹ thuật. Đổi nhận định từ sai số hệ thống cần ghi
căn cứ riêng. Dữ liệu tự động tính theo các điểm bằng chứng cùng mức của
luật gây loại, giữ độ chính xác đầy đủ khi so ngưỡng. Các lần 1-3s riêng
lẻ không tự tạo thành một chuỗi. Điểm nền dùng khoảng ổn định trước khi
bắt đầu sự cố. Nếu nguồn dữ liệu liên quan thay đổi, đối chiếu lại khi
ghi, cho hoạt động trở lại, nộp và duyệt. Đánh giá hoàn toàn độc lập cần
nguồn riêng cho TEa, Bias, SD và nhóm xác minh. Hồ sơ cũ còn xử lý thiếu
trạng thái hoặc căn cứ phải bổ sung đánh giá, giữ nguyên bản đã ký.

Một sự kiện IQC đang mở nhận các lần hỏng lặp của cùng xét nghiệm.
Khi huỷ điểm bị loại do sự cố phân tích, gắn bằng chứng trước huỷ vào hồ sơ
đang xử lý. Nếu đã ghi xác minh hoặc đánh giá ảnh hưởng, phải đánh giá lại.
Mức nhập sau khi lập hồ sơ dùng lại hồ sơ của cùng lần chạy và nhóm lô, được
bổ sung vào lần khởi đầu trước khi huỷ. Lô song song trùng mã có hồ sơ riêng.
Hạn do người dùng chọn không tự dời khi chuyển CAPA, kể cả khi trùng ngày
mặc định.

Máy chính đối chiếu phạm vi đã xem ở bước 4 và bằng chứng QC đã xem ở bước 5
trước khi ghi. Khi dữ liệu đổi, giữ nội dung đang nhập để rà soát lại.
Phạm vi hồ sơ đóng lấy từ quyết định đã ký. Đánh giá hiệu quả CAPA IQC phải
từ ngày QC xác minh trở đi và đối chiếu cả lần hỏng sau hành động nhưng trước
mốc xác minh. Xem [kết quả rà soát và đề xuất SOP](<Lịch sử/2026-12-28-ra-soat-nce/sau-khi-sua.md>).

Phạm vi ảnh hưởng lưu cả lần chạy đầu và các lần đã rà soát. Điểm bị
loại bổ sung cùng lần khởi đầu cần đối chiếu, bổ sung vào hồ sơ đang xử lý
và đánh giá lại. Hồ sơ bổ sung sau khi đóng ưu tiên số liệu của mức chưa
xử lý. Khi bằng chứng chạy lại QC đã ký thay đổi, kiểm lại theo cấu hình
lúc ký và lưu bản xác nhận mới của người có quyền. Quyết định trước đó
và mốc cắt được giữ nguyên. Nếu mốc cắt ngoài IQC làm mất vi phạm nội kiểm
đang chờ, cần liên kết hồ sơ IQC và xác nhận sau khi đối chiếu.

Với nội kiểm, nếu mốc mới làm thay đổi kết luận loại ở lần sau thì người
cho hoạt động trở lại phải đối chiếu, xác nhận và giải trình. Khi kết luận
kỹ thuật mới là chưa kiểm soát hoặc chưa đủ dữ liệu sau khi đã cho phép,
chuyển hồ sơ về xử lý, giữ quyết định và mốc cũ, yêu cầu xác minh lại.
Sự cố thiết bị gắn với nhiều xét nghiệm cùng máy cần đối chiếu bằng chứng
QC từng xét nghiệm. Trường hợp ngoài phạm vi phép đo cần ghi rõ căn cứ.

Không gỡ yêu cầu CAPA chỉ bằng cách đổi kết luận ảnh hưởng bệnh nhân hay
chuyển tầng. Đính chính nhầm lẫn phải có lý do, đúng quyền và giữ lịch sử
gốc. Kiểm lại hiệu lực khi căn cứ thay đổi, kiểm cả điểm và mức nguy cơ
còn lại, ngày chạy và ngày báo cáo từng mẫu ngoại kiểm. Người đã nộp hồ sơ
hoặc xác nhận lại bằng chứng cần được tính khi xét tính độc lập của người
duyệt. Người đang hoặc từng được giao hành động cũng không được duyệt, dù
người khác ghi hoàn thành. Hành động đã huỷ thì không tính. Đơn vị ít người
dùng ngoại lệ kèm mã SOP trong Cài đặt.

Sau khi kết luận CAPA hiệu quả, nếu ghi thêm kết quả bị ảnh hưởng, thêm phiếu
sửa báo cáo hoặc mở rộng phạm vi rà soát thì phải đánh giá lại hiệu lực trước
khi nộp và duyệt. Chỉ sửa mô tả thì không phải đánh giá lại. Đính chính quyết
định ghi nhầm có lý do thì đánh giá trước có hiệu lực lại.
Xem [đợt rà soát bảy bước](<Lịch sử/2026-12-26-ra-soat-nce/sau-khi-sua.md>).

Kiểm tra thêm người phụ trách cũ và người đã quyết định nội dung chuyên môn.
Đối chiếu kết luận về bệnh nhân với khoảng nghi ngờ và tín hiệu kỹ thuật.
Khi ghi hiệu lực CAPA nội kiểm, đối chiếu các vi phạm trong khoảng theo dõi
kể cả lần chưa lập hồ sơ. Có thể cấu hình ma trận nguy cơ 5 × 5 kèm mã SOP
cho nguy cơ ban đầu và còn lại. Chi tiết trong [kết quả xử lý 12 nhóm](<Lịch sử/2026-12-26-ra-soat-nce/doi-chieu-12-nhom.md>).

Chuyển bước giữ bản nháp trong phiên. Khi rời hồ sơ có thay đổi chưa lưu,
người dùng có thể tiếp tục sửa hoặc bỏ thay đổi. Lưu và tiếp tục chỉ chuyển
bước sau khi ghi thành công. Các quyết định cho hoạt động trở lại, nộp duyệt
và duyệt đóng vẫn dùng các thao tác riêng với quyền và điều kiện từ main.
Bước có thay đổi chưa lưu được đánh dấu và chặn quyết định ở bước khác.
Các lần lưu liên tiếp trong cùng phiên giữ nội dung đã sửa ở bước khác,
vẫn kiểm tra xung đột nếu có bản cập nhật ngoài phiên. Khi bằng chứng QC,
lô hoặc ngoại kiểm thay đổi, kiểm lại điều kiện hiện tại và giữ ảnh chụp
lúc ra quyết định. Khi thiếu điều kiện đóng hồ sơ vẫn có thể trả lại theo quyền.

Tab Báo cáo trong Ngoại kiểm dùng bộ chọn chung. Phiếu theo đợt BMQL 14-01-24
trên màn hình, PDF và Word có năm mục gồm thông tin chung, kết quả từng xét
nghiệm theo máy và mẫu, phân tích và kết luận, xử lý bất thường, truyền đạt
và xác nhận. Xếp loại theo z và đối chiếu TEa của PXN được trình bày riêng.
Ngày chạy lấy từ hồ sơ NCE, nếu lấy từ lịch phải ghi rõ nguồn. Khi có ngày
chạy, IQC chỉ tổng hợp các lượt của đúng xét nghiệm và ngày đó, không nhân
đôi theo số mẫu. Hạn xem xét chưa thiết lập không dùng hạn nộp mẫu thay thế.

Kết quả thuộc diện bắt buộc điều tra hoặc đã liên kết NCE có phụ lục riêng.
Phụ lục phân biệt số gốc trên máy, số đã gửi và giá trị ấn định. Khi thiếu số
gốc phải đối chiếu nhật ký máy hoặc LIS. Trạng thái đánh giá ảnh hưởng, hành
động và hiệu lực lấy từ NCE theo quyền đọc, không tự suy ra kết luận. Ký
phiếu lưu căn cứ IQC, TEa và NCE tại thời điểm ký. Nếu căn cứ thay đổi, bản
đang xem có cảnh báo và bản nháp cũ cần đối chiếu lại trước khi ký. Dữ liệu
mới không được dùng để điền thêm vào các bản ký cũ.

Khung bên trái hiển thị liền mạch phần nhận xét, truyền đạt và đề xuất CAR.
Khi đủ rộng, ngày nhận cùng hàng với đánh giá, ngày truyền đạt cùng hàng với
đề xuất CAR. Chỉ hiện ô xử lý cảnh báo khi có cảnh báo trong phạm vi đang xem.
Một cảnh báo trong đợt hiện tên xét nghiệm và z chính thức, nhiều cảnh báo
hiện số lượng. Người dùng mở ô hẹn xem xét khi cần. Nếu đã có ngày hẹn hoặc
đang xem xét hệ thống cả năm thì ô ngày hẹn luôn hiện trên biểu mẫu nhập.
Nút ký ghi rõ bước đang chọn. Biểu mẫu kiểm tra các ô trước khi mở hộp
xác nhận và chỉ ra ô cần sửa, kể cả phương pháp, lý do hoặc kết quả thay
thế của từng xét nghiệm. Hộp xác nhận nêu phạm vi, đợt và chương trình.
Máy chủ kiểm tra lại quyền, dữ liệu nhập, ngày làm việc, căn cứ và lần
ký gần nhất trước khi ghi quyết định. Một lần bấm nêu mọi ô còn thiếu.

Ký phân tích và ký phiếu năm đòi mọi kết quả thuộc diện bắt buộc điều tra
trong phạm vi đã liên kết hồ sơ NCE. Các mẫu chỉ có tín hiệu qua nhiều đợt đi
chung một hồ sơ theo xét nghiệm, máy và đợt (`eqaCaseGroups`). Phiếu năm còn đòi mọi đợt trong phạm vi
đã ký đủ sơ khởi và phân tích, và phải xem lại khi có đợt cần ký lại. Mã `NCE-…` ghi trên phiếu phải có thật. Dấu
vân tay của lần ký chỉ gồm số liệu: đổi tên máy, tên xét nghiệm không làm mất
hiệu lực; lần ký trước khi nâng cấp được đối chiếu bằng ảnh chụp đã lưu. Danh
mục hôm nay không làm đổi phiếu của năm đã qua. Một trạng thái dùng chung cho
khung soạn và khung xem trước. Trình duyệt hỏi trước khi tải lại trang còn
bản nháp.

Không hiển thị nút Dữ liệu gốc và Tệp nguồn trong tab Báo cáo. Nút Lịch sử
trên tiêu đề khung nhập hiển thị số lần ký trong phạm vi đang chọn. Bấm nút
để mở danh sách ngay dưới tiêu đề, lần ký mới nhất trước. Mỗi dòng cho biết
người ký, thời điểm và trạng thái căn cứ. Bấm một lần ký để đọc
nội dung đã lưu ngay trong khung xem trước, không mở hộp thoại. Phiếu lịch
sử dùng đúng ảnh chụp số liệu và chữ ký tại thời điểm ký; nhận xét hay dữ
liệu nhập sau không được ghép vào phiếu cũ. Dòng được chọn có dấu nhận diện,
có nút trở về bản đang sửa và giữ nguyên bản nháp. Khi xem phiếu cũ, khung
trái hiển thị đúng các trường của lần ký đó, tự chọn bước sơ khởi/phân tích/
hệ thống tương ứng và chỉ cho xem; không lấy trường trống từ lần ký khác.
Trong lúc tải hoặc lỗi không hiển thị nhầm dữ liệu bản nháp. Quay lại bản
đang sửa khôi phục toàn bộ trường và bước đang nhập. PDF/Word xuất đúng phiếu
đang xem. Ở bố cục hai cột, bộ lọc, tiêu đề hai khung và hàng nút ký giữ
nguyên vị trí. Bản xem trước cuộn độc lập. Khi thiếu chỗ, chỉ phần nội dung
nhập cuộn trong khung trái. Cửa sổ hẹp xếp bản xem trước dưới khung nhập,
cửa sổ quá thấp dùng cuộn trang để không che các trường.
Mặc định mở đợt gần nhất; vẫn chọn được xem
xét hệ thống cả năm. Bao phủ 12 tháng được ghi nhận trong hồ sơ xem xét hệ
thống, không dựng lại bảng trên phiếu. Xem xét sơ khởi/phân tích/hệ thống lưu nối tiếp
trong `eqa_decisions`, chụp số liệu cùng dấu vân tay, người ký từ phiên và
quyền `nce.approve`. Nhập lại dữ liệu đã xem xét phải có lý do, tạo phiên bản
mới; lần ký cũ được giữ nhưng báo cần xem xét lại. PDF và Word đọc lại dữ
liệu cùng hồ sơ đơn vị/biểu mẫu tại thời điểm xuất. Word là `.docx` OOXML.
Phiếu đợt dùng A4 dọc, tự phân trang, lặp tiêu đề bảng dài và bắt đầu mỗi
phụ lục ở trang mới. Phiếu xem xét hệ thống cả năm vẫn dùng mẫu một trang.
Trong bản xem trước, mỗi bảng kết quả có viền ngoài 1 px, góc vuông,
cùng màu đường kẻ ô. Tên máy và thông tin mẫu nằm phía trên bảng.
Giữ giới hạn nhập theo từng mục và không cắt ngầm nội dung đã ký.

Bộ chọn, khung nhập và bản xem trước thẳng hai mép. Nút xuất nằm trên tiêu
đề khung xem trước. Khi xem lịch sử, thông tin lần ký và nút trở về bản
đang sửa nằm ngay dưới tiêu đề. Hàng nút cuối khung nhập nằm ngoài vùng
cuộn và được ẩn khi chỉ xem.

Bản nháp cập nhật trực tiếp trên phiếu, ghi rõ chưa ký và giữ riêng theo
người dùng, chương trình, năm, đợt, máy và bước xem xét. Khi đối chiếu
với báo cáo đính chính, phiếu mới bỏ ghi chú xử lý nếu không còn cảnh báo.
Phiếu năm chỉ giữ phương pháp thay thế cho các xét nghiệm còn thiếu ngoại
kiểm. Bản đã ký trong lịch sử vẫn giữ các nội dung tại thời điểm ký.

Phiếu đọc lịch sử ký riêng theo phạm vi. Dữ liệu nguồn từng đợt không
kèm bản chụp các lần ký khác. Trước khi xuất PDF hoặc Word, ứng dụng đọc
lại báo cáo, thông tin đơn vị và mẫu in, đối chiếu cả chữ ký và nội dung
phụ lục với bản xem trước. Nếu có thay đổi, ứng dụng tải lại phiếu và
yêu cầu xem lại trước khi xuất.

Bộ chọn báo cáo có Máy xét nghiệm, mặc định Tất cả máy hoặc chọn riêng từng
máy. Số liệu, tín hiệu điều tra, bao phủ, hồ sơ xem xét và PDF/Word đều theo
phạm vi máy đã chọn. Bản ký tất cả máy và từng máy độc lập; hồ sơ cũ không
có phạm vi máy vẫn thuộc Tất cả máy. Máy chưa có kết quả hiện trạng thái
trống, không tự chuyển sang dữ liệu máy khác.

Với thay đổi mã nguồn, chạy đầy đủ:

```powershell
npm test
npm run typecheck
npm run lint
npm run build
```

Khi thay đổi preload, đăng ký IPC, cửa sổ, máy chủ LAN hoặc tách trang lớn, chạy
thêm test end-to-end trên app Electron thật (khoảng 30 giây, cũng nằm trong
`npm run verify-release`):

```powershell
npm run test:e2e
```

Khi cần đo khả năng xử lý dữ liệu lớn, chạy riêng bài đo 500.000 điểm QC để
không làm chậm hồi quy thường ngày:

```powershell
npm run test:performance
```

### Tài liệu cần đọc trước khi sửa nghiệp vụ

- **Westgard và Six Sigma** · Đọc các quyết định liên quan trong [mục lục nghiệp vụ](README.md#nghiệp-vụ). Cập nhật kiểm thử hồi quy khi thay đổi quyết định nghiệp vụ.
- **Khắc phục sự cố** · Đọc cả [thiết kế NCE](<Nghiệp vụ/NCE-REDESIGN-2026-10-12.md>) và [căn cứ NCE/CAPA](<Nghiệp vụ/NCE-PLAN-2026-09-27.md>). Đối chiếu với SOP đã được phòng xét nghiệm phê duyệt.
- **Ngoại kiểm** · Đọc [quy trình và căn cứ EQA](<Nghiệp vụ/EQA-REVIEW-2026-10-28.md>). Xem [thiết kế phân hệ](<Nghiệp vụ/EQA-PLAN-2026-10-28.md>) để tra cứu luồng nhập PDF và nguồn Bias cho Six Sigma.

## 7. Quy ước mã nguồn

- Main và renderer bật `noUnusedLocals`/`noUnusedParameters`; import, biến và
  tham số thừa phải được dọn để kiểm tra kiểu và bản dựng đạt.
- Chú thích giải thích mã viết bằng tiếng Việt có đầy đủ dấu.
- Giữ nguyên tên định danh, SQL, tên trường IPC và chuỗi máy đọc để tránh làm
  sai giao thức.
- Không thêm mã mô phỏng hoặc đường lui chuyển đổi dữ liệu vào sản phẩm nếu
  không có yêu cầu nghiệp vụ rõ ràng.
