---
name: mtgeco
description: Nền tảng kết nối doanh nghiệp với freelancer đã kiểm định, giao diện iOS 26 Liquid Glass (emerald + amber, font hệ thống, dark mode theo hệ điều hành).
colors:
  emerald-primary: "#047857"
  emerald-primary-deep: "#065f46"
  emerald-600: "#059669"
  emerald-500: "#10b981"
  emerald-200: "#a7f3d0"
  emerald-100: "#d1fae5"
  emerald-50: "#ecfdf5"
  emerald-link-dark: "#34d399"
  amber-highlight: "#f59e0b"
  amber-100: "#fef3c7"
  amber-700: "#b45309"
  amber-ink: "#1a1206"
  grouped-bg: "#f2f2f7"
  sheet: "#ffffff"
  sheet-tinted: "#f7f7fa"
  fill: "rgb(118 118 128 / .12)"
  fill-hover: "rgb(118 118 128 / .18)"
  text: "#000000"
  text-muted: "#5f5f66"
  separator: "rgb(60 60 67 / .14)"
  separator-strong: "rgb(60 60 67 / .26)"
  ring: "rgb(16 185 129 / .55)"
  segment-on: "#ffffff"
  glass: "rgb(255 255 255 / .6)"
  glass-strong: "rgb(255 255 255 / .78)"
  glass-edge: "rgb(255 255 255 / .75)"
  grouped-bg-dark: "#000000"
  sheet-dark: "#1c1c1e"
  sheet-2-dark: "#2c2c2e"
  text-muted-dark: "#aeaeb2"
  segment-on-dark: "#636366"
  glass-dark: "rgb(36 36 40 / .55)"
  danger: "#d70015"
  info-bg: "#e3f1ff"
  info-fg: "#0058b8"
  success-bg: "#dcfce7"
  success-fg: "#166534"
  warn-bg: "#fff3d6"
  warn-fg: "#8a4b00"
  danger-bg: "#ffe5e3"
  danger-fg: "#a50f0a"
  violet-bg: "#f1e8ff"
  violet-fg: "#6223b8"
  neutral-fg: "#3a3a3c"
  chart-revenue: "#047857"
  chart-collected: "#d97706"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, SF Pro Display, Segoe UI Variable Text, Segoe UI, system-ui, Roboto, Helvetica Neue, sans-serif"
    fontSize: "clamp(2.25rem, 5vw, 3.25rem)"
    fontWeight: 800
    lineHeight: 1.06
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, SF Pro Display, Segoe UI Variable Text, Segoe UI, system-ui, Roboto, Helvetica Neue, sans-serif"
    fontSize: "2.125rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.022em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, SF Pro Display, Segoe UI Variable Text, Segoe UI, system-ui, Roboto, Helvetica Neue, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.016em"
  title-sm:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, SF Pro Display, Segoe UI Variable Text, Segoe UI, system-ui, Roboto, Helvetica Neue, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  stat:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, SF Pro Display, Segoe UI Variable Text, Segoe UI, system-ui, Roboto, Helvetica Neue, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
    fontFeature: "tnum"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, SF Pro Display, Segoe UI Variable Text, Segoe UI, system-ui, Roboto, Helvetica Neue, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, SF Pro Display, Segoe UI Variable Text, Segoe UI, system-ui, Roboto, Helvetica Neue, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.5
  caption:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, SF Pro Display, Segoe UI Variable Text, Segoe UI, system-ui, Roboto, Helvetica Neue, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.5
  mono:
    fontFamily: "ui-monospace, SF Mono, Cascadia Code, Consolas, monospace"
    fontSize: "0.9em"
rounded:
  sm: "8px"
  md: "12px"
  lg: "22px"
  xl: "28px"
  pill: "999px"
spacing:
  sp-1: "4px"
  sp-2: "8px"
  sp-3: "12px"
  sp-4: "16px"
  sp-5: "20px"
  sp-6: "24px"
  sp-8: "32px"
  sp-10: "40px"
  sp-12: "48px"
  sp-16: "64px"
