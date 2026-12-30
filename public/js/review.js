// Không gian duyệt: bấm lên bản nháp để ghim góp ý; bấm góp ý để nhảy tới đúng chỗ (và đúng giây của video)
(() => {
  const stage = document.querySelector('[data-stage]');
  const form = document.getElementById('comment-form');
  if (!stage) return;
  const layer = stage.querySelector('[data-layer]'), video = stage.querySelector('video'), toggle = document.querySelector('[data-pin-toggle]');
  const pins = [...stage.querySelectorAll('.pin[data-c]')];

  const setPinning = (on) => { stage.classList.toggle('is-pinning', on); toggle?.setAttribute('aria-pressed', String(on)); if (on) video?.pause(); };
  toggle?.addEventListener('click', () => setPinning(!stage.classList.contains('is-pinning')));
  if (form && !video) setPinning(true); // ảnh không có gì khác để bấm nên bật sẵn

  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  let draft;
  layer?.addEventListener('click', (e) => {
    if (e.target !== layer || !form) return;
    const r = layer.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100, y = ((e.clientY - r.top) / r.height) * 100;
    form.elements.x.value = x.toFixed(2);
    form.elements.y.value = y.toFixed(2);
    if (video) form.elements.at.value = video.currentTime.toFixed(2);
    draft ||= layer.appendChild(Object.assign(document.createElement('span'), { className: 'pin is-draft', textContent: '+' }));
    draft.style.left = `${x}%`; draft.style.top = `${y}%`;
    const where = form.querySelector('[data-where]');
    where.textContent = `Đã ghim vị trí${video ? ` tại ${mmss(video.currentTime)}` : ''}.`;
    form.elements.body.focus({ preventScroll: matchMedia('(min-width: 901px)').matches });
  });

  const focus = (id, fromPin) => {
    document.querySelectorAll('.is-active').forEach((n) => n.classList.remove('is-active'));
    const item = document.getElementById(`c${id}`), pin = pins.find((p) => p.dataset.c === String(id));
    item?.classList.add('is-active');
    if (pin) {
      if (video && pin.dataset.at) { video.pause(); video.currentTime = Number(pin.dataset.at); }
      pin.classList.add('is-active');
    }
    (fromPin ? item : pin)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  pins.forEach((p) => p.addEventListener('click', () => focus(p.dataset.c, true)));
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-goto]'); if (b) focus(b.dataset.goto, false); });

  // Video: ghim chỉ hiện quanh thời điểm được góp ý
  if (video) {
    const sync = () => pins.forEach((p) => { p.hidden = !!p.dataset.at && Math.abs(video.currentTime - Number(p.dataset.at)) > 1; });
    video.addEventListener('timeupdate', sync);
    video.addEventListener('seeked', sync);
    sync();
  }
})();
