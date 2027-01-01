// mtgeco — JS tối thiểu: menu mobile, xác nhận thao tác quan trọng, chọn tất cả
const navIsOpen = () => !!document.querySelector('.app.nav-open');
const setNav = (open) => {
  document.getElementById('app').classList.toggle('nav-open', open);
  document.querySelector('[data-toggle-nav]').setAttribute('aria-expanded', String(open));
};
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-toggle-nav]')) {
    setNav(!navIsOpen());
    if (navIsOpen()) document.querySelector('#sidebar a').focus();
  } else if (navIsOpen() && !e.target.closest('#sidebar')) setNav(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !navIsOpen()) return;
  setNav(false);
  document.querySelector('[data-toggle-nav]').focus();
});

document.addEventListener('submit', (e) => {
  if (e.submitter?.getAttribute('aria-disabled') === 'true') { e.preventDefault(); return; } // đang gửi rồi
  const msg = e.submitter?.dataset.confirm || e.target.dataset.confirm;
  if (msg && !window.confirm(msg)) { e.preventDefault(); return; }
  const btn = e.submitter;
  if (btn && !btn.dataset.noLock) {
    // Chống bấm hai lần; trả lại trạng thái nếu người dùng quay lại trang
    setTimeout(() => {
      if (e.defaultPrevented) return; // form tính ngay trên trang, không gửi đi
      btn.setAttribute('aria-disabled', 'true');
      if (e.target.getAttribute('method') !== 'post') return; // form lọc, tìm kiếm
      btn.idleHTML = btn.innerHTML;
      btn.textContent = [...e.target.elements].some((f) => f.type === 'file' && f.files.length) ? 'Đang tải tệp lên…' : 'Đang gửi…';
    }, 0);
  }
});
window.addEventListener('pageshow', () => document.querySelectorAll('button[aria-disabled="true"]').forEach((b) => {
  b.removeAttribute('aria-disabled');
  if (b.idleHTML) b.innerHTML = b.idleHTML;
}));

// Máy chủ báo lỗi: đưa con trỏ tới ô sai đầu tiên, kẻo dòng lỗi nằm ngoài màn hình
document.querySelector('[aria-invalid="true"]')?.focus();

// Báo tệp sai ngay lúc chọn: để máy chủ từ chối thì khách mất phần vừa gõ. Giới hạn khớp src/services/files.js
document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-files]')) return;
  const files = [...e.target.files], types = e.target.accept.split(',');
  const wrong = files.find((f) => !types.some((t) => f.name.toLowerCase().endsWith(t)));
  const big = files.find((f) => f.size > 25 * 1024 * 1024);
  e.target.setCustomValidity(files.length > 8 ? 'Chọn tối đa 8 tệp' : wrong ? `Không nhận loại tệp này: ${wrong.name}` : big ? `Tệp quá 25MB: ${big.name}` : '');
  e.target.reportValidity();
});

document.addEventListener('change', (e) => {
  if (e.target.matches('[data-check-all]')) {
    document.querySelectorAll(`input[name="${e.target.dataset.checkAll}"]`).forEach((c) => { c.checked = e.target.checked; });
  }
  // Xem trước ảnh đại diện trước khi lưu (data: URL vì CSP chỉ cho img-src 'self' data:)
  if (e.target.matches('[data-avatar-input]')) {
    const input = e.target;
    const file = input.files[0];
    const name = input.form.querySelector('[data-avatar-name]');
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      input.value = '';
      if (name) name.textContent = 'Ảnh vượt quá 2MB — hãy chọn ảnh nhỏ hơn';
      return;
    }
    if (name) name.textContent = file.name;
    const reader = new FileReader();
    reader.onload = () => {
      const img = document.createElement('img');
      img.src = reader.result;
      img.alt = '';
      document.getElementById(input.dataset.avatarInput)?.replaceChildren(img);
    };
    reader.readAsDataURL(file);
  }
});

