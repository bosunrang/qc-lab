# QC Lab 1.2.2 · Phụ lục kiểm thử nghiệp vụ

[← Báo cáo nghiệp vụ](nghiep-vu.md) · [Giao diện và trải nghiệm](giao-dien.md) · [Mục lục tài liệu](../../README.md)

**30/12/2026** · Phiên bản mã nguồn `77ec9f58` · Dữ liệu mô phỏng và SQLite tạm

## Kết quả kiểm thử dự án

Lệnh `npm test` chạy 1.579 kiểm thử trong 67,45 giây. Cả 1.579 đều đạt, không có ca bị bỏ qua hay huỷ. Bảng dưới đây chia nhỏ [bộ thẩm định](../../VALIDATION.md) đã nằm trong phạm vi kiểm thử dự án.

| Nhóm thẩm định | Ca đạt | Số phép kiểm |
|---|---:|---:|
| Luật Westgard | 34/34 | 593 |
| Z-score, Mean, SD, CV | 5/5 | 157 |
| Six Sigma | 27/27 | 172 |
| CUSUM | 5/5 | 25 |
| **Tổng** | **71/71** | **947** |

[Tra 129 phép đối chiếu độc lập](#doi-chieu-chi-tiet) · [Xem kết quả các tình huống bổ sung](#bo-sung) · [Kiểm chứng lại các phát hiện](#kiem-chung-lai)

<a id="bo-sung"></a>

## Kết quả các tình huống bổ sung

Các kết quả dưới đây được trích từ từng lần thử. Mỗi dòng trong khối dữ liệu là một đối tượng JSON. Mã máy, lô và hồ sơ có thể khác nhau giữa các lần thử. Giá trị `null` biểu thị không có kết quả ở trường tương ứng. Để tìm phép thử, xem mã phát hiện trong [báo cáo nghiệp vụ](nghiep-vu.md) hoặc tìm tên tệp gốc ngay trong trang này.

### F01 · Nền IQC không có biến thiên

Hai dòng đầu so sánh cùng ca với SD do ứng dụng điền và SD dự phòng. Nhóm tiếp theo cho thấy giá trị đã ghi trong quyết định.

<a id="kiem-tra-nce-db"></a>

**`kiem-tra-nce-db.jsonl`**

```jsonl
{"name":"NCE","values":{"stableCount":20,"stableBias":0.12195121951218817,"incidentBias":7.317073170731708,"observedDispersion":0,"sampleCount":2,"sd":2.8476619731297836e-17,"tea":10,"total":7.317073170731708,"signal":"below_threshold"}}
{"name":"NCE","values":{"stableCount":20,"stableBias":0.12195121951218817,"incidentBias":7.317073170731708,"observedDispersion":0,"sampleCount":2,"sd":2.4390243902439024,"tea":10,"total":11.341463414634147,"signal":"exceeds_threshold"}}
```

<a id="kiem-tra-nce-luu"></a>

**`kiem-tra-nce-luu.jsonl`**

```jsonl
{"name":"save","values":{"ok":true,"tea":10,"sd":2.8476619731297836e-17,"sdSource":"CV% quan sát của 20 điểm được chấp nhận trước sự cố (mức 1, lô L1)","signal":"below_threshold","stableCount":20,"incidentCount":2}}
```

<a id="kiem-tra-nce"></a>

**`kiem-tra-nce.jsonl`**

```jsonl
{"name":"Chuỗi hằng","values":{"n":28,"sample":[{"m":140,"s":2,"val":140.1,"sd":1.4238309865648918e-17,"te":5,"correct":7.357142857142858},{"m":140,"s":2,"val":140.2,"sd":2.8476619731297836e-17,"te":5,"correct":7.357142857142858},{"m":140,"s":2,"val":140.4,"sd":5.695323946259567e-17,"te":5,"correct":7.357142857142858},{"m":140,"s":2,"val":140.5,"sd":1.7085971838778703e-16,"te":5,"correct":7.357142857142858},{"m":140,"s":2,"val":140.7,"sd":5.695323946259567e-17,"te":5,"correct":7.357142857142858},{"m":140,"s":2,"val":140.8,"sd":1.1390647892519134e-16,"te":5,"correct":7.357142857142858}],"reverse":{"m":82,"s":2,"val":82.1,"sd":2.8476619731297836e-17,"te":8.536585365853659,"correct":12.560975609756099}}}
{"name":"Một ca","values":{"level":1,"lot":"A","unit":"%","tea":10,"teaSource":"PXN","stableBias":0.09999999999999432,"provisionalBias":null,"incidentBias":7,"sd":2,"sdSource":"CV% của Mean/SD đích mức 1, lô A (Mean 100, SD 2)","observedDispersion":0,"sampleCount":2,"stableCount":20,"incidentCount":2,"notes":["SD quan sát bằng 0, đang dùng SD đích."]}}
```

### F02 · TEa theo đơn vị và nồng độ

Đối chiếu hàm phân giải với kết quả ghi ở thẻ Ngoại kiểm và Six Sigma. Dòng `parallel` là phép thử độc lập của thẻ Cấu hình chung theo thứ tự 10 ngày, một ngày, và 10 ngày có một lần chạy bị loại.

<a id="kiem-tra-tea"></a>

**`kiem-tra-tea.jsonl`**

```jsonl
{"name":"Glucose","values":{"unit":"mg/dL","m":40,"value":8,"criterionDetail":{"rule":"greater-of","percent":8,"absolute":0.3331,"unit":"mmol/L","absoluteUsable":false,"unitMismatch":true,"needsTarget":false},"note":"Không áp dụng giới hạn tuyệt đối vì đơn vị xét nghiệm (mg/dL) không khớp mmol/L."}}
{"name":"Glucose","values":{"unit":"mmol/L","m":2,"value":16.655,"criterionDetail":{"rule":"greater-of","percent":8,"absolute":0.3331,"unit":"mmol/L","absoluteUsable":true,"unitMismatch":false,"needsTarget":false},"note":null}}
{"name":"Glucose","values":{"unit":"mmol/L","m":5,"value":8,"criterionDetail":{"rule":"greater-of","percent":8,"absolute":0.3331,"unit":"mmol/L","absoluteUsable":true,"unitMismatch":false,"needsTarget":false},"note":null}}
```

<a id="kiem-tra-tea-sigma"></a>

**`kiem-tra-tea-sigma.jsonl`**

```jsonl
{"name":"Glucose","values":{"unit":"mg/dL","result":44,"assigned":40,"z_provider":1,"z_official":1,"pct":10,"warnings":[],"assigned_check":null,"tea_pct":null,"tea_note":"Không đánh giá được TEa tuyệt đối. Đơn vị báo cáo (mg/dL) chưa quy đổi được theo giới hạn mmol/L.","within_tea":null}}
{"name":"sigma","values":{"level":1,"tea":8,"teaSnapshot":8,"targetMean":40,"cv":2,"biasEqa":1,"biasMean":null,"biasRms":1,"eqaRounds":[],"mixedSigns":false,"biasSem":null,"uCref":null,"uCal":null,"muBiasMode":"include","teaCriterion":"CLIA: ±0.3331 mmol/L","cohortReviewed":false,"cohortReviewBy":"","cohortReviewAt":"","cvSource":"manual","cohortN":null,"sourceLot":"","sourceStart":"","sourceEnd":"","cohortStatus":"","sigma":{"tea":8,"bias":1,"cv":2,"sigma":3.5,"dpmo":22750.06288725634,"yieldPercent":97.72499371127437},"mu":{"k":2,"uRw":2,"uBias":1,"uCal":null,"bias":1,"uCref":null,"includeBias":true,"uc":2.23606797749979,"U":4.47213595499958,"shares":{"uRw":0.8,"uBias":0.2},"complete":false,"missing":["u(Cref)","u(cal)"],"target":40,"absoluteUc":0.894427190999916,"absoluteU":1.788854381999832,"tea":8,"teaRatio":null,"withinTea":null},"qualityDesign":null}}
```

<a id="kiem-tra-tea-db"></a>

**`kiem-tra-tea-db.jsonl`**

```jsonl
{"name":"Glucose","values":{"unit":"mg/dL","result":44,"assigned":40,"z_provider":1,"z_official":1,"pct":10,"warnings":[],"assigned_check":null,"tea_pct":null,"tea_note":"Không đánh giá được TEa tuyệt đối. Đơn vị báo cáo (mg/dL) chưa quy đổi được theo giới hạn mmol/L.","within_tea":null}}
{"name":"parallel","values":[{"n":10,"days":10,"rejected":0,"enough":true},{"n":10,"days":1,"rejected":0,"enough":false},{"n":9,"days":9,"rejected":1,"enough":false}]}
```

### F03 và F08 · Sự kiện máy và phạm vi áp dụng

Thử gắn hồ sơ, đổi máy, đối chiếu hai số lô khác hoa thường và kiểm tra nhắc bảo trì trước hẹn.

<a id="kiem-tra-lien-ket"></a>

**`kiem-tra-lien-ket.jsonl`**

```jsonl
{"name":"So sánh Glucose và sự kiện","values":{"urea":true,"ten":[{"id":"iirghxh","name":"Ure"}],"glucose":true,"suaSangMayB":true,"may":true}}
{"name":"Lô giống nhau khác hoa thường","values":{"event":true,"compare":"Số lô cũ và số lô mới phải khác nhau."}}
{"name":"Bảo trì trước hạn","values":[{"kind":"maintenance","id":"9vd7dlw","name":"Máy A","due":"2026-09-04","days":-1}]}
```

### F04 · Thay đổi nguồn Bias sau khi lưu kỳ Sigma

Lần lượt thử hai mức hoạt động, một mức hoạt động và CV nhập tay. `NCE` là ca thay đổi nguyên nhân. `replace` là ca thay báo cáo. `after` là Bias của kỳ cũ, `now` là Bias từ nguồn hiện hành.

<a id="kiem-tra-eqa-30-hai-muc"></a>

**`kiem-tra-eqa-30-hai-muc.jsonl`**

```jsonl
{"name":"NCE","values":{"staleIQC":false,"review":true,"design":{"levels":2,"levelCount":2,"capable":true,"tier":"3–4","rules":["1-3s","2-2s","R4s","4-1s","8x"],"n":4,"r":2,"alternatives":[{"n":2,"r":4}],"risk":"Cao","plan":"Tăng số phép đo QC và ưu tiên cải thiện phương pháp."},"cv":1.5256428831468272,"iqc":"eligible","before":4,"after":4,"now":null,"n":0,"excluded":["nce-cause"],"status":["cohortStale"],"saved":3.9327683210006903,"staleSave":"invalid-eqa-selection"}}
{"name":"replace","values":{"staleIQC":false,"review":true,"design":{"levels":2,"levelCount":2,"capable":true,"tier":"3–4","rules":["1-3s","2-2s","R4s","4-1s","8x"],"n":4,"r":2,"alternatives":[{"n":2,"r":4}],"risk":"Cao","plan":"Tăng số phép đo QC và ưu tiên cải thiện phương pháp."},"cv":1.5256428831468272,"iqc":"eligible","before":4,"after":4,"now":0,"n":1,"excluded":[],"status":["cohortStale"],"saved":3.9327683210006903,"staleSave":"invalid-eqa-source"}}
```

<a id="kiem-tra-eqa-30"></a>

**`kiem-tra-eqa-30.jsonl`**

```jsonl
{"name":"NCE","values":{"review":true,"design":null,"cv":1.5256428831468272,"iqc":"eligible","before":4,"after":4,"now":null,"n":0,"excluded":["nce-cause"],"status":["cohortStale"],"saved":3.9327683210006903,"staleSave":"invalid-eqa-selection"}}
{"name":"replace","values":{"review":true,"design":null,"cv":1.5256428831468272,"iqc":"eligible","before":4,"after":4,"now":0,"n":1,"excluded":[],"status":["cohortStale"],"saved":3.9327683210006903,"staleSave":"invalid-eqa-source"}}
```

<a id="kiem-tra-eqa"></a>

**`kiem-tra-eqa.jsonl`**

```jsonl
{"name":"NCE","values":{"before":4,"after":4,"now":null,"n":0,"excluded":["nce-cause"],"status":[],"saved":3,"staleSave":"invalid-eqa-selection"}}
{"name":"replace","values":{"before":4,"after":4,"now":0,"n":1,"excluded":[],"status":[],"saved":3,"staleSave":"invalid-eqa-source"}}
```

### F05 · Mean bằng 0, CV và ký biên bản

Dòng “Ký và khoá” ghi lần lượt kết quả ký, mã lỗi ký, kết quả khoá, mã lỗi khoá và mã lỗi nhập thêm. Ca cuối có thêm ba điểm tháng trước để phân biệt tập dữ liệu tháng với tập theo lô.

<a id="kiem-tra-qc-mot-lo"></a>

**`kiem-tra-qc-mot-lo.jsonl`**

```jsonl
{"name":"Điểm tháng 10","values":[{"instrument_id":"hnbx9mf","instrument_serial":"","test_id":"1j3pijj","test_name":"Chỉ số thử có dấu","instrument_name":"Máy","unit":"mmol/L","decimal_places":2,"level":1,"lot":"L1","n":3,"accepted":3,"rejected":0,"unevaluated":0,"mean":-1.3877787807814457e-17,"sd":0.2645751311064591,"cv":1906464738980078800,"target_mean":0.1,"target_sd":1,"target_cv":1000,"target_changed":false,"shift_sd":-0.10000000000000002,"bias_pct":-100.00000000000003,"voided":0,"voided_rejected":0}]}
{"name":"Điểm tháng 10 theo lô","values":[[3,1906464738980078800]]}
{"name":"Nội kiểm","values":[[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"]]}
{"name":"Ký và khoá","values":[true,null,true,null,"period-locked"]}
```

<a id="kiem-tra-qc-30"></a>

**`kiem-tra-qc-30.jsonl`**

```jsonl
{"name":"Điểm tháng 10","values":[{"instrument_id":"4ac6i0d","instrument_serial":"","test_id":"9s17zji","test_name":"Chỉ số thử có dấu","instrument_name":"Máy","unit":"mmol/L","decimal_places":2,"level":1,"lot":"L1","n":30,"accepted":30,"rejected":0,"unevaluated":0,"mean":4.163336342344337e-17,"sd":0.21971768720102064,"cv":527744263576119300,"target_mean":0.1,"target_sd":1,"target_cv":1000,"target_changed":false,"shift_sd":-0.09999999999999996,"bias_pct":-99.99999999999996,"voided":0,"voided_rejected":0}]}
{"name":"Điểm tháng 10 theo lô","values":[[30,527744263576119300,"eligible",[]]]}
{"name":"Nội kiểm","values":[[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"],[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"],[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"],[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"],[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"],[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"],[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"],[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"],[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"],[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"]]}
{"name":"Ký và khoá","values":[true,null,true,null,"period-locked"]}
```

<a id="kiem-tra-qc-30-sigma"></a>

**`kiem-tra-qc-30-sigma.jsonl`**

```jsonl
{"name":"qc30","values":{"ok":true,"cv":527744263576119300,"status":"eligible","sigma":{"tea":10,"bias":1,"cv":527744263576119300,"sigma":1.7053714499924418e-17,"dpmo":933192.7690234977,"yieldPercent":6.68072309765023},"design":{"levels":2,"levelCount":2,"capable":false,"tier":"<3","rules":["1-3s","2-2s","R4s","4-1s","8x"],"n":4,"r":2,"alternatives":[{"n":2,"r":4}],"risk":"Rất cao","plan":"Không dùng Sigma để hợp thức hoá vận hành; phải khắc phục phương pháp."}}}
```

<a id="kiem-tra-qc"></a>

**`kiem-tra-qc.jsonl`**

```jsonl
{"name":"Điểm tháng 10","values":[{"instrument_id":"m66oewp","instrument_serial":"","test_id":"pzww1lo","test_name":"Glucose","instrument_name":"Máy","unit":"mmol/L","decimal_places":2,"level":1,"lot":"L1","n":3,"accepted":3,"rejected":0,"unevaluated":0,"mean":-1.3877787807814457e-17,"sd":0.2645751311064591,"cv":1906464738980078800,"target_mean":0.1,"target_sd":1,"target_cv":1000,"target_changed":false,"shift_sd":-0.10000000000000002,"bias_pct":-100.00000000000003,"voided":0,"voided_rejected":0}]}
{"name":"Điểm tháng 10 theo lô","values":[[6,352.13633723318026]]}
{"name":"Nội kiểm","values":[[0.1,"ok"],[0.1,"ok"],[0.1,"ok"],[0.1,"ok"],[0.2,"ok"],[-0.3,"ok"]]}
{"name":"Ký và khoá","values":[true,null,true,null,"period-locked"]}
```

### F06 · Độ không đảm bảo đo tại ngưỡng

Đối chiếu `U`, `tea` và `withinTea` khi các thành phần đã đủ.

<a id="kiem-tra-mu"></a>

**`kiem-tra-mu.jsonl`**

```jsonl
{"name":"MU trên SQLite","values":{"k":2,"uRw":2.04,"uBias":null,"uCal":2.72,"bias":null,"uCref":null,"includeBias":false,"uc":3.4000000000000004,"U":6.800000000000001,"shares":{"uRw":0.35999999999999993,"uCal":0.64},"complete":true,"missing":[],"target":null,"absoluteUc":null,"absoluteU":null,"tea":6.8,"teaRatio":1.0000000000000002,"withinTea":false}}
```

### S01 và F07 · So sánh hoá chất, sự kiện và nhật ký

Đối chiếu bản ghi hai lần sửa cặp số, hai lần sửa ngưỡng và kết quả sàng lọc với hai nhóm mẫu lệch ngược chiều.

<a id="kiem-tra-so-sanh"></a>

**`kiem-tra-so-sanh.jsonl`**

```jsonl
{"name":"Nhật ký thay đổi cặp, ngưỡng","values":{"log1":{"type":"Sửa dữ liệu so sánh hoá chất","detail":"Cập nhật số liệu \"Glucose\"","target":"Glucose"},"log2":{"type":"Sửa dữ liệu so sánh hoá chất","detail":"Cập nhật số liệu \"Glucose\"","target":"Glucose"},"log3":{"type":"Sửa thông tin so sánh hoá chất","detail":"Cập nhật \"Glucose\"","target":"Glucose"},"log4":{"type":"Sửa thông tin so sánh hoá chất","detail":"Cập nhật \"Glucose\"","target":"Glucose"}}}
{"name":"Sàng lọc → Đổi lô","values":{"bias":0,"fit":{"a":329.32330827067665,"b":-2.007518796992481,"r":-0.7579570887164185,"r2":0.5744989483354689},"mard":18.315743638044133,"passScreen":true,"passR2":false,"passSlope":false,"status":"closed","event":true}}
```

### F05, F06, F09 và S01 · Các phép thử biên và mô phỏng sao lưu

Trong dòng “Sao lưu”, `cleanup` là danh sách tên tệp hàm chọn để dọn trong mô phỏng. Không thực hiện xoá tệp.

<a id="doi-chieu-cong-thuc"></a>

**`doi-chieu-cong-thuc.jsonl`**

```jsonl
{"name":"Đối chiếu số học","values":{"count":129,"errors":[]}}
{"name":"Mean 0","values":{"nums":[0.1,0.2,-0.3],"n":3,"days":0,"mean":-1.3877787807814457e-17,"sd":0.2645751311064591,"cv":1906464738980078800,"provisional":true}}
{"name":"Mean 0","values":{"nums":[0.2,-0.3,0.1],"n":3,"days":0,"mean":2.7755575615628914e-17,"sd":0.2645751311064591,"cv":953232369490039400,"provisional":true}}
{"name":"Mean 0","values":{"nums":[-0.3,0.1,0.2],"n":3,"days":0,"mean":0,"sd":0.2645751311064591,"cv":null,"provisional":true}}
{"name":"U bằng TEa","values":{"n":35,"examples":[{"cv":2.04,"uCal":2.72,"tea":6.8,"U":6.800000000000001},{"cv":2.2,"uCal":2.31,"tea":6.38,"U":6.380000000000001},{"cv":2.25,"uCal":2.72,"tea":7.06,"U":7.0600000000000005},{"cv":2.6,"uCal":2.88,"tea":7.76,"U":7.760000000000001}]}}
{"name":"Sao lưu","values":{"pa":"qclab-tu-dong-LAB01-","pb":"qclab-tu-dong-LAB01-","cleanup":["qclab-tu-dong-LAB01-20261201-170000.sqlite"]}}
{"name":"Biên EQA","values":[[2.004,2,"ok"],[2.005,2.01,"warn"],[2.994,2.99,"warn"],[2.995,3,"rej"]]}
{"name":"Cặp đối dấu","values":{"o":[100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119],"n":[120,121,122,123,124,125,126,127,128,129,90,91,92,93,94,95,96,97,98,99],"N":20,"df":19,"d":[-20,-20,-20,-20,-20,-20,-20,-20,-20,-20,20,20,20,20,20,20,20,20,20,20],"mO":109.5,"mN":109.5,"vO":35,"vN":245.52631578947367,"md":0,"sdd":20.51956704170308,"tStat":0,"r":-0.7579570887164185,"alpha":0.05,"p2":1,"p1":0.5,"tc2":2.093024054408078,"tc1":1.7291328115211693,"bias":0,"biasT":3,"fit":{"a":329.32330827067665,"b":-2.007518796992481,"r":-0.7579570887164185,"r2":0.5744989483354689},"pb":null,"loaLower":-40.21835140173804,"loaUpper":40.21835140173804,"mard":18.315743638044133,"passP":true,"passBias":true,"passR2":false,"passSlope":false,"coverage":true,"enoughN":true,"passScreen":true,"level":"ok"}}
```

### Thẻ 02, 03, 04 và 07 · Nhập bù làm đổi kết luận

Mỗi hàng trong `month` gồm mức, tổng điểm, số chấp nhận, số bị loại và Mean. Mỗi hàng trong `cohort` gồm mức, số điểm theo lô và các cảnh báo.

<a id="kiem-tra-nhap-bu"></a>

**`kiem-tra-nhap-bu.jsonl`**

```jsonl
{"name":"before","values":{"verdict":"warn","count":8,"month":[[1,1,1,0,105],[2,1,1,0,200]],"cohort":[[1,4,[]],[2,4,[]]]}}
{"name":"no reason","values":{"code":"retro-reason-required","verdict":"warn","count":8,"month":[[1,1,1,0,105],[2,1,1,0,200]],"cohort":[[1,4,[]],[2,4,[]]]}}
{"name":"with reason","values":{"ok":true,"changes":[{"date":"2026-10-06","runId":"2026-10-06-1","before":"warn","after":"rej","rulesBefore":["1-2s"],"rulesAfter":["1-2s","2-2s"]}],"verdict":"rej","count":9,"month":[[1,2,1,1,105],[2,1,0,1,null]],"cohort":[[1,5,["1 điểm thuộc lần chạy bị Westgard loại, chưa có hồ sơ khắc phục hiệu quả"]],[2,4,["1 điểm thuộc lần chạy bị Westgard loại, chưa có hồ sơ khắc phục hiệu quả"]]]}}
```

### Thẻ 01 và 09 · Xuất kho và nhắc việc

Tồn `6000` trong sổ tương ứng 6 đơn vị. Dòng `after10` là sau khi xuất hết 10 đơn vị.

<a id="kiem-tra-kho"></a>

**`kiem-tra-kho.jsonl`**

```jsonl
{"name":"stock","values":{"one":{"ok":true,"data":"pmqatsy"},"two":{"ok":true,"data":"pmqatsy"},"over":{"ok":false,"error":{"code":"inventory","message":"XK-000003 · dòng 1 · Vật tư A · lô A không đủ tồn ngày 2025-01-02."}},"total":[6000],"vouchers":2}}
{"name":"after4","values":[{"kind":"comparison","id":"lycq9r4","name":"Vật tư A","lot":"A","expiry":"2099-12-31","days":26780},{"kind":"minimum","id":"432t7zy","name":"Vật tư A","unit":"Hộp","minimum":7,"amount":6}]}
{"name":"after10","values":{"total":[0],"dash":[{"kind":"minimum","id":"432t7zy","name":"Vật tư A","unit":"Hộp","minimum":7,"amount":0}]}}
```

### Thẻ 12 · Người dùng và công việc chưa bàn giao

Thử khoá tài khoản và thu hẹp quyền trong hai lần độc lập.

<a id="kiem-tra-phan-cong"></a>

**`kiem-tra-phan-cong.jsonl`**

```jsonl
{"name":"assignment","values":{"a":{"active":false},"rm":"pending-assignments","edit":true,"active":false,"jobs":["nce","nce"]}}
{"name":"assignment","values":{"a":{"pagePerms":["entry"]},"rm":"pending-assignments","edit":true,"active":true,"jobs":["nce","nce"]}}
```

<a id="kiem-chung-lai"></a>

## Kiểm chứng lại các phát hiện

Thực hiện cùng ngày trên cùng bản `77ec9f58`, bằng kịch bản viết riêng và SQLite tạm. `npm test` chạy lại đạt **1.579/1.579**, không bỏ qua ca nào. Các dòng dưới đây được trích từ đầu ra và đặt lại tên trường cho dễ đọc, số liệu giữ nguyên. Nhận định của từng mục nằm trong [báo cáo nghiệp vụ](nghiep-vu.md).

<a id="kiem-chung-f01"></a>

### Kiểm chứng F01

Cùng dữ liệu, ba cấu hình luật 10x. Dòng cuối là `sampleMoments()` trên 20 Bias giống hệt.

```jsonl
{"rule10x":"mặc định","stableCount":0,"sd":2.4390243902439024,"total":6.566629759632386,"save":"technical-stable-bias"}
{"rule10x":"tắt","stableCount":20,"sd":2.8476619731297836e-17,"total":7.317073170731708,"save":"ok","signal":"below_threshold","seObs":252667697890826800}
{"rule10x":"chỉ cảnh báo","stableCount":20,"sd":2.8476619731297836e-17,"total":7.317073170731708,"save":"technical-mean-reset"}
{"name":"Chuỗi hằng","n":94,"sdDuongGia":48}
{"name":"sampleMoments","n":20,"bias":0.1219512195121882,"sd":0}
```

<a id="kiem-chung-f02"></a>

### Kiểm chứng F02

Hai dòng đầu là kỳ Sigma đọc ở chế độ TEa vận hành với CV 2%, Bias 1%. Các dòng sau là hàm phân giải TEa.

```jsonl
{"name":"Glucose","unit":"mg/dL","mean":40,"tea":8,"sigma":3.5,"criterion":"CLIA: ±0.3331 mmol/L"}
{"name":"Glucose","unit":"mmol/L","mean":2.22,"tea":15.004504504504505,"sigma":7.002252252252252,"criterion":"CLIA: lớn hơn giữa ±8% và ±0.3331 mmol/L"}
{"name":"Creatinine","unit":"mg/dL","mean":0.8,"tea":10,"criterion":"CLIA: ±17.68 µmol/L"}
{"name":"Creatinine","unit":"µmol/L","mean":70.7,"tea":25.00707213578501,"criterion":"CLIA: lớn hơn giữa ±10% và ±17.68 µmol/L"}
{"name":"Urea","unit":"mg/dL","mean":10,"tea":9,"criterion":"CLIA: ±0.714 mmol/L"}
{"name":"Total bilirubin","unit":"mg/dL","mean":0.8,"tea":20,"criterion":"CLIA: ±6.84 µmol/L"}
{"name":"Calcium","unit":"mg/dL","mean":9,"tea":null,"criterion":"CLIA: ±0.2495 mmol/L"}
```

<a id="kiem-chung-f03"></a>

### Kiểm chứng F03

```jsonl
{"name":"Chỉ chọn Urê, dùng hồ sơ Glucose","ok":true}
{"name":"Sửa từ máy A · Glucose sang máy B · ALT","ok":true,"instrument":"Máy B","tests":["ALT"],"giuHoSoCu":true}
{"name":"Nhật ký sửa","detail":"Trước: Máy A · Đổi lô hoá chất ngày 02/09/2026 · Trước khi chạy QC · Glucose · Lô GL-1 → GL-2 · Thực hiện: KTV. Sau: Máy B · Đổi lô hoá chất ngày 02/09/2026 · Trước khi chạy QC · ALT · Lô GL-1 → GL-2 · Thực hiện: KTV"}
```

<a id="kiem-chung-f04"></a>

### Kiểm chứng F04

Kết quả của mức 1. `operational` là kết quả ở chế độ TEa vận hành. Dòng cuối là đối chứng đổi một điểm IQC.

```jsonl
{"name":"NCE","before":3.9327683210006903,"after":3.9327683210006903,"tier":"3–4","cohortStale":false,"nowBias":null,"n":0,"operational":[3.9327683210006903,"3–4"]}
{"name":"replace","before":3.9327683210006903,"after":3.9327683210006903,"tier":"3–4","cohortStale":false,"nowBias":0,"n":1,"operational":[3.9327683210006903,"3–4"]}
{"name":"Đổi một điểm IQC","cohortStale":true,"design":null}
```

<a id="kiem-chung-f05"></a>

### Kiểm chứng F05

Base excess, 30 ngày. Mức 1 lặp 1,1, −0,8, −0,3. Mức 2 luân phiên 10,2 và 9,8. Dòng cuối quét các bộ ba khác 0 có tổng bằng 0, từ −2,0 đến 2,0 với bước 0,1.

```jsonl
{"level":1,"mean":6.661338147750939e-16,"sd":0.817903122161408,"cv":122783606539709420,"status":"eligible","sigma":7.32996875856494e-17,"tier":"<3"}
{"level":2,"mean":10,"sd":0.20341905108624242,"cv":2.034190510862424,"status":"eligible","sigma":4.424364361125803,"tier":"4–5"}
{"name":"Bộ ba tổng bằng 0","total":1260,"withCv":614}
```

<a id="kiem-chung-f06"></a>

### Kiểm chứng F06

```jsonl
{"tea":6.7999,"U":6.800000000000001,"withinTea":false}
{"tea":6.8,"U":6.800000000000001,"withinTea":false}
{"tea":6.8001,"U":6.800000000000001,"withinTea":true}
{"name":"Quét biên","total":249,"wrong":35}
```

<a id="kiem-chung-s01"></a>

### Kiểm chứng S01

Ca trong báo cáo cho cùng kết quả Bias 0%, độ dốc −2,0075, MARD 18,3157% và chốt được. Dòng dưới là ca bổ sung với sai số tỷ lệ 12% quanh trung bình.

```jsonl
{"o":[3,3.5,4,4.4,4.8,5,5.2,5.5,5.8,6,6.3,6.8,7.2,8,9,10,12,14,16,20],"n":[2.42,2.98,3.54,3.99,4.44,4.66,4.88,5.22,5.56,5.78,6.12,6.68,7.13,8.02,9.14,10.26,12.5,14.74,16.98,21.46],"bias":0,"passScreen":true,"slope":1.1199209306847273,"r2":0.9999997982881267,"passSlope":false,"passR2":true,"lowPct":-19.333333333333336,"highPct":7.299999999999995}
```

<a id="kiem-chung-f07"></a>

### Kiểm chứng F07

Toàn bộ nhật ký của một hồ sơ, theo thứ tự ghi. Các thao tác là tạo, sửa cặp số hai lần, đổi ngưỡng 3 → 30 → 3, đổi đơn vị, đổi số lô cũ hai lần, xác nhận độ bao phủ và chốt.

```jsonl
{"type":"Tạo phép so sánh hoá chất","detail":"Tạo \"Glucose\" · Lô GL-2 · Kho l2 · Hồ sơ xitouw2"}
{"type":"Sửa dữ liệu so sánh hoá chất","detail":"Cập nhật số liệu \"Glucose\""}
{"type":"Sửa dữ liệu so sánh hoá chất","detail":"Cập nhật số liệu \"Glucose\""}
{"type":"Sửa thông tin so sánh hoá chất","detail":"Cập nhật \"Glucose\""}
{"type":"Sửa thông tin so sánh hoá chất","detail":"Cập nhật \"Glucose\""}
{"type":"Sửa thông tin so sánh hoá chất","detail":"Cập nhật \"Glucose\""}
{"type":"Sửa thông tin so sánh hoá chất","detail":"Cập nhật \"Glucose\""}
{"type":"Sửa thông tin so sánh hoá chất","detail":"Cập nhật \"Glucose\""}
{"type":"Sửa thông tin so sánh hoá chất","detail":"Cập nhật \"Glucose\" · Xác nhận độ bao phủ mẫu cho lô GL-1/GL-2 · Phiên bản ffeb025a215ff2cdac56ffcf45337b96068a701128a16b6cdde106d2a31f0654"}
{"type":"Chốt so sánh hoá chất","detail":"Glucose · GL-1 → GL-2 · 2026-09-01 · xitouw2 · Đạt sàng lọc"}
```

<a id="kiem-chung-f08"></a>

### Kiểm chứng F08

Nhập kho hai phiếu cho cùng mặt hàng qua luồng ghi của thẻ Kho. Hai dòng sau dùng cặp `glu-012` và `GLU-012`.

```jsonl
{"name":"Nhập kho","lots":["GL-2","gl-2"]}
{"name":"Sổ sự kiện, ghi tay","ok":true}
{"name":"So sánh hoá chất","issue":"Số lô cũ và số lô mới phải khác nhau."}
```

<a id="kiem-chung-f09"></a>

### Kiểm chứng F09 và F10

Chạy trọn bước tạo bản sao lưu trên thư mục tạm, có xoá tệp. Các tệp của máy còn lại là tệp giả lập.

```jsonl
{"name":"F09","prefix":{"LAB_01":"qclab-tu-dong-LAB01-","LAB01":"qclab-tu-dong-LAB01-","MÁY-ĐO":"qclab-tu-dong-MAY-O-","MAY-O":"qclab-tu-dong-MAY-O-"}}
{"name":"F09, LAB01 sao lưu, giữ 7 bản","ok":true,"banLAB_01Con":false,"tongTep":7}
{"name":"F10, LAB sao lưu","ok":true,"partialLAB-1Con":false,"banHoanTatLAB-1Con":true}
```

<a id="doi-chieu-chi-tiet"></a>

## 129 phép đối chiếu độc lập

Các phép đối chiếu dưới đây đều đạt. Đây là tập kiểm tra riêng, không bao gồm các tình huống bổ sung ở trên. `ok` là đạt, `warn` là cảnh báo, `rej` là loại. Với phép kiểm phát hiện luật, `true` nghĩa là luật được kích hoạt. Với phép kiểm Bias, `true` nghĩa là đạt sàng lọc. Số thập phân giữ dấu chấm theo đầu ra của chương trình.

| STT | Phép kiểm | Điều kiện | Kỳ vọng | Thực tế | Dung sai tuyệt đối |
|---:|---|---|---:|---:|---:|
| 1 | Z | Mean 5, SD 0.2, Z mục tiêu -3.1 | -3.1 | -3.1 | 1e-10 |
| 2 | 1-2s/1-3s | Mean 5, SD 0.2, Z mục tiêu -3.1 | rej | rej | — |
| 3 | Z | Mean 5, SD 0.2, Z mục tiêu -3 | -3 | -3 | 1e-10 |
| 4 | 1-2s/1-3s | Mean 5, SD 0.2, Z mục tiêu -3 | warn | warn | — |
| 5 | Z | Mean 5, SD 0.2, Z mục tiêu -2.1 | -2.1 | -2.1 | 1e-10 |
| 6 | 1-2s/1-3s | Mean 5, SD 0.2, Z mục tiêu -2.1 | warn | warn | — |
| 7 | Z | Mean 5, SD 0.2, Z mục tiêu -2 | -2 | -2 | 1e-10 |
| 8 | 1-2s/1-3s | Mean 5, SD 0.2, Z mục tiêu -2 | ok | ok | — |
| 9 | Z | Mean 5, SD 0.2, Z mục tiêu 0 | 0 | 0 | 1e-10 |
| 10 | 1-2s/1-3s | Mean 5, SD 0.2, Z mục tiêu 0 | ok | ok | — |
| 11 | Z | Mean 5, SD 0.2, Z mục tiêu 2 | 2 | 2 | 1e-10 |
| 12 | 1-2s/1-3s | Mean 5, SD 0.2, Z mục tiêu 2 | ok | ok | — |
| 13 | Z | Mean 5, SD 0.2, Z mục tiêu 2.1 | 2.1 | 2.1 | 1e-10 |
| 14 | 1-2s/1-3s | Mean 5, SD 0.2, Z mục tiêu 2.1 | warn | warn | — |
| 15 | Z | Mean 5, SD 0.2, Z mục tiêu 3 | 3 | 3 | 1e-10 |
| 16 | 1-2s/1-3s | Mean 5, SD 0.2, Z mục tiêu 3 | warn | warn | — |
| 17 | Z | Mean 5, SD 0.2, Z mục tiêu 3.1 | 3.1 | 3.1 | 1e-10 |
| 18 | 1-2s/1-3s | Mean 5, SD 0.2, Z mục tiêu 3.1 | rej | rej | — |
| 19 | 2-2s | 1 điểm, Z = 2.2 | false | false | — |
| 20 | 2-2s | 2 điểm, Z = 2.2 | true | true | — |
| 21 | 2-2s | 3 điểm, Z = 2.2 | true | true | — |
| 22 | 2-2s | 1 điểm, Z = -2.2 | false | false | — |
| 23 | 2-2s | 2 điểm, Z = -2.2 | true | true | — |
| 24 | 2-2s | 3 điểm, Z = -2.2 | true | true | — |
| 25 | 3-1s | 2 điểm, Z = 1.1 | false | false | — |
| 26 | 3-1s | 3 điểm, Z = 1.1 | true | true | — |
| 27 | 3-1s | 4 điểm, Z = 1.1 | true | true | — |
| 28 | 3-1s | 2 điểm, Z = -1.1 | false | false | — |
| 29 | 3-1s | 3 điểm, Z = -1.1 | true | true | — |
| 30 | 3-1s | 4 điểm, Z = -1.1 | true | true | — |
| 31 | 4-1s | 3 điểm, Z = 1.1 | false | false | — |
| 32 | 4-1s | 4 điểm, Z = 1.1 | true | true | — |
| 33 | 4-1s | 5 điểm, Z = 1.1 | true | true | — |
| 34 | 4-1s | 3 điểm, Z = -1.1 | false | false | — |
| 35 | 4-1s | 4 điểm, Z = -1.1 | true | true | — |
| 36 | 4-1s | 5 điểm, Z = -1.1 | true | true | — |
| 37 | 6x | 5 điểm, Z = 1.1 | false | false | — |
| 38 | 6x | 6 điểm, Z = 1.1 | true | true | — |
| 39 | 6x | 7 điểm, Z = 1.1 | true | true | — |
| 40 | 6x | 5 điểm, Z = -1.1 | false | false | — |
| 41 | 6x | 6 điểm, Z = -1.1 | true | true | — |
| 42 | 6x | 7 điểm, Z = -1.1 | true | true | — |
| 43 | 8x | 7 điểm, Z = 1.1 | false | false | — |
| 44 | 8x | 8 điểm, Z = 1.1 | true | true | — |
| 45 | 8x | 9 điểm, Z = 1.1 | true | true | — |
| 46 | 8x | 7 điểm, Z = -1.1 | false | false | — |
| 47 | 8x | 8 điểm, Z = -1.1 | true | true | — |
| 48 | 8x | 9 điểm, Z = -1.1 | true | true | — |
| 49 | 9x | 8 điểm, Z = 1.1 | false | false | — |
| 50 | 9x | 9 điểm, Z = 1.1 | true | true | — |
| 51 | 9x | 10 điểm, Z = 1.1 | true | true | — |
| 52 | 9x | 8 điểm, Z = -1.1 | false | false | — |
| 53 | 9x | 9 điểm, Z = -1.1 | true | true | — |
| 54 | 9x | 10 điểm, Z = -1.1 | true | true | — |
| 55 | 10x | 9 điểm, Z = 1.1 | false | false | — |
| 56 | 10x | 10 điểm, Z = 1.1 | true | true | — |
| 57 | 10x | 11 điểm, Z = 1.1 | true | true | — |
| 58 | 10x | 9 điểm, Z = -1.1 | false | false | — |
| 59 | 10x | 10 điểm, Z = -1.1 | true | true | — |
| 60 | 10x | 11 điểm, Z = -1.1 | true | true | — |
| 61 | 12x | 11 điểm, Z = 1.1 | false | false | — |
| 62 | 12x | 12 điểm, Z = 1.1 | true | true | — |
| 63 | 12x | 13 điểm, Z = 1.1 | true | true | — |
| 64 | 12x | 11 điểm, Z = -1.1 | false | false | — |
| 65 | 12x | 12 điểm, Z = -1.1 | true | true | — |
| 66 | 12x | 13 điểm, Z = -1.1 | true | true | — |
| 67 | 7T | 6 điểm, tăng 0.1 SD mỗi bước từ 0 | false | false | — |
| 68 | 7T | 7 điểm, tăng 0.1 SD mỗi bước từ 0 | true | true | — |
| 69 | 7T | 8 điểm, tăng 0.1 SD mỗi bước từ 0 | true | true | — |
| 70 | 7T | 6 điểm, giảm 0.1 SD mỗi bước từ 0 | false | false | — |
| 71 | 7T | 7 điểm, giảm 0.1 SD mỗi bước từ 0 | true | true | — |
| 72 | 7T | 8 điểm, giảm 0.1 SD mỗi bước từ 0 | true | true | — |
| 73 | 2of3-2s | 2 điểm, Z = 2.2 | false | false | — |
| 74 | 2of3-2s | 3 điểm, Z = 2.2 | true | true | — |
| 75 | 2of3-2s | 4 điểm, Z = 2.2 | true | true | — |
| 76 | 2of3-2s | 2 điểm, Z = -2.2 | false | false | — |
| 77 | 2of3-2s | 3 điểm, Z = -2.2 | true | true | — |
| 78 | 2of3-2s | 4 điểm, Z = -2.2 | true | true | — |
| 79 | R4s | +2.3 và −2.2 SD, cùng lần chạy | 2 | 2 | 1e-10 |
| 80 | R4s | +2.3 và −2.2 SD, khác lần chạy | 0 | 0 | 1e-10 |
| 81 | C+ | k=0.5, h=4, bước 1, Z=1.5 | 1 | 1 | 1e-10 |
| 82 | C- | k=0.5, h=4, bước 1, Z=1.5 | 0 | 0 | 1e-10 |
| 83 | C+ | k=0.5, h=4, bước 2, Z=2 | 2.5 | 2.5 | 1e-10 |
| 84 | C- | k=0.5, h=4, bước 2, Z=2 | 0 | 0 | 1e-10 |
| 85 | C+ | k=0.5, h=4, bước 3, Z=-1 | 1 | 1 | 1e-10 |
| 86 | C- | k=0.5, h=4, bước 3, Z=-1 | -0.5 | -0.5 | 1e-10 |
| 87 | C+ | k=0.5, h=4, bước 4, Z=-2 | 0 | 0 | 1e-10 |
| 88 | C- | k=0.5, h=4, bước 4, Z=-2 | -2 | -2 | 1e-10 |
| 89 | C+ | k=0.5, h=4, bước 5, Z=-2 | 0 | 0 | 1e-10 |
| 90 | C- | k=0.5, h=4, bước 5, Z=-2 | -3.5 | -3.5 | 1e-10 |
| 91 | C+ | k=0.5, h=4, bước 6, Z=-2 | 0 | 0 | 1e-10 |
| 92 | C- | k=0.5, h=4, bước 6, Z=-2 | -5 | -5 | 1e-10 |
| 93 | C+ | k=0.5, h=4, bước 7, Z=0 | 0 | 0 | 1e-10 |
| 94 | C- | k=0.5, h=4, bước 7, Z=0 | -4.5 | -4.5 | 1e-10 |
| 95 | C+ | k=0.5, h=4, bước 8, Z=1.7 | 1.2 | 1.2 | 1e-10 |
| 96 | C- | k=0.5, h=4, bước 8, Z=1.7 | -2.3 | -2.3 | 1e-10 |
| 97 | C+ | k=0.5, h=4, bước 9, Z=1.7 | 2.4 | 2.4 | 1e-10 |
| 98 | C- | k=0.5, h=4, bước 9, Z=1.7 | -0.09999999999999987 | -0.09999999999999964 | 1e-10 |
| 99 | C+ | k=0.5, h=4, bước 10, Z=1.7 | 3.5999999999999996 | 3.5999999999999996 | 1e-10 |
| 100 | C- | k=0.5, h=4, bước 10, Z=1.7 | 0 | 0 | 1e-10 |
| 101 | C+ | k=0.5, h=4, bước 11, Z=1.7 | 4.8 | 4.8 | 1e-10 |
| 102 | C- | k=0.5, h=4, bước 11, Z=1.7 | 0 | 0 | 1e-10 |
| 103 | Mean | 98, 100, 102 | 100 | 100 | 1e-10 |
| 104 | SD | 98, 100, 102 | 2 | 2 | 1e-10 |
| 105 | CV | 98, 100, 102 | 2 | 2 | 1e-10 |
| 106 | EQA | Z = 2 | ok | ok | — |
| 107 | EQA | Z = -2 | ok | ok | — |
| 108 | EQA | Z = 2.01 | warn | warn | — |
| 109 | EQA | Z = -2.99 | warn | warn | — |
| 110 | EQA | Z = 3 | rej | rej | — |
| 111 | EQA | Z = -3 | rej | rej | — |
| 112 | Sigma | TEa 10%, CV 2%, Bias -2% | 4 | 4 | 1e-10 |
| 113 | QGI | TEa 10%, CV 2%, Bias -2% | 0.6666666666666666 | 0.6666666666666666 | 1e-10 |
| 114 | Sigma | TEa 10%, CV 2%, Bias +2% | 4 | 4 | 1e-10 |
| 115 | QGI | TEa 10%, CV 2%, Bias +2% | 0.6666666666666666 | 0.6666666666666666 | 1e-10 |
| 116 | DPMO | 4σ, dịch 1.5σ | 6209.6653 | 6209.680111437965 | 0.1 |
| 117 | RMS | −2% và +2% | 2 | 2 | 1e-10 |
| 118 | U | CV 2, Bias 1, uCref 0.5, uCal 1 | 5 | 5 | 1e-10 |
| 119 | Thiếu uCref | CV 2, Bias 1, uCal 1, TEa 10 | null | null | — |
| 120 | t | 19 bậc tự do, α = 0.05, hai phía | 2.093024054 | 2.093024054408078 | 1e-7 |
| 121 | p | 19 bậc tự do, t = 2.093024054 | 0.05 | 0.050000000040357484 | 1e-7 |
| 122 | OLS a | x từ 1 đến 5, y = 2x + 1 | 1 | 1 | 1e-10 |
| 123 | OLS b | x từ 1 đến 5, y = 2x + 1 | 2 | 2 | 1e-10 |
| 124 | R² | x từ 1 đến 5, y = 2x + 1 | 1 | 1 | 1e-10 |
| 125 | PB | x từ 1 đến 5, y = 2x + 1 | 2 | 2 | 1e-10 |
| 126 | Bias | 20 cặp, ngưỡng 3%, lệch 2.9999% | true | true | — |
| 127 | Bias | 20 cặp, ngưỡng 3%, lệch 3% | false | false | — |
| 128 | Bias | 20 cặp, ngưỡng 3%, lệch 3.0001% | false | false | — |
| 129 | Sai số tổng khi có sự cố | Bias nền 1, sự cố 4, SD 2, độ phân tán 3 | 8.95 | 8.95 | 1e-10 |
