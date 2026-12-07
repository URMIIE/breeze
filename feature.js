/* 기능 페이지 공통 틀: 화면 크기 맞추기, 스크롤로 장면 고르기.
   페이지는 window.FEATURE = { enter(k, api), fit?(api) } 를 먼저 둔다. api.every(ms, fn) 로 건 반복은 장면이 바뀌면 멈춘다 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const scr = $('#scr'), box = $('#box'), say = $('#say'), track = $('#track');
  const arts = $$('#say article');
  const N = arts.length;
  const ticks = $('#ticks');
  for (let i = 0; i < N; i++) ticks.appendChild(document.createElement('i'));
  const F = window.FEATURE || {};
  let timers = [];
  const api = {
    $, $$, scr,
    scale: 1,
    get ph() { return scr.classList.contains('ph'); },
    every(ms, fn) { fn(); timers.push(setInterval(fn, ms)); },
    later(ms, fn) { timers.push(setTimeout(fn, ms)); },
    view(name) { $$('.view', scr).forEach(v => v.classList.toggle('on', v.dataset.v === name)); },
  };

  function fit() {
    const ph = innerWidth < 1024;
    scr.classList.toggle('ph', ph);
    /* 휴대폰 꼴은 번역 페이지(translate.html fit)와 같은 크기: 너비 484(번역의 진행 표시 셋 + 여백), 높이는 남는 세로 자리만큼(520~960) */
    const dw = ph ? 484 : 900;
    scr.style.width = ph ? dw + 'px' : '';
    if (ph) say.style.setProperty('--say-h', Math.max(...arts.map(a => a.offsetHeight)) + 'px');
    else say.style.removeProperty('--say-h');
    const w = box.clientWidth;
    const availH = ph ? innerHeight - box.getBoundingClientRect().top + box.closest('.stage').getBoundingClientRect().top - 16 : box.clientHeight;
    const dh = ph ? Math.min(960, Math.max(520, Math.floor(availH / Math.min(w / dw, 1)))) : 640;
    scr.style.height = ph ? dh + 'px' : '';
    api.scale = Math.min(w / dw, availH / dh, 1);
    scr.style.transform = `scale(${api.scale})`;
    if (ph) box.style.height = (dh * api.scale) + 'px'; else box.style.removeProperty('height');
    scr.style.left = Math.max(0, (w - dw * api.scale) / 2) + 'px';
    scr.style.top = ph ? '0px' : Math.max(0, (box.clientHeight - dh * api.scale) / 2) + 'px';
    if (F.fit) F.fit(api);
  }

  let step = -1;
  function go(k) {
    if (k === step) return;
    step = k;
    timers.forEach(t => { clearInterval(t); clearTimeout(t); }); timers = [];
    scr.dataset.step = k;
    arts.forEach((a, i) => a.classList.toggle('on', i === k));
    $$('#ticks i').forEach((t, i) => t.classList.toggle('on', i <= k));
    $('#cnt').textContent = String(k + 1).padStart(2, '0') + ' / ' + String(N).padStart(2, '0');
    if (F.enter) F.enter(k, api);
  }
  function onScroll() {
    const r = track.getBoundingClientRect();
    const range = track.offsetHeight - innerHeight;
    go(Math.floor(Math.min(Math.max(-r.top / range, 0), 0.9999) * N));
  }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => { fit(); const k = step; step = -1; go(k); });
  fit(); onScroll();
  if (document.fonts) document.fonts.ready.then(fit);
  window.__go = k => { const range = track.offsetHeight - innerHeight; scrollTo(0, track.offsetTop + range * (k + 0.5) / N); };
  window.__step = () => step;
})();
