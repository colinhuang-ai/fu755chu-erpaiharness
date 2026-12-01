# Prototype luồng bán buôn (SPEC-BH-10)

Màn hình cho luồng **báo giá → đơn hàng → lệnh xuất kho → giao hàng → hóa đơn → thu tiền**, dựng từ
[`specs/SPEC-BH-10-luong-ban-buon.html`](../specs/SPEC-BH-10-luong-ban-buon.html). Dữ liệu mẫu, chưa có backend.

| Thư mục | Nội dung | Cổng |
|---|---|---|
| `shared/` | Kiểu dữ liệu, quy tắc nghiệp vụ, lệnh chuyển trạng thái, dữ liệu mẫu (TypeScript thuần, không phụ thuộc UI) | – |
| `driver/` | App tài xế (PWA kiểu iOS) – SCR-09 | 5180 |
| `backoffice/` | Web nội bộ theo vai trò – SCR-01…08, 10…14 | 5181 |
| `office/` | Văn phòng agent (pixel): giao việc cho agent Claude Code theo phòng ban, người duyệt cuối, cấu hình model từng agent | 5182 |

## Chạy

```bash
cd prototype/driver     && npm install && npm run dev   # http://localhost:5180/driver/
cd prototype/backoffice && npm install && npm run dev   # http://localhost:5181
```

Mở app tài xế qua **http://localhost:5181/driver/** (backoffice proxy sang cổng 5180). Hai app khi đó chung origin nên
dùng chung dữ liệu: điều độ gán chuyến ở backoffice → tài xế thấy lệnh mới ngay; tài xế ký PGN → hóa đơn nháp hiện ở
màn hình kế toán. Mở trực tiếp cổng 5180 vẫn chạy được nhưng dữ liệu tách riêng.

`npm run build` = typecheck (strict) + build production.

### Văn phòng agent (`office/`)

```bash
cd prototype/office && npm install && npm run dev   # http://localhost:5182/office/
```

Sơ đồ pixel 8 phòng (Ban Giám đốc, Kinh doanh, Kế toán, Nhân sự, Điều độ, Pantry, Kho, Bãi xe) với 15 agent, mỗi agent là
một phiên Claude Code (mô phỏng). Việc ban đầu lấy từ dữ liệu ERP mẫu (báo giá nháp, yêu cầu duyệt, LXK, HĐ nháp, sao kê,
chứng chỉ tài xế sắp hết hạn…). Agent làm xong thì việc dừng ở **Chờ bạn duyệt**; bạn duyệt thì việc kế tiếp trong chuỗi
báo giá → đơn → duyệt (TP KD/GĐ) → LXK → xuất kho → giao → hóa đơn → thu tiền được tạo và agent mang hồ sơ sang người
làm bước sau; trả lại kèm góp ý thì agent làm lại. Bấm chip model của agent để chọn model (Haiku/Sonnet/Opus 5.5, Fable
5.2), effort, quyền, công cụ MCP, chỉ dẫn vai trò – kèm lệnh `claude -p` tương ứng. Model ảnh hưởng tốc độ và chi phí ước
tính trong mô phỏng. Chưa có runner thật gọi Claude Code.

## Ngày giả lập

Thứ Năm **26/11/2026**, bắt đầu **09:20**, đồng hồ chạy theo thời gian thực và nhớ qua các lần tải lại. Đây là ngày điều
hành giá: kỳ **KG-2611-04** có hiệu lực lúc **15:00**. Menu **Mô phỏng** (thanh trên backoffice) để tua giờ, tua đến 15:00
(báo giá hết hiệu lực, đơn tính lại giá – GIA-R5), đồng bộ sao kê, đặt lại dữ liệu.

Đổi người dùng ở góc phải trên để xem theo vai trò (menu và quyền theo mục 14 của spec).

## Bản đồ màn hình

