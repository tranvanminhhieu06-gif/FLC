'use strict';
// Giao diện riêng cho từng chức vụ (= loại dịch vụ). draft: cách nộp bản nháp hợp nhất với nghề đó
const { SERVICE_TYPES } = require('./labels');

const CRAFTS = {
  'Thiết kế website': { slug: 'website', words: 'web|website|landing', icon: 'link', draft: 'link', show: 'Dán link web chạy thử, kèm ảnh chụp cả trang để khách ghim góp ý.',
    final: 'Mã nguồn (zip) kèm hướng dẫn cài đặt', checks: ['Xem được trên cả điện thoại và máy tính', 'Mọi nút, liên kết và form đều bấm được', 'Chữ tiếng Việt không lỗi dấu', 'Link mở được khi chưa đăng nhập'] },
  'Phát triển ứng dụng': { slug: 'ung-dung', words: 'app|ung dung|phan mem', icon: 'sliders', draft: 'link', show: 'Dán link bản chạy thử kèm ảnh màn hình, hoặc nộp video quay màn hình nếu app chưa có bản web.',
    final: 'Mã nguồn (zip), file cài đặt và hướng dẫn', checks: ['Đi hết luồng chính không gặp lỗi', 'Có tài khoản thử, ghi trong phần ghi chú', 'Không để lộ mật khẩu, khóa bí mật trong mã nguồn', 'Dữ liệu trong bản thử là dữ liệu giả'] },
  'Thiết kế đồ họa & nhận diện': { slug: 'do-hoa', words: 'logo|nhan dien|banner|poster|do hoa|ui/ux|brochure|bao bi|to roi|card visit', icon: 'leaf', draft: 'image', show: 'Nộp ảnh PNG hoặc JPG. Khách bấm thẳng lên ảnh để góp ý.',
    final: 'File gốc AI, PSD hoặc Fig kèm bản xuất in và web', checks: ['Đúng kích thước khách yêu cầu', 'Đã soát chính tả', 'Font và hình ảnh có quyền sử dụng', 'File in dùng hệ màu CMYK'] },
  'Marketing & quảng cáo': { slug: 'marketing', words: 'marketing|quang cao|ads|seo|fanpage', icon: 'target', draft: 'image', show: 'Nộp ảnh mẫu quảng cáo hoặc PDF kế hoạch.',
    final: 'Bộ ấn phẩm, nội dung và báo cáo (zip)', checks: ['Đúng thông điệp và khách hàng mục tiêu', 'Đúng kích thước từng nền tảng', 'Không dùng từ ngữ nền tảng cấm', 'Số liệu có nguồn'] },
  'Sản xuất nội dung / video': { slug: 'video', words: 'video|clip|quay phim|dung phim|tiktok|reels|viet bai|bai viet|content', icon: 'eye', draft: 'video', show: 'Nộp video MP4 dưới 100MB. Khách dừng ở giây nào thì góp ý đúng giây đó.',
    final: 'Video xuất bản đầy đủ và phụ đề (zip)', checks: ['Âm thanh rõ, không vỡ tiếng', 'Phụ đề đúng chính tả và khớp lời', 'Nhạc và hình ảnh có quyền sử dụng', 'Đúng tỉ lệ khung hình (9:16, 1:1 hoặc 16:9)'] },
  'Dịch thuật': { slug: 'dich-thuat', words: 'dich thuat|ban dich|bien dich|phien dich|dich tai lieu|dich sang|dich hop dong', icon: 'message', draft: 'file', show: 'Nộp PDF hoặc Word phần đã dịch. Khách góp ý kèm số trang.',
    final: 'Bản dịch hoàn chỉnh, giữ định dạng gốc', checks: ['Thuật ngữ thống nhất trong cả tài liệu', 'Không sót đoạn nào', 'Tên riêng, con số, ngày tháng đúng bản gốc', 'Giữ đúng định dạng'] },
  'Tư vấn & phân tích dữ liệu': { slug: 'tu-van', words: 'du lieu|phan tich|thong ke|khao sat|excel|dashboard', icon: 'chart', draft: 'file', show: 'Nộp PDF báo cáo nháp. Khách góp ý kèm số trang.',
    final: 'Báo cáo hoàn chỉnh và file dữ liệu (Excel, zip)', checks: ['Kết luận trả lời đúng câu hỏi của khách', 'Số liệu có nguồn và tính lại được', 'Biểu đồ có tên trục và đơn vị', 'Đã ẩn thông tin cá nhân trong dữ liệu'] },
};
const bySlug = (slug) => Object.entries(CRAFTS).map(([name, c]) => ({ name, ...c })).find((c) => c.slug === slug) || null;

/** Danh sách chức vụ hợp lệ từ form (mảng hoặc một giá trị) */
const clean = (input) => SERVICE_TYPES.filter((s) => [].concat(input || []).includes(s));
/** Chuỗi lưu trong hồ sơ → danh sách */
const parse = (text) => String(text || '').split(', ').filter((s) => CRAFTS[s]);

/** Đoán chức vụ từ lời khách, không phân biệt dấu và hoa thường */
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const guess = (text) => Object.keys(CRAFTS).filter((n) => new RegExp(`(?<![a-z0-9])(${CRAFTS[n].words})(?![a-z0-9])`).test(plain(text)));

module.exports = { CRAFTS, bySlug, clean, parse, guess };
