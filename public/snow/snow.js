// Tuyết rơi trên canvas phủ toàn màn hình. Chỉnh mật độ/tốc độ ở 3 hằng số dưới.
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const DENSITY = 1 / 14000; // bông trên mỗi px²
  const SPEED = 45;          // px/giây
  const DRIFT = 12;          // lắc ngang, px/giây

  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.className = 'snow-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  let w, h, flakes, last, color;

  const flake = (y) => ({ x: Math.random() * w, y, r: 0.8 + Math.random() * 1.8,
    a: 0.35 + Math.random() * 0.65, v: 0.6 + Math.random() * 0.8, p: Math.random() * 6.28 });

  function resize() {
    const d = devicePixelRatio || 1;
    w = innerWidth; h = innerHeight;
    color = getComputedStyle(document.body).getPropertyValue('--snow').trim() || '#fff';
    canvas.width = w * d; canvas.height = h * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    flakes = Array.from({ length: Math.round(w * h * DENSITY) }, () => flake(Math.random() * h));
  }

  function tick(t) {
    const dt = Math.min((t - (last ?? t)) / 1000, 0.05); // không nhảy cóc khi quay lại tab
    last = t;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = color;
    for (const f of flakes) {
      f.y += SPEED * f.v * dt;
      f.x += Math.sin(t / 1000 + f.p) * DRIFT * dt;
      if (f.y > h + 4) Object.assign(f, flake(-4));
      ctx.globalAlpha = f.a;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, 6.283);
      ctx.fill();
    }
    requestAnimationFrame(tick);
  }

  addEventListener('resize', resize);
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', resize);
  resize();
  requestAnimationFrame(tick);
})();