| Mã | Màn hình | Đường dẫn | Vai trò demo |
|---|---|---|---|
| SCR-01 | Báo giá & đơn của tôi | `/sales` | Nguyễn Văn An (NV KD) |
| SCR-02 | Tạo báo giá nhanh / chi tiết báo giá | `/quotes/new`, `/quotes/:id` | NV KD |
| SCR-03 | Tạo đơn 3 bước | `/orders/new` | NV KD |
| SCR-04 | Chi tiết đơn – dòng thời gian | `/orders/:id` | mọi vai trò |
| SCR-05 | Hộp duyệt | `/approvals` | Lê Minh Khoa (TP KD), Phạm Quốc Hùng (GĐ) |
| SCR-06 | Bảng điều độ | `/dispatch` | Võ Thanh Tâm (Điều độ) |
| SCR-07 | Theo dõi chuyến | `/tracking` | Điều độ, GĐ |
| SCR-08 | Xuất kho | `/warehouse` | Đỗ Văn Lực (Thủ kho Nhà Bè) |
| SCR-09 | Lệnh của tôi / giao hàng | app tài xế | Nguyễn Văn Hải (TX-0127) |
| SCR-10 | Biên bản hao hụt / khiếu nại | `/claims` | Thủ kho, NV KD, Điều độ |
| SCR-11 | Hóa đơn chờ phát hành | `/invoices` | Hoàng Thu Hà (KT bán hàng) |
| SCR-12 | Khớp sao kê, phiếu thu | `/bank` | Ngô Thị Lan (KT công nợ), Lý Thanh Nga (Thủ quỹ) |
| SCR-13 | Công nợ khách | `/debts` | NV KD, KT, GĐ |
| SCR-14 | Pipeline đơn hàng | `/pipeline` | TP KD, GĐ |
| Mục 12 | Bút toán tự động | `/journal` | Kế toán trưởng |

## Kịch bản có sẵn trong dữ liệu mẫu

| Tiêu chí | Ở đâu |
|---|---|
| AC-01 duyệt tự động | Tạo đơn mới cho Hòa Bình Đông hoặc Thép Việt Long |
| AC-02 vượt hạn mức ~5% → TP KD | DH-2611-00120 (Minh Phát) trong Hộp duyệt |
| AC-03 vượt hạn mức + quá hạn 20 ngày → một yêu cầu, cấp cuối GĐ | DH-2611-00119 (Phú Lợi) |
| AC-04 TP KD tự lập đơn vượt hạn mức → lên thẳng GĐ | Đăng nhập TP KD, tạo đơn cho Minh Phát |
| AC-05/06 đổi kỳ giá 15:00 | Mô phỏng → Tua đến 15:00 |
| AC-07 kho không đủ tồn | DH-2611-00121: 30.000 L DO, KHO1 chỉ còn khả dụng 18.000 |
| AC-08 chứng chỉ tài xế hết hạn | Gán TX-0145 Trần Quốc Bảo ở Bảng điều độ |
| AC-09 vượt dung tích ngăn | Xếp hơn 7.000 L vào ngăn 1 |
| AC-10 mất mạng khi giao | App tài xế → bật "Giả lập mất mạng" → giao CX-2611-00076 |
| AC-11 hao hụt vượt định mức | Biên bản BBHH-2611-00012 (PGN-2611-00447) |
| AC-12 khách khiếu nại số lượng | PGN-2611-00446 (Phú Lợi) – HĐ bị chặn đến khi chốt số |
| AC-14 tự khớp theo số HĐ | Sao kê "TT HD 0001234 MINH PHAT" |
| AC-15 gợi ý FIFO | Sao kê 500 tr của Hòa Bình Đông, 3 HĐ mở |
| HM-R3/HM-R5 trả trước | Sao Nam chuyển tiền DH-2611-00122 → LXK-KHO1-2611-00452 được giải phóng, khách nhận tại kho |
| E09 hóa đơn lỗi | HĐ của DH-2611-00113 (ERR_MST_20) |

Các con số đề xuất trong spec (dung sai ±2%, CK NV 150 / TP 300 đ/lít, ngưỡng 10% và 15 ngày, bán kính 300 m…) nằm ở
`shared/src/rules.ts` → `PARAMS`.
