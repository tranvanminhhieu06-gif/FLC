---
version: 1
slug: "public-css-flc-css"
primary_target: "public/css/flc.css"
related_targets: ["views/partials/head.ejs"]
---

# FLC — toàn bộ giao diện web (public + 3 cổng)

Scope: mọi view EJS dùng chung `public/css/flc.css`. Mode: Operate (cổng Customer/Freelancer/Admin, đăng nhập, đăng ký); trang chủ là Persuade nhưng dùng chung hệ thống.
User pinned: iOS 26 Liquid Glass; giữ emerald + amber; font hệ thống; dark mode theo hệ thống (2026-11-25). Thay cho cam kết "giữ giao diện phẳng" ngày 2026-10-29.

## Direction contract

THESIS: Hai tầng như iOS 26 — nội dung nằm trên tấm grouped đặc, còn điều hướng và điều khiển là lớp kính lỏng nổi phía trên. Từ chối kiểu "glassmorphism khắp nơi" phủ kính lên cả bảng số liệu.
OWN-WORLD: Nền systemGrouped (#f2f2f7 / đen) có quầng emerald + amber rất nhạt cố định phía trên để kính bắt màu. Kính: trắng 55–62%, blur 28px saturate 180%, viền sáng, highlight cạnh trên. Tấm nội dung trắng / #1c1c1e bo 22–26px, không viền. Nút dạng capsule, primary emerald, nổi bật amber. Ô nhập kiểu filled, không viền. Font hệ thống, tiêu đề lớn 34px kiểu Large Title.
STORY: Người dùng thấy ngay mình đang ở đâu (thanh kính), đọc tiền và trạng thái trên tấm đặc rõ ràng, bấm nút có phản hồi nhún như iOS.
FIRST VIEWPORT: Cổng làm việc: sidebar kính nổi bên trái cách mép 12px, topbar capsule kính nổi phía trên, Large Title + nội dung grouped bên dưới. Trang công khai: header capsule kính nổi giữa, hero chữ lớn + Ti bên phải.
FORM: Ngôn ngữ giao diện iOS 26 Liquid Glass (user pinned). Signature move: thanh kính thu gọn khi cuộn (header/topbar co lại thành capsule nhỏ hơn, như tab bar iOS 26 minimize), cộng phản hồi nhấn nhún của nút. seed: none (direction pinned by user — iOS 26; roll skipped per "a user- or brief-pinned direction beats the roll")
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