// Dịch vụ theo tháng thì không hỏi thời hạn: khóa cả nhóm để ô đang ẩn không chặn gửi form
document.addEventListener('change', (e) => {
  if (e.target.name !== 'billing') return;
  const box = e.target.form.querySelector('[data-deadline]');
  box.hidden = box.disabled = e.target.value === 'monthly';
});

// Đang viết Order mà lỡ đóng trang thì hỏi lại
const orderForm = document.querySelector('form.order-form');
if (orderForm) {
  let dirty = !!orderForm.querySelector('[aria-invalid="true"]'); // máy chủ trả lại: chữ đã gõ vẫn chưa được lưu
  orderForm.addEventListener('input', () => { dirty = true; });
  window.addEventListener('submit', (e) => { if (!e.defaultPrevented) dirty = false; });
  window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
}

// Hiển thị số tiền có dấu chấm khi nhập
document.addEventListener('input', (e) => {
  if (!e.target.matches('[data-money]')) return;
  const digits = e.target.value.replace(/\D/g, '');
  e.target.value = digits ? Number(digits).toLocaleString('vi-VN') : '';
});

// Thanh kính (header công khai, topbar cổng làm việc) co lại khi cuộn — như tab bar iOS 26
(() => {
  const bars = document.querySelectorAll('.site-header, .topbar');
  if (!bars.length) return;
  let frame = 0;
  const update = () => {
    frame = 0;
    const compact = window.scrollY > 24;
    bars.forEach((b) => b.classList.toggle('is-compact', compact));
  };
  window.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(update); }, { passive: true });
  update();
})();

// Trang chủ: lọc gói dịch vụ, và chọn gói thì điền sẵn hạng mục trong form tư vấn
document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-filter]');
  if (tab) {
    document.querySelectorAll('[data-filter]').forEach((t) => t.setAttribute('aria-pressed', String(t === tab)));
    document.querySelectorAll('[data-category]').forEach((c) => {
      c.hidden = tab.dataset.filter !== 'all' && c.dataset.category !== tab.dataset.filter;
    });
  }
  const card = e.target.closest('[data-service]');
  const select = document.getElementById('service');
  if (card && select) select.value = card.dataset.service;
});

// Hiện / ẩn mật khẩu
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-toggle-password]');
  if (!btn) return;
  const input = document.getElementById(btn.dataset.togglePassword);
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.textContent = show ? 'Ẩn' : 'Hiện';
  btn.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
});

// Đăng ký: báo lỗi ngay trên trang trước khi gửi. Máy chủ vẫn kiểm tra lại.
document.querySelectorAll('form[data-signup]').forEach((form) => {
  const { email, phone, password, password2 } = form.elements;
  const roles = [...form.querySelectorAll('[name="roles"]')];
  const check = () => {
    password2.setCustomValidity(password2.value && password2.value !== password.value ? 'Mật khẩu nhập lại không khớp' : '');
    if (!email.required) email.setCustomValidity(email.value || phone.value ? '' : 'Cần Gmail hoặc số điện thoại');
    roles[0]?.setCustomValidity(roles.some((r) => r.checked) ? '' : 'Chọn ít nhất một vai trò');
  };
  form.addEventListener('input', check);
  check();
});

// Điện thoại: bảng → thẻ. Lấy nhãn từ tiêu đề cột; bỏ qua bảng có tổng cuối hoặc ô gộp (cần nhìn theo cột).
for (const table of document.querySelectorAll('.table')) {
  const heads = [...table.querySelectorAll('thead th')];
  if (heads.length < 3 || table.tFoot || table.id || table.querySelector('[colspan], [rowspan]')) continue;
  table.classList.add('is-cards');
  table.setAttribute('role', 'table'); // display: block làm mất ngữ nghĩa bảng với trình đọc màn hình
  for (const tr of table.tBodies[0]?.rows || []) {
    tr.setAttribute('role', 'row');
    [...tr.cells].forEach((td, i) => {
      td.setAttribute('role', 'cell');
      const label = heads[i]?.textContent.trim() || (td.querySelector('input[type=checkbox]') ? 'Chọn' : '');
      if (label) td.dataset.label = label;
      if (!td.textContent.trim() && !td.querySelector('input, button, img, svg')) td.classList.add('is-empty');
      const cell = document.createElement('div'); // gom nội dung để nhãn và giá trị nằm hai bên
      cell.className = 'cell'; cell.append(...td.childNodes); td.append(cell);
    });
  }
}

