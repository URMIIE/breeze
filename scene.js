/* breeze 소개 v8 첫 장면. 시간 t(ms) 하나로 그림이 정해짐(벽시계에 기대지 않음): seek(t) 로 어느 순간이든 그릴 수 있음.
   채팅 줄(strip)이 창(lens)을 지나가고, 창 안에 든 메시지만 실제 화면 그림으로 그려짐. 창 밖은 윤곽선.
   상태창의 움직임은 창 안에 있을 때만 시간이 흐름. */
(() => {
  const band = document.querySelector('[data-scene]'), DATA = window.BREEZE_SCENE_DATA;
  if (!band || !DATA) return;
  const hero = band.closest('.hero'), beats = [...hero.querySelectorAll('.beats li')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)'), wide = matchMedia('(min-width: 900px)');

  const modeNow = () => band.dataset.mode || (wide.matches ? 'pc' : 'ph');   // data-mode="ph" 면 넓은 화면에서도 휴대폰 장면
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const prog = (t, a, b) => clamp((t - a) / (b - a));
  const bez = (x1, y1, x2, y2) => t => { let lo = 0, hi = 1, u = t; for (let k = 0; k < 22; k++) { u = (lo + hi) / 2; const x = 3 * (1 - u) ** 2 * u * x1 + 3 * (1 - u) * u * u * x2 + u ** 3; x < t ? lo = u : hi = u; } return 3 * (1 - u) ** 2 * u * y1 + 3 * (1 - u) * u * u * y2 + u ** 3; };
  const glide = bez(0.5, 0, 0.15, 1), out = bez(0.16, 1, 0.3, 1);

  /* 실제 화면에서 잰 자리(캡처 px). pc: 860 폭 창, ph: 358 폭 */
  const GEO = {
    pc: { w: 860, h: 608, r: 24, mr: 18, lens: { x: 19, y: 17, w: 822, h: 509 }, form: { x: 19, y: 527, w: 822, h: 62, img: 'img/pc-plate.png', iw: 888, ih: 636, ox: 33, oy: 541 }, home: { img: 'img/pc-home.png', iw: 888, ih: 636, ox: 33, oy: 31 }, row: { x: 12, y: 88, w: 798, h: 102 }, bg: 'linear-gradient(160deg, rgb(236, 241, 237), rgb(249, 250, 248))', maxS: 0.8, side: 40, top: 0.11 },
    ph: { w: 360, h: 441, r: 22, mr: 16, lens: { x: 1, y: 1, w: 358, h: 380 }, form: { x: 1, y: 382, w: 358, h: 58, img: 'img/ph-plate.png', iw: 358, ih: 579, ox: 0, oy: 520 }, home: { img: 'img/ph-home.png', iw: 358, ih: 579, ox: 0, oy: 14 }, row: { x: 13, y: 144.8, w: 332, h: 102 }, bg: 'linear-gradient(160deg, rgb(222, 230, 223), rgb(242, 245, 241))', maxS: 1, side: 16, top: 0.106 },
  };
  const T = { press: 650, open: 1250, s1: [2600, 4700], s2: [6600, 7900], s3: [9600, 10900], s4: [12300, 14300], end: 14800 };
  const el = (tag, cls, parent, css) => { const e = document.createElement(tag); if (cls) e.className = cls; if (css) Object.assign(e.style, css); parent && parent.appendChild(e); return e; };
  const px = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? v + 'px' : v]));

  let S = null;   // 지금 지어 둔 장면
  function build() {
    const mode = modeNow(), g = GEO[mode], mes = DATA[mode].mes;
    band.querySelector('.rig')?.remove();
    const rig = el('div', 'rig', null, px({ width: g.w, height: g.h })); band.appendChild(rig);
    const ghosts = el('div', 'ghosts', rig, px({ left: g.lens.x, top: g.lens.y }));
    const panel = el('div', 'panel', rig, px({ left: 0, top: 0, width: g.w, height: g.h, borderRadius: g.r, background: g.bg }));
    const lens = el('div', 'lens', panel, px({ left: g.lens.x - 1, top: g.lens.y - 1, width: g.lens.w, height: g.lens.h }));
    const strip = el('div', 'strip', lens);
    el('div', 'form', panel, px({ left: g.form.x - 1, top: g.form.y - 1, width: g.form.w, height: g.form.h, backgroundImage: `url(${g.form.img})`, backgroundSize: `${g.form.iw}px ${g.form.ih}px`, backgroundPosition: `${-g.form.ox}px ${-g.form.oy}px` }));
    const home = el('div', 'home', lens, { backgroundImage: `url(${g.home.img})`, backgroundSize: `${g.home.iw}px ${g.home.ih}px`, backgroundPosition: `${-g.home.ox}px ${-g.home.oy}px` });
    const press = el('div', 'press', lens, px({ left: g.row.x, top: g.row.y, width: g.row.w, height: g.row.h }));
    const items = mes.map((m, i) => {
      const img = el('img', '', strip, px({ left: m.x, top: m.y, width: m.w, height: m.h, borderRadius: g.mr }));
      img.alt = ''; img.decoding = 'async'; img.src = `img/${mode}-m${String(i).padStart(2, '0')}.png`;
      const ghost = el('div', 'ghost', ghosts, px({ left: m.x, top: m.y, width: m.w, height: m.h, borderRadius: g.mr }));
      el('i', '', ghost);
      return { m, img, ghost };
    });
    /* 상태창: 메시지 그림 위에 얹는 움직임(빛 줄기, 떠다니는 점), 창 밖 윤곽선에는 멈춘 점 */
    const si = mes.findIndex(m => m.st), sm = mes[si], st = sm.st;
    const fx = el('div', 'fx', strip, px({ left: sm.x + st.x, top: sm.y + st.y, width: st.w, height: st.h }));
    const sheen = el('div', 'sheen', fx);
    const gbox = el('b', '', items[si].ghost, px({ left: st.x - 1, top: st.y - 1, width: st.w, height: st.h }));
    const motes = Array.from({ length: 7 }, (_, k) => ({ a: el('div', 'mote', fx), b: el('u', '', gbox), x0: 0.12 + 0.78 * ((k * 0.381966) % 1), ph: (k * 0.277) % 1, sp: 0.07 + 0.03 * (k % 3), sw: 5 + (k % 4) * 2 }));

    const total = mes[mes.length - 1].y + mes[mes.length - 1].h + 4, max = total - g.lens.h;
    const below = g.h - g.lens.y - g.lens.h;
    const yA = clamp(sm.y - (g.lens.h - sm.h) / 2, 0, max), yB = clamp(sm.y - (g.lens.h + below + 16), 0, max);
    const scroll = t => t < T.s1[0] ? max : t < T.s1[1] ? max + (yA - max) * glide(prog(t, ...T.s1)) : t < T.s2[0] ? yA : t < T.s2[1] ? yA + (yB - yA) * glide(prog(t, ...T.s2)) : t < T.s3[0] ? yB : t < T.s3[1] ? yB + (yA - yB) * glide(prog(t, ...T.s3)) : t < T.s4[0] ? yA : max + (yA - max) * (1 - glide(prog(t, ...T.s4)));
    const vis = (m, y) => Math.max(0, Math.min(m.y + m.h - y, g.lens.h) - Math.max(m.y - y, 0));
    /* 상태창 시계: 창 안에 보이는 동안만 흐름 */
    const STEP = 20, clock = [0];
    for (let t = STEP; t <= T.end; t += STEP) clock.push(clock[clock.length - 1] + (t > T.open && vis({ y: sm.y + st.y, h: st.h }, scroll(t)) > 0 ? STEP : 0));
    S = { mode, g, rig, ghosts, strip, home, press, items, fx, sheen, motes, st, scroll, vis, clock, max, STEP };
    place();
  }
  function place() {
    const g = S.g, bw = band.clientWidth, bh = band.clientHeight;
    const cs = getComputedStyle(band), side = parseFloat(cs.getPropertyValue('--rig-side')), top = parseFloat(cs.getPropertyValue('--rig-top'));   // 짜임(CSS)이 옆 여백과 위 자리를 정할 수 있음
    const s = Math.min(g.maxS, (bw - (isNaN(side) ? g.side : side) * 2) / g.w);
    S.rig.style.transform = `translate(${Math.round((bw - g.w * s) / 2)}px, ${Math.round(cs.getPropertyValue('--rig-top').trim() === 'center' ? (bh - g.h * s) / 2 : isNaN(top) ? bh * g.top : top)}px) scale(${s})`;
    hero.style.setProperty('--panel-w', Math.round(g.w * s) + 'px');
  }

  function draw(t) {
    const { g, items, scroll, vis } = S, y = scroll(t);
    const tf = `translate3d(0, ${-y}px, 0)`; S.strip.style.transform = tf; S.ghosts.style.transform = tf;
    S.home.style.opacity = 1 - prog(t, T.open, T.open + 150);
    S.press.style.opacity = t < T.press ? 0 : 0.2 + 0.8 * (1 - prog(t, T.press + 80, T.press + 520));
    S.press.style.visibility = t < T.open + 150 ? 'visible' : 'hidden';
    const last = items.length - 1;
    for (let i = 0; i <= last; i++) {
      const { m, img, ghost } = items[i], v = vis(m, y);
      const opened = out(prog(t, T.open + 60 + (last - i) * 55, T.open + 380 + (last - i) * 55));   // 맨 아래(가장 최근)부터
      const p = clamp(v / Math.min(m.h, 96));
      img.style.opacity = (p * p * (3 - 2 * p)) * opened;
      const far = Math.max(0, y - (m.y + m.h), m.y - (y + g.lens.h));   // 창에서 떨어진 거리만큼 늦게 나타남
      ghost.style.opacity = prog(t, T.open + 120 + far * 0.45, T.open + 520 + far * 0.45);
    }
    /* 상태창 */
    const c = S.clock[Math.min(S.clock.length - 1, Math.round(clamp(t, 0, T.end) / S.STEP))] / 1000, st = S.st;
    const u = (c / 2.6) % 1; S.sheen.style.transform = `translate3d(${u * st.w * 1.4}px, 0, 0) rotate(18deg)`;
    S.sheen.style.opacity = Math.sin(Math.PI * u);
    for (const q of S.motes) {
      const k = (c * q.sp + q.ph) % 1, x = q.x0 * st.w + Math.sin((c * 0.9 + q.ph * 6.28)) * q.sw, yy = st.h * (1.02 - k * 1.06), o = Math.sin(Math.PI * k) * 0.75;
      q.a.style.transform = `translate3d(${x}px, ${yy}px, 0)`; q.a.style.opacity = o;
      q.b.style.transform = `translate3d(${x}px, ${yy}px, 0)`; q.b.style.opacity = o > 0.12 ? 1 : 0;
    }
    const beat = t < T.s1[0] ? 0 : t < T.s2[0] ? 1 : t < T.s4[0] ? 2 : 1;
    beats.forEach((b, i) => b.classList.toggle('on', t >= T.end || i === beat));
  }

  let now = 0, playing = false, last = 0, raf = 0;
  function frame(ts) { const dt = Math.min(50, Math.max(0, ts - last)); last = ts; now = Math.min(T.end, now + dt); draw(now); if (now >= T.end) { playing = false; return; } if (playing) raf = requestAnimationFrame(frame); }
  function play() { if (playing) return; if (now >= T.end) now = 0; playing = true; last = performance.now(); raf = requestAnimationFrame(frame); }
  function pause() { playing = false; cancelAnimationFrame(raf); }
  function seek(t) { pause(); now = clamp(t, 0, T.end); draw(now); }

  function start() {
    build(); hero.classList.add('is-live');
    const at = new URLSearchParams(location.search).get('t');
    if (reduce.matches) { now = 5600; draw(now); beats.forEach(b => b.classList.add('on')); return; }   // 움직임 줄이기: 상태창이 보이는 한 장면으로 멈춰 둠
    if (at !== null) { seek(+at || 0); return; }
    draw(0);
    Promise.all(S.items.map(i => i.img.decode ? i.img.decode().catch(() => {}) : 0)).then(() => { if (!document.hidden) play(); else document.addEventListener('visibilitychange', () => { if (!document.hidden && now === 0) play(); }, { once: true }); });
  }
  let rz = 0;
  addEventListener('resize', () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (!S) return; if (modeNow() !== S.mode) { const was = playing; build(); draw(now); if (was) { /* 그대로 이어감 */ } } else place(); }); });
  reduce.addEventListener?.('change', () => { pause(); start(); });
  window.breezeScene = { seek, play, pause, get duration() { return T.end; }, get time() { return now; } };
  start();
})();
