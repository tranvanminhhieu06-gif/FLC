// mtgeco — Linh vật "Ti": bạn đồng hành nổi ở góc màn hình.
// Đổi biểu cảm theo ngữ cảnh trang, nhún nhảy khi rảnh, ngủ khi người dùng im lặng lâu,
// thả tim khi được bấm. Tôn trọng prefers-reduced-motion. Không phụ thuộc thư viện.
(() => {
  const BASE = '/static/img/mascot/';
  const POSES = {
    lounge: 'ti-01', idea: 'ti-02', sleep: 'ti-03', confused: 'ti-04', broke: 'ti-05',
    proud: 'ti-06', love: 'ti-07', reading: 'ti-08', busy: 'ti-09', fired: 'ti-10',
  };
  const IDLE_MS = 40000;
  const STORE_KEY = 'mtgeco.ti.min';
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  const TIPS = [
    'Mẹo: mô tả Order càng rõ, báo giá về càng nhanh.',
    'Mẹo: file gốc mở khi thanh toán đủ — bản demo thì xem lúc nào cũng được.',
    'Mẹo: có mã giới thiệu thì nhập lúc đăng ký nhé.',
    'Mẹo: xem "Bảng trạng thái" để biết Order đang ở bước nào.',
  ];
  const PLAY = [
    ['love', 'Ti thương bạn nhiều lắm!'],
    ['idea', null], // null → lấy một mẹo ngẫu nhiên
    ['lounge', 'Nghỉ tay chút rồi làm tiếp nha~'],
    ['proud', 'mtgeco minh bạch từng đồng!'],
    ['confused', 'Ủa… bấm hoài vậy nè?'],
  ];

  // ---- Ngữ cảnh trang → biểu cảm mở đầu ----
  function pickContext() {
    const p = location.pathname;
    if (document.querySelector('.alert.danger, [aria-invalid="true"]')) return ['fired', 'Còn vài chỗ cần sửa — cố lên, Ti ở đây!'];
    if (document.querySelector('.alert.success')) return ['love', 'Xong rồi! Giỏi quá đi~'];
    if (document.querySelector('.error-page, [data-error-page]')) return ['confused', 'Hình như mình lạc đường rồi…'];
    if (p === '/') return ['proud', 'Chào bạn! Mình là Ti, linh vật của mtgeco.'];
    if (p === '/login') return ['proud', 'Đăng nhập để tiếp tục nhé!'];
    if (p.startsWith('/register')) return ['love', 'Đăng ký chỉ mất một phút thôi!'];
    if (p === '/customer/orders/new') return ['idea', 'Mô tả càng rõ, báo giá càng nhanh!'];
    if (/^\/(fl\/earnings|admin\/finance)/.test(p)) return ['broke', 'Hoa hồng chỉ chi sau khi M&T đối soát nha~'];
    if (p === '/notifications' || p === '/statuses') return ['reading', 'Để Ti đọc cùng bạn.'];
    if (p.startsWith('/admin')) return ['busy', 'Hôm nay nhiều việc ghê… Ti phụ một tay!'];
    if (p.startsWith('/fl')) return ['fired', 'Chiến thôi! Hôm nay chốt thêm dự án nhé.'];
    if (p.startsWith('/customer')) return ['proud', 'Order của bạn đang được chăm sóc tận tình.'];
    return ['proud', 'Ti luôn ở đây nếu bạn cần!'];
  }

  const store = {
    get() { try { return localStorage.getItem(STORE_KEY) === '1'; } catch { return false; } },
    set(v) { try { v ? localStorage.setItem(STORE_KEY, '1') : localStorage.removeItem(STORE_KEY); } catch { /* bỏ qua */ } },
  };

  // Tải trước mọi pose để đổi biểu cảm không bị nháy
  Object.values(POSES).forEach((n) => { const i = new Image(); i.src = BASE + n + '.webp'; });

  // ---- Dựng DOM ----
  const root = document.createElement('div');
  root.className = 'ti';
  root.innerHTML = `
    <div class="ti-bubble" aria-hidden="true"></div>
    <button class="ti-body" type="button" aria-label="Ti — linh vật mtgeco. Bấm để chơi cùng Ti">
      <span class="ti-tilt"><span class="ti-motion"><img class="ti-img" alt="" width="256" height="253" decoding="async"></span></span>
      <span class="ti-floor" aria-hidden="true"></span>
    </button>
    <button class="ti-min" type="button" aria-label="Thu gọn Ti" title="Thu gọn">
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>`;
  document.body.appendChild(root);

  const bubble = root.querySelector('.ti-bubble');
  const body = root.querySelector('.ti-body');
  const motion = root.querySelector('.ti-motion');
  const img = root.querySelector('.ti-img');
  const minBtn = root.querySelector('.ti-min');

  let pose = null, message = '', bubbleTimer = 0, idleTimer = 0, playIdx = 0, asleep = false;

  function setPose(name, { animate = true } = {}) {
    if (name === pose) return;
    pose = name;
    root.dataset.pose = name;
    const src = BASE + POSES[name] + '.webp';
    if (!animate || reduce.matches || !img.getAttribute('src')) { img.src = src; return; }
    motion.classList.add('is-swapping');
    setTimeout(() => { img.src = src; motion.classList.remove('is-swapping'); }, 140);
  }

  function say(text, ms = 4500) {
    message = text;
    bubble.textContent = text;
    root.classList.add('is-talking');
    clearTimeout(bubbleTimer);
    if (ms) bubbleTimer = setTimeout(() => root.classList.remove('is-talking'), ms);
  }

  function replay(cls) {
    if (reduce.matches) return;
    motion.classList.remove(cls);
    void motion.offsetWidth; // khởi động lại animation
    motion.classList.add(cls);
  }
  motion.addEventListener('animationend', (e) => {
    if (e.animationName === 'ti-jump') motion.classList.remove('is-jumping');
  });

  function burst(host, count = 6) {
    if (reduce.matches) return;
    for (let i = 0; i < count; i++) {
      const h = document.createElement('span');
      h.className = 'ti-heart';
      h.textContent = '♥';
      h.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 110)}px`);
      h.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 60)}deg`);
      h.style.setProperty('--delay', `${i * 55}ms`);
      h.style.fontSize = `${14 + Math.round(Math.random() * 10)}px`;
      h.addEventListener('animationend', () => h.remove());
      host.appendChild(h);
    }
  }

  // ---- Ngủ khi người dùng im lặng ----
  function sleep() {
    if (asleep || root.classList.contains('is-min')) return;
    asleep = true;
    root.classList.add('is-asleep');
    setPose('sleep');
    say('Zzz… Ti chợp mắt xíu nha.', 3500);
  }
  function wake() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(sleep, IDLE_MS);
    if (!asleep) return;
    asleep = false;
    root.classList.remove('is-asleep');
    setPose('proud');
    replay('is-jumping');
    say('Ơ! Bạn quay lại rồi!', 3000);
  }
  // Đang cuộn đọc nội dung thì cất bong bóng thoại để không che dữ liệu
  window.addEventListener('scroll', () => {
    if (root.classList.contains('is-talking') && !body.matches(':hover') && !root.classList.contains('is-away')) {
      clearTimeout(bubbleTimer);
      root.classList.remove('is-talking');
    }
  }, { passive: true });
  ['pointermove', 'pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) =>
    window.addEventListener(ev, wake, { passive: true }));

  // ---- Nghiêng đầu theo con trỏ ----
  let tiltFrame = 0;
  window.addEventListener('pointermove', (e) => {
    if (reduce.matches || asleep || tiltFrame) return;
    tiltFrame = requestAnimationFrame(() => {
      tiltFrame = 0;
      const r = body.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const deg = Math.max(-8, Math.min(8, dx / 60));
      root.style.setProperty('--tilt', `${deg.toFixed(1)}deg`);
    });
  }, { passive: true });

  // ---- Tương tác ----
  body.addEventListener('click', () => {
    if (root.classList.contains('is-min')) { setMin(false); return; }
    const [p, m] = PLAY[playIdx++ % PLAY.length];
    setPose(p);
    replay('is-jumping');
    if (p === 'love') burst(body, 7);
    say(m || TIPS[Math.floor(Math.random() * TIPS.length)]);
  });
  body.addEventListener('mouseenter', () => { if (message && !asleep && !root.classList.contains('is-min')) say(message, 0); });
  body.addEventListener('mouseleave', () => { clearTimeout(bubbleTimer); bubbleTimer = setTimeout(() => root.classList.remove('is-talking'), 600); });

  function setMin(v) {
    root.classList.toggle('is-min', v);
    root.classList.remove('is-talking');
    minBtn.setAttribute('aria-label', v ? 'Mở Ti' : 'Thu gọn Ti');
    body.setAttribute('aria-label', v ? 'Mở Ti — linh vật mtgeco' : 'Ti — linh vật mtgeco. Bấm để chơi cùng Ti');
    store.set(v);
    if (!v) { replay('is-jumping'); say('Ti đây!', 2500); }
  }
  minBtn.addEventListener('click', () => setMin(!root.classList.contains('is-min')));

  // Gửi form → Ti bận rộn
  document.addEventListener('submit', (e) => {
    if (e.defaultPrevented) return;
    setPose('busy');
    say('Đang xử lý… chờ Ti xíu!', 0);
  });

  // ---- Linh vật lớn ở hero trang chủ ----
  const hero = document.querySelector('[data-mascot-hero]');
  if (hero) {
    hero.addEventListener('click', () => {
      const m = hero.querySelector('.hero-mascot-motion');
      if (!reduce.matches) { m.classList.remove('is-jumping'); void m.offsetWidth; m.classList.add('is-jumping'); }
      burst(hero, 9);
    });
    hero.querySelector('.hero-mascot-motion')?.addEventListener('animationend', (e) => {
      if (e.animationName === 'ti-jump') e.currentTarget.classList.remove('is-jumping');
    });
    // Khi hero còn trên màn hình, Ti góc màn hình trốn đi; cuộn qua thì Ti "nhảy" ra góc
    if ('IntersectionObserver' in window) {
      root.classList.add('is-away');
      new IntersectionObserver(([entry]) => {
        const away = entry.isIntersecting;
        root.classList.toggle('is-away', away);
        if (!away && !root.classList.contains('is-min') && !root.dataset.greeted) {
          root.dataset.greeted = '1';
          say('Ti theo bạn xuống đây nè!', 3500);
        }
      }, { threshold: 0.15 }).observe(hero);
    }
  }

  // ---- Khởi động ----
  const [startPose, startMsg] = pickContext();
  setPose(startPose, { animate: false });
  message = startMsg;
  if (store.get()) root.classList.add('is-min');
  requestAnimationFrame(() => root.classList.add('is-in'));
  if (!hero && !store.get()) setTimeout(() => say(startMsg, 5000), 900);
  idleTimer = setTimeout(sleep, IDLE_MS);
})();