// Điện thoại: trang Order chia theo phần; liên kết #messages, #payments… tự mở đúng phần
const orderTabs = document.querySelector('[data-order-tabs]');
if (orderTabs) {
  const show = (name) => {
    document.querySelectorAll('[data-tab]').forEach((s) => s.classList.toggle('is-on', s.dataset.tab === name));
    orderTabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tabBtn === name)));
  };
  const fromHash = () => {
    const target = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    const name = target && target.closest('[data-tab]')?.dataset.tab;
    if (name) { show(name); target.scrollIntoView(); }
    return !!name;
  };
  if (matchMedia('(max-width: 860px)').matches) document.querySelectorAll('[data-close-mobile]').forEach((d) => { d.open = false; });
  const step = document.querySelector('.stepper .current');
  if (step) step.parentElement.scrollLeft = step.offsetLeft - step.parentElement.offsetLeft; // cuộn tới bước hiện tại
  orderTabs.hidden = false;
  document.getElementById('main').dataset.tabOn = '';
  show(orderTabs.dataset.orderTabs);
  fromHash();
  addEventListener('hashchange', fromHash);
  orderTabs.addEventListener('click', (e) => { if (e.target.dataset.tabBtn) show(e.target.dataset.tabBtn); });
}

// Chat: 4 giây hỏi lại máy chủ một lần khi trang đang mở. Đổi người phụ trách hoặc trạng thái thì tải lại cả trang
const chatLog = document.querySelector('.chat-log');
if (chatLog) chatLog.scrollTop = chatLog.scrollHeight;
if (chatLog?.matches('[data-chat]')) {
  setInterval(async () => {
    if (document.hidden) return;
    const res = await fetch(location.pathname).catch(() => null);
    if (!res) return;
    const next = new DOMParser().parseFromString(await res.text(), 'text/html').querySelector('.chat-log');
    if (!next) { if (res.status < 500) location.reload(); return; } // hết phiên hoặc vừa bị đưa ra
    const typing = document.querySelector('.chat-form textarea')?.value;
    if (next.dataset.state !== chatLog.dataset.state && !typing) { location.reload(); return; }
    if (next.innerHTML === chatLog.innerHTML) return;
    chatLog.innerHTML = next.innerHTML;
    chatLog.scrollTop = chatLog.scrollHeight;
  }, 4000);
}

// Khách vừa duyệt và đã trả đủ: tải file gốc luôn
document.querySelector('[data-autodownload]')?.click();

// Trang công khai: hiện dần khi cuộn tới, lần lượt từng thẻ. Chỉ giấu phần còn nằm dưới màn hình,
// nên không nháy, và hỏng JS thì nội dung vẫn hiện đủ
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window) {
  const io = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach(({ target }, i) => {
      io.unobserve(target);
      target.style.opacity = '';
      target.animate([{ opacity: 0, transform: 'translateY(32px)' }, { opacity: 1, transform: 'none' }],
        { duration: 700, delay: i * 90, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' });
    });
  }, { rootMargin: '0px 0px -8% 0px' });
  const parts = '.section-head, .service-card, #guarantees h2, .grouped-row, .flow-steps > li, .brief-form, .grid-2 > .card';
  for (const el of document.querySelectorAll(`.winter :is(${parts})`)) {
    if (el.getBoundingClientRect().top < innerHeight) continue;
    el.style.opacity = '0';
    io.observe(el);
  }
}