components:
  button-primary:
    backgroundColor: "{colors.emerald-primary}"
    textColor: "{colors.sheet}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.emerald-primary-deep}"
  button-accent:
    backgroundColor: "{colors.amber-highlight}"
    textColor: "{colors.amber-ink}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "44px"
  button-secondary-glass:
    backgroundColor: "{colors.glass}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "44px"
  button-secondary-on-sheet:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "44px"
  button-ghost:
    textColor: "{colors.emerald-primary}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "44px"
  button-ghost-hover:
    backgroundColor: "{colors.fill}"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.sheet}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "44px"
  button-sm:
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "34px"
  input:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
    height: "44px"
  input-focus:
    backgroundColor: "{colors.sheet}"
  card:
    backgroundColor: "{colors.sheet}"
    rounded: "{rounded.lg}"
    padding: "20px"
  stat:
    backgroundColor: "{colors.sheet}"
    rounded: "{rounded.lg}"
    padding: "16px 20px"
  auth-card:
    backgroundColor: "{colors.sheet}"
    rounded: "{rounded.xl}"
    padding: "32px"
  tabs:
    backgroundColor: "{colors.glass}"
    rounded: "{rounded.pill}"
    padding: "4px"
  tab-active:
    backgroundColor: "{colors.segment-on}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    padding: "7px 16px"
  nav-item:
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
    height: "40px"
  nav-item-active:
    backgroundColor: "{colors.emerald-primary}"
    textColor: "{colors.sheet}"
  check-chip:
    backgroundColor: "{colors.fill}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "40px"
  check-chip-checked:
    backgroundColor: "{colors.emerald-50}"
  badge-neutral:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.neutral-fg}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "2px 10px"
  badge-info:
    backgroundColor: "{colors.info-bg}"
    textColor: "{colors.info-fg}"
  badge-success:
    backgroundColor: "{colors.success-bg}"
    textColor: "{colors.success-fg}"
  badge-warn:
    backgroundColor: "{colors.warn-bg}"
    textColor: "{colors.warn-fg}"
  badge-danger:
    backgroundColor: "{colors.danger-bg}"
    textColor: "{colors.danger-fg}"
  badge-violet:
    backgroundColor: "{colors.violet-bg}"
    textColor: "{colors.violet-fg}"
  badge-brand:
    backgroundColor: "{colors.emerald-100}"
    textColor: "{colors.emerald-primary-deep}"
  grouped-list:
    backgroundColor: "{colors.sheet}"
    rounded: "{rounded.xl}"
    padding: "4px 0"
  grouped-row:
    padding: "16px 20px"
  alert-info:
    backgroundColor: "{colors.info-bg}"
    textColor: "{colors.info-fg}"
    rounded: "{rounded.md}"
    padding: "12px 16px"
---

# Design System: mtgeco

## Overview

**Creative North Star: "Kính trên giấy" (Glass over Paper)**

mtgeco nói ngôn ngữ iOS 26 Liquid Glass, nhưng chia vai rõ ràng thành hai tầng. Tầng dưới là **giấy**: nội dung, tiền, trạng thái, bảng số liệu nằm trên các tấm grouped đặc (trắng ở chế độ sáng, #1c1c1e ở chế độ tối), bo tròn rộng, không viền, đọc rõ tuyệt đối. Tầng trên là **kính**: header, sidebar, topbar, thanh tab và nút phụ đang nổi là lớp kính lỏng mờ nhòe, viền sáng, highlight cạnh trên, nổi lơ lửng cách mép màn hình. Người dùng luôn biết mình đang ở đâu nhờ lớp kính, và đọc dữ liệu trên tấm giấy mà không bị kính làm nhòe.

Phía sau mọi thứ là nền systemGrouped (#f2f2f7 / đen) với hai quầng màu cố định rất nhạt (emerald góc trái trên, amber góc phải trên) để kính có màu mà khúc xạ. Màu thương hiệu tiết chế: emerald là tint chính (điều hướng đang chọn, nút chính, liên kết, biểu tượng), amber dành cho một hành động nổi bật và các điểm "đang diễn ra". Font hệ thống (SF Pro trên Apple, Segoe UI trên Windows) giữ cảm giác ứng dụng bản địa; tiêu đề trang là Large Title 34px.

Chuyển động có hai giọng: lò xo vượt nhẹ cho phản hồi nhấn và linh vật Ti, đường cong êm không vượt cho tấm và thanh. Động tác đặc trưng: thanh kính thu gọn khi cuộn quá 24px, giống tab bar iOS 26 thu nhỏ. Hệ thống từ chối kiểu "glassmorphism khắp nơi" phủ kính lên bảng số liệu. Đây là phiên bản thay thế hệ thống phẳng v0.1 trong `docs/DESIGN_SYSTEM.md`; các quy tắc "không blur" và font Be Vietnam Pro ở đó không còn hiệu lực.

**Key Characteristics:**
- Hai tầng: tấm nội dung đặc bên dưới, kính điều hướng nổi bên trên.
- Kính nổi cách mép (12px trên desktop, 8px trên mobile), bo tròn lớn hoặc capsule.
- Nút capsule, ô nhập kiểu filled không viền, tab dạng segmented control.
- Emerald là tint, amber là điểm nhấn hiếm; trạng thái luôn có chữ kèm màu.
- Font hệ thống, chữ số đều (tabular) cho mọi con số tiền và thống kê.
- Dark mode theo hệ điều hành, mọi màu đi qua token.

## Colors

Bảng màu xám iOS trung tính làm nền, một tint emerald có kỷ luật, một điểm amber ấm, và bộ màu trạng thái dịu dạng nền-nhạt/chữ-đậm.

### Primary
- **Emerald Tint** (`emerald-primary`): nút chính, mục điều hướng đang chọn (nền đặc, chữ trắng), biểu tượng trong sidebar, liên kết, con trỏ nhập. Tương phản 5.5:1 trên trắng. Ở dark mode nút giữ nguyên emerald đặc; liên kết chuyển sang `emerald-link-dark` để đọc được trên nền đen.
- **Emerald Deep** (`emerald-primary-deep`): trạng thái hover của nút chính; chữ trên nền tint emerald (badge brand, ô hạng 2–3). Ở dark mode chuyển thành #6ee7b7 để làm chữ trên nền tint.
- **Emerald 500 / 600** (`emerald-500`, `emerald-600`): viền ô nhập khi focus, chip đã chọn, thanh tiến trình, bước đã xong, chấm timeline; 600 làm nền ô icon (icon-box).
- **Emerald Wash** (`emerald-50`, `emerald-100`): nền dòng "của tôi" (feed, xếp hạng, tin nhắn của mình), chip đã chọn, avatar chữ cái. Ở dark mode là emerald trong suốt 12% / 20%.

### Secondary
- **Amber Highlight** (`amber-highlight`): nút nổi bật (`btn-accent`, chữ `amber-ink` #1a1206), số đếm trên mục điều hướng, bước hiện tại của stepper. Mỗi màn hình tối đa một nút amber.
- **Amber 100 / 700** (`amber-100`, `amber-700`): huy chương hạng 1 trong bảng xếp hạng; chữ bước hiện tại. Dark mode: amber 20% / #fbbf24.

### Neutral
- **Grouped Background** (`grouped-bg` / `grouped-bg-dark`): nền trang, mang hai quầng ambient (`rgb(16 185 129 / .20)` và `rgb(245 158 11 / .14)`) gắn cố định.
- **Sheet** (`sheet` / `sheet-dark`): mọi tấm nội dung (card, stat, disclose, grouped-list, bong bóng thoại Ti). `sheet-tinted` dùng cho tấm lồng trong tấm (form thanh toán bên trong trang Order).
- **Fill** (`fill`, `fill-hover`): nền ô nhập, chip, nút phụ khi nằm trên tấm, hover hàng bảng, ô hạng thường. Dark mode: 24% / 32%.
- **Text / Muted** (`text`, `text-muted` 6.3:1; dark `text-muted-dark`): chữ chính và chữ phụ, nhãn, chú thích.
- **Separator** (`separator`, `separator-strong`): đường kẻ mảnh của bảng, feed, grouped row, baseline biểu đồ.
- **Segment On** (`segment-on` / `segment-on-dark`): phân đoạn đang chọn trong thanh tab.

### Status
Bộ trạng thái theo `src/lib/labels.js` (mỗi trạng thái Order mang một `tone`): `neutral` (Bản nháp, Đã đóng), `info` (Chờ tiếp nhận, Tư vấn, Báo giá), `brand` (Ký hợp đồng, Đã cọc, Đang triển khai, Nghiệm thu), `warn` (Chờ cọc, Chờ duyệt ghép, Đang kiểm duyệt, Chờ thanh toán), `violet` (Đang ghép, Demo, Preview, Đối soát), `success` (Hoàn tất), `danger` (Từ chối, Hủy). Mỗi tone là cặp nền nhạt + chữ đậm; dark mode chuyển sang nền màu iOS trong suốt ~20% với chữ sáng. `danger` (#d70015) là màu đặc của nút xóa.

Biểu đồ: `chart-revenue` (doanh thu thuần) và `chart-collected` (thực thu) đã kiểm phân biệt mù màu; chuỗi tuần tự chờ duyệt → đã duyệt → đã chi là #34d399 → #059669 → #065f46. Dark mode làm sáng từng bước.

### Named Rules
**The One Tint Rule.** Emerald là màu tương tác duy nhất: nút chính, mục đang chọn, liên kết, focus. Không thêm tint thứ hai cho hành động.

**The Rare Amber Rule.** Amber chỉ đánh dấu "điều quan trọng nhất ngay bây giờ": một nút nổi bật mỗi màn hình, số việc chờ, bước hiện tại. Không dùng amber để trang trí.

**The Words-Not-Just-Color Rule.** Trạng thái luôn hiển thị nhãn chữ trong badge (có chấm màu đứng trước); màu chỉ củng cố, không thay thế chữ. Số đếm trong tab không phải trạng thái nên bỏ chấm.

## Typography

**Display Font:** font hệ thống (SF Pro Display / Segoe UI Variable, dự phòng system-ui, Roboto, Helvetica Neue)
**Body Font:** font hệ thống (SF Pro Text / Segoe UI)
**Label/Mono Font:** ui-monospace (SF Mono, Cascadia Code, Consolas) cho mã Order và giá trị kỹ thuật

**Character:** Không có font thương hiệu riêng: giao diện mượn chính giọng của hệ điều hành để trông như ứng dụng bản địa, hỗ trợ trọn bộ dấu tiếng Việt, và không phải tải font (phù hợp CSP chặt). Cá tính đến từ trọng lượng đậm và tracking âm ở cỡ lớn.

### Hierarchy
- **Display** (800, clamp(2.25rem, 5vw, 3.25rem), 1.06, tracking −0.035em): chỉ dùng cho tiêu đề hero trang chủ, tối đa 16ch.
- **Headline / Large Title** (700, 2.125rem, 1.2, −0.022em): h1 của mọi trang làm việc, đầu `page-head`.
- **Title** (700, 1.375rem, −0.016em): h2, tiêu đề card; logo dùng cùng cỡ với tracking −0.025em.
- **Title Small** (700, 1.125rem, −0.01em): h3; trong grouped row hạ về 1rem.
- **Stat** (700, 1.75rem, 1.15, −0.02em, tabular-nums): con số chính của ô thống kê.
- **Body** (400, 1rem, 1.5): đoạn văn, ô nhập (luôn 1rem để iOS không phóng to). Đoạn mô tả giới hạn 54–72ch.
- **Label** (600, 0.875rem): nhãn ô nhập, mục điều hướng (500), tab, nút nhỏ, summary của disclose. Nút thường 600 ở 0.9375rem.
- **Caption** (600, 0.75rem): tiêu đề cột bảng, nhãn nhóm điều hướng, nhãn ô thống kê, badge. Không viết hoa, không giãn chữ.

### Named Rules
**The Tabular Money Rule.** Mọi con số tiền, thống kê, xếp hạng và số đếm dùng `font-variant-numeric: tabular-nums` và căn phải trong bảng.

**The Sentence-Case Label Rule.** Nhãn nhỏ viết thường theo câu, không uppercase, không letter-spacing dương; phân cấp bằng cỡ và trọng lượng, không bằng kiểu chữ trang trí.

## Layout

Lưới 4px (`sp-1` … `sp-16`). Nhịp dọc mặc định giữa các khối là 16px (`stack`), lưới card cách nhau 16px, cột chính/phụ cách nhau 24px.

- **Cổng làm việc (app shell):** lưới hai cột, sidebar 264px + nội dung. Sidebar là tấm kính dính, cách mép 12px, cao bằng viewport trừ 24px. Topbar là capsule kính dính phía trên, cách 12px, cao 56px. Vùng nội dung đệm 32px, tối đa 1280px, đệm đáy chừa chỗ cho Ti (kích thước Ti + 48px).
- **Trang công khai:** header capsule kính dính giữa, container tối đa 1200px, đệm ngang 16px. Hero đệm 64px trên / 48px dưới, lưới chữ + Ti bên phải; dưới 760px Ti lên trên, 180px, căn giữa. Khu đăng nhập là tấm 460px (bản rộng 820px) căn giữa màn hình.
- **Lưới tự co:** `grid-2/3/4` với cột tối thiểu 280 / 220 / 160px; `split` 2fr/1fr gộp thành một cột dưới 900px; form-grid cột tối thiểu 240px.
- **Thu gọn khi cuộn (động tác đặc trưng):** khi cuộn quá 24px, header công khai co về tối đa 760px và cao 52px; topbar (desktop ≥861px) cao 46px, trượt về bên phải còn tối đa 460px và ẩn dòng chữ phụ. Chuyển tiếp 480ms `cubic-bezier(.16, 1, .3, 1)`.
- **Mobile (≤860px):** một cột. Sidebar thành tấm kính toàn chiều cao, nền kính đậm (`glass-strong`), rộng min(84vw, 300px), cách mép 8px, trượt vào 380ms với scrim đen 22% phía sau; Ti ẩn khi menu mở. Topbar cách mép 8px, chỉ giữ nút menu, avatar, mã và nút đăng xuất (ẩn chữ phụ và tên) để capsule không xuống dòng. Nội dung đệm 24px/16px. Dưới 600px Ti còn 84px và hàng feed xếp dọc.
- **In:** ẩn sidebar, topbar, nút form và Ti.

## Elevation & Depth

Hệ thống lai: tầng nội dung gần như phẳng (bóng rất mờ ở sáng, không bóng ở tối, phân cấp bằng tông nền), tầng kính nổi bằng blur + viền sáng + highlight trong + bóng đổ rộng. Độ sâu được truyền chủ yếu bằng vật liệu (đặc vs kính), không bằng chồng bóng.

### Shadow Vocabulary
- **Sheet** (`box-shadow: 0 1px 2px rgb(0 0 0 / .04), 0 6px 20px -12px rgb(0 0 0 / .10)`; dark: `none`): card, stat, disclose. Chỉ đủ tách tấm trắng khỏi nền xám.
- **Glass highlight** (`inset 0 1px 0 rgb(255 255 255 / .95), inset 0 -1px 0 rgb(0 0 0 / .04)`; dark: `.14` / `.3`): cạnh sáng trên và mép tối dưới của mọi bề mặt kính.
- **Glass float** (`0 12px 32px -10px rgb(0 0 0 / .16), 0 2px 8px -2px rgb(0 0 0 / .06)`; dark: `.6` / `.4`): bóng đổ của thanh kính nổi và bong bóng thoại Ti.
- **Tinted lift** (`inset 0 1px 0 rgb(255 255 255 / .28), 0 6px 16px -8px rgb(4 120 87 / .75)`): nút chính và mục điều hướng đang chọn; amber và danger dùng biến thể cùng màu của chính nó. Kết hợp với gradient bóng trắng 16–30% phía trên.
- **Segment** (`0 1px 2px rgb(0 0 0 / .08), 0 4px 12px -6px rgb(0 0 0 / .18)`): phân đoạn đang chọn trong tab.

Vật liệu kính: nền `glass` (trắng 60% / xám 55% ở tối), `backdrop-filter: blur(28px) saturate(185%)`, viền 1px `glass-edge`. Trình duyệt không hỗ trợ backdrop-filter dùng `glass-strong` (78%).

### Named Rules
**The Two Layers Rule.** Kính chỉ dành cho tầng điều hướng nổi: header công khai, sidebar, topbar, thanh tab và nút phụ khi đứng tự do trên nền trang (cùng nút thu gọn của Ti). Dữ liệu, bảng, tiền, form luôn nằm trên tấm đặc.

**The No Glass-on-Glass Rule.** Nút phụ hoặc thanh tab đặt trên tấm nội dung, hoặc nằm bên trong một thanh kính, không còn gì để khúc xạ: chúng chuyển sang nền `fill` đặc, bỏ blur, bỏ viền, bỏ bóng.

**The Ambient Halo Rule.** Nền trang luôn mang hai quầng emerald/amber cố định; đó là thứ kính bắt màu. Không thay bằng ảnh hay gradient mạnh.

## Shapes

Bo góc đồng tâm kiểu iOS 26, tăng theo kích thước và độ "nổi":
- **Nhỏ** (8px): tag; ô icon 32–36px dùng 9px.
- **Vừa** (12px): ô nhập, mục điều hướng, alert, ô icon 44px, hàng "của tôi" trong xếp hạng.
- **Lớn** (22px): tấm nội dung (card, stat, disclose, fieldset).
- **Rất lớn** (28px): tấm nổi lớn: sidebar kính, khối grouped-list, thẻ đăng nhập.
- **Capsule** (999px): mọi nút, chip, badge, tab và phân đoạn, topbar, header công khai, thanh tiến trình, vạch stepper.
- **Tròn:** avatar (kèm vòng 2px màu tấm + 1px viền), số hạng, chấm timeline, chấm badge.
- **Bong bóng tin nhắn:** 18px với một góc 6px chỉ về phía người gửi (của mình: góc dưới phải; người khác: góc dưới trái). Bong bóng thoại Ti dùng cùng hình.

Tấm nội dung không có viền; ranh giới đến từ chênh tông với nền. Đường kẻ chỉ xuất hiện bên trong tấm, mảnh 1px `separator`.

## Components

### Buttons
Capsule mềm, phản hồi nhún lò xo như iOS.
- **Shape:** capsule (999px), cao 44px, đệm ngang 20px; bản nhỏ cao 34px, đệm 16px, chữ 0.875rem.
- **Primary:** nền emerald đặc phủ gradient bóng trắng 16% ở nửa trên, chữ trắng 600, bóng "tinted lift". Hover: emerald deep, sáng thêm 6%.
- **Accent:** amber với chữ `amber-ink`, gradient bóng 30%; một nút mỗi màn hình cho hành động quan trọng nhất (ví dụ "Đăng Order đầu tiên").
- **Secondary:** khi đứng tự do là kính (nền kính, blur, viền sáng); hover đậm thành `glass-strong`. Trên tấm, trong disclose, hoặc bên trong topbar/header/sidebar thì là nền `fill`, hover `fill-hover`.
- **Ghost:** trong suốt, chữ màu liên kết, hover nền `fill`.
- **Danger:** nền `danger` đặc, chữ trắng, gradient bóng và bóng đỏ cùng tông.
- **Press:** `scale(.955)` với lò xo `cubic-bezier(.34, 1.56, .64, 1)` trong 240ms. Disabled: mờ 45%, không nhận chuột.
- **Focus:** vòng 3px `ring`, lệch 2px (toàn cục).

### Chips (check)
- **Style:** capsule cao 40px, nền `fill`, chữ 0.875rem 500, checkbox emerald 18px bên trong.
- **State:** đã chọn có viền emerald 500 và nền `emerald-50`; nhấn co 0.96 theo lò xo.

### Badges & Tags
- **Badge:** capsule, đệm 2px 10px, chữ 0.75rem 600, chấm tròn 6px màu chữ phía trước; tone theo `labels.js`.
- **Tag:** khối 8px, nền `fill`, chữ 0.75rem 500; dùng cho nhãn kỹ năng, không mang trạng thái.

### Cards / Containers
- **Corner Style:** 22px (card, stat, disclose); 28px cho grouped-list và thẻ đăng nhập.
- **Background:** `sheet`; tấm lồng trong tấm dùng `sheet-tinted`.
- **Shadow Strategy:** bóng "Sheet" ở sáng, không bóng ở tối.
- **Border:** không có.
- **Internal Padding:** 20px (card), 16px 20px (stat), 12px 16px (disclose), 32px (thẻ đăng nhập, 20px dưới 600px). Card `flush` bỏ đệm để bảng chạm mép, tiêu đề giữ đệm 16px 20px.
- **Stat tile:** nhãn caption muted, số kiểu Stat, dòng phụ caption muted.

### Inputs / Fields
- **Style:** kiểu filled của iOS: nền `fill`, viền 1px trong suốt, bo 12px, cao 44px, chữ 1rem. Hover: `fill-hover`. Textarea cao tối thiểu 110px. Nút chọn tệp là capsule nền `sheet` chữ màu liên kết.
- **Focus:** nền chuyển sang `sheet`, viền emerald 500, quầng `0 0 0 4px rgb(16 185 129 / .22)`.
- **Error / Disabled:** `aria-invalid` cho viền `danger` và nền `danger-bg`; thông báo lỗi caption màu `danger-fg` 500. Dấu bắt buộc màu `danger-fg`.
- **Label:** 0.875rem 600 phía trên, gợi ý 0.75rem muted phía dưới, khoảng cách 6px.

### Navigation
- **Sidebar (kính, 28px):** thương hiệu ở đầu (logo-mark emerald 32px bo 9px + tên 1.125rem 700 + dòng phụ caption muted). Nhóm có nhãn caption muted. Mục cao 40px, bo 12px, chữ 0.875rem 500, icon emerald 18px. Hover: nền `fill`. Đang chọn: nền emerald đặc, chữ và icon trắng 600, bóng tinted lift. Số đếm là capsule amber chữ đậm ở mép phải. Nhấn co 0.97 theo lò xo.
- **Topbar (capsule kính):** chữ phụ bên trái, cụm danh tính (avatar, tên, mã) và nút đăng xuất bên phải; thu gọn khi cuộn như ở Layout.
- **Header công khai (capsule kính):** logo + điều hướng; thu gọn khi cuộn.
- **Mobile:** xem Layout (sidebar thành tấm kính trượt có scrim, topbar rút gọn).

### Tabs (segmented control)
- **Style:** rãnh capsule kính, đệm 4px, khe 2px, rộng theo nội dung, cuộn ngang khi tràn. Mục capsule đệm 7px 16px, chữ 0.875rem 600 muted.
- **State:** đang chọn có nền `segment-on` (trắng / #636366 ở tối), chữ chính và bóng "Segment". Đặt trên tấm thì rãnh chuyển sang `fill` (No Glass-on-Glass). `tabs-inset` lùi 20px để thẳng mép với đệm card.

### Tables
- Chữ 0.875rem; tiêu đề cột caption 600 muted, nền trong suốt. Ô đệm 12px 16px, phân cách 1px `separator`, hàng cuối không kẻ. Hover hàng: `fill`. Cột số căn phải, tabular. Hàng tổng (tfoot) đậm trên nền `fill`. Bảng nằm trong card flush, bọc cuộn ngang.

### Inset-Grouped List (tín hiệu iOS)
- Tấm `sheet` bo 28px, tối đa 820px. Mỗi hàng đệm 16px 20px, ô icon 36px bo 9px emerald 600 với bóng trong. Đường phân cách giữa hàng thụt vào tới mép chữ (bắt đầu sau ô icon), không chạy hết bề ngang. Tiêu đề hàng 1rem 700, mô tả muted tối đa 72ch.

### Stepper (7 bước quy trình Order)
- Mỗi bước là một cột tối thiểu 120px với vạch capsule cao 5px phía trên. Chưa tới: `fill-hover`; đã xong: emerald 500; hiện tại: amber với quầng 3px amber 20% và tên bước màu `amber-700`, mang `aria-current="step"`. Tên bước 0.875rem chữ chính, mô tả caption muted.

### Feedback & Lists
- **Alert:** khối 12px không viền, đệm 12px 16px, cặp màu theo tone.
- **Timeline:** chấm emerald 11px với vòng `emerald-50`, đường nối 1px `separator`, thời gian caption muted.
- **Message thread:** bong bóng `fill` (người khác) và `emerald-50` (của mình).
- **Feed / Rank list:** hàng phân cách 1px; hàng của người đang xem nền `emerald-50`. Số hạng tròn 32px: hạng 1 amber, hạng 2–3 emerald, còn lại `fill`.
- **Empty state:** căn giữa, đệm 40px, icon 40px màu xám nhạt.
- **Bar:** thanh tỉ lệ 8px capsule nền `fill`, phần đầy emerald 500.

### Linh vật Ti
Người bạn đồng hành nổi ở góc phải dưới (112px, 84px dưới 600px), thuộc tầng nổi. Xuất hiện bằng lò xo (420ms), nhún nhảy khi rảnh (2.6s, nhanh gấp đôi khi hover, chậm 4.4s khi ngủ kèm "z z z" màu lavender), nhảy 620ms khi bấm, bóng sàn co giãn theo nhịp. Bong bóng thoại là tấm `sheet` với viền và bóng kính, hình bong bóng tin nhắn, bật ra bằng lò xo. Nút thu gọn là nút tròn kính 24px. Ẩn khi menu mobile mở. Ở hero trang chủ Ti cỡ lớn (200–300px) với quầng emerald nhạt và lấp lánh. Màu riêng của Ti (`#3b2412` nét viền, `#f19fb6` tim, `#8b8ff5` lavender, `#ffe066` lấp lánh) chỉ dùng trong Ti, không vào giao diện chung.

### Motion
- **Tokens:** nhanh 140ms, chuẩn 240ms, ease `cubic-bezier(.2, .8, .2, 1)` cho đổi màu/nền/bóng.
- **Lò xo** `cubic-bezier(.34, 1.56, .64, 1)`: chỉ cho phản hồi nhấn (nút, chip, mục điều hướng) và linh vật Ti.
- **Êm không vượt** `cubic-bezier(.16, 1, .3, 1)`: thanh thu gọn (480ms) và tấm sidebar mobile (380ms).
- **Giảm chuyển động:** `prefers-reduced-motion` đưa các token thời lượng về 0 và tắt toàn bộ animation/transition của Ti (lấp lánh đứng yên).

## Do's and Don'ts

### Do:
- **Do** đặt mọi dữ liệu, bảng, tiền và form trên tấm đặc `sheet` bo 22px; kính chỉ cho header, sidebar, topbar, tab và nút phụ đứng tự do.
- **Do** chuyển nút phụ và tab sang nền `fill` khi chúng nằm trên tấm hoặc bên trong thanh kính.
- **Do** dùng capsule (999px) cho mọi nút, chip, badge và tab; ô nhập bo 12px kiểu filled, cao 44px.
- **Do** dùng lò xo `cubic-bezier(.34, 1.56, .64, 1)` cho phản hồi nhấn (`scale(.955)` cho nút) và cho Ti; dùng `cubic-bezier(.16, 1, .3, 1)` cho thanh và tấm.
- **Do** để mọi màu đi qua token để dark mode tự theo hệ điều hành; kiểm tra cả hai chế độ.
- **Do** kèm nhãn chữ cho mọi trạng thái và dùng tone đúng theo `src/lib/labels.js`.
- **Do** dùng chữ số tabular, căn phải cho tiền và thống kê.
- **Do** giữ một nút amber tối đa mỗi màn hình.

### Don't:
- **Don't** phủ kính lên bảng số liệu, card hay form ("glassmorphism khắp nơi").
- **Don't** chồng kính lên kính: không đặt bề mặt blur bên trong một bề mặt blur khác.
- **Don't** thêm viền cho tấm nội dung; ranh giới đến từ chênh tông và bóng Sheet.
- **Don't** dùng lò xo vượt cho chuyển động tấm, thanh hay trang; lò xo chỉ cho nhấn và Ti.
- **Don't** nạp font web hay font thương hiệu; dùng font hệ thống.
- **Don't** dùng màu riêng của Ti (nâu, hồng, lavender, vàng lấp lánh) ngoài linh vật.
- **Don't** viết hoa toàn bộ hay giãn chữ cho nhãn nhỏ.
