/* breeze 소개 첫 장면(미니맵 꼴). scene.js 대신 씀.
   채팅 전체(메시지 14개)를 작게 한 줄로 두고, 그 위를 '지금 보는 화면' 테두리가 오르내린다.
   테두리 안 메시지는 실제 화면 그림, 밖은 윤곽선만. 상태창은 테두리 안에 있을 때만 움직인다.
   자리는 data.js 의 pc 값(실제 화면에서 잰 px). 시간 t(ms) 하나로 그림이 정해짐: ?t=4200 처럼 멈춰 볼 수 있음 */
(() => {
  const band = document.querySelector('[data-scene]'), DATA = window.BREEZE_SCENE_DATA;
  if (!band || !DATA) return;
  const hero = band.closest('.hero'), beats = [...hero.querySelectorAll('.beats li')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const mes = DATA.pc.mes, LENS = 509, W0 = 822, R = 18;   // pc 채팅 칸 폭과 화면(창) 높이
  const total = mes[mes.length - 1].y + mes[mes.length - 1].h + 4, max = total - LENS;
  const si = mes.findIndex(m => m.st), sm = mes[si], st = sm.st;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const ease = u => u < .5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
  const el = (tag, cls, parent, css) => { const e = document.createElement(tag); if (cls) e.className = cls; if (css) Object.assign(e.style, css); parent && parent.appendChild(e); return e; };
  const px = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? v + 'px' : v]));

  /* 테두리가 가는 길: 맨 아래(최근) → 상태창 → 맨 위 → 맨 아래. [시각 ms, 위치 y] */
  const yS = clamp(sm.y + sm.h / 2 - LENS / 2, 0, max);
  const KEY = [[0, max], [1400, max], [3400, yS], [5600, yS], [7800, 0], [9000, 0], [11600, max], [12600, max]];
  const LOOP = KEY[KEY.length - 1][0];
  const yAt = t => { t %= LOOP; for (let i = 1; i < KEY.length; i++) { const [t1, y1] = KEY[i], [t0, y0] = KEY[i - 1]; if (t <= t1) return y0 + (y1 - y0) * ease((t - t0) / (t1 - t0)); } return max; };

  const mm = el('div', 'mm', band, px({ width: W0, height: total }));
  const items = mes.map((m, i) => {
    const g = el('div', 'g', mm, px({ left: m.x, top: m.y, width: m.w, height: m.h, borderRadius: R }));
    el('i', '', g);
    const img = el('img', '', mm, px({ left: m.x, top: m.y, width: m.w, height: m.h, borderRadius: R }));
    img.alt = ''; img.decoding = 'async'; img.src = `img/pc-m${String(i).padStart(2, '0')}.webp`;
    return { m, g, img };
  });
  const fx = el('div', 'fx', mm, px({ left: sm.x + st.x, top: sm.y + st.y, width: st.w, height: st.h }));
  el('i', '', fx);
  const frame = el('div', 'frame', mm, px({ left: -8, width: W0 + 16, height: LENS }));
  const tagF = el('span', 'mm-tag', band); tagF.textContent = '지금 보는 화면';
  const tagS = el('span', 'mm-tag off', band);

  let S = 1, X = 0, Y = 0;
  function place() {
    const bw = band.clientWidth, bh = band.clientHeight, pad = 20, room = 118;
    S = Math.min((bh - pad * 2) / total, (bw - pad - room) / W0);
    const gw = W0 * S + room;
    X = Math.max(pad / 2, Math.round((bw - gw) / 2)); Y = Math.round((bh - total * S) / 2);
    mm.style.transform = `translate(${X}px, ${Y}px) scale(${S})`;
    const b = 1.2 / S;   // 줄어든 뒤에도 1px 남짓으로 보이게
    items.forEach(({ g }) => { g.style.borderWidth = b + 'px'; });
    frame.style.borderWidth = (2 / S) + 'px'; frame.style.borderRadius = (8 / S) + 'px';
    const tx = X + (W0 + 8) * S + 10;
    tagF.style.left = tagS.style.left = tx + 'px';
    tagS.style.top = (Y + (sm.y + st.y + st.h / 2) * S) + 'px';
  }

  function draw(t) {
    const y = yAt(t);
    frame.style.top = y + 'px';
    tagF.style.top = (Y + (y + 14) * S) + 'px';
    for (const { m, img } of items) {
      const v = Math.max(0, Math.min(m.y + m.h, y + LENS) - Math.max(m.y, y));
      const p = clamp(v / Math.min(m.h, 90));
      img.style.opacity = p * p * (3 - 2 * p);
    }
    const sv = Math.max(0, Math.min(sm.y + st.y + st.h, y + LENS) - Math.max(sm.y + st.y, y)) > 0;
    fx.classList.toggle('run', sv);
    tagS.classList.toggle('off', !sv);
    tagS.textContent = sv ? '상태창 움직이는 중' : '상태창 멈춤';
    const tt = t % LOOP, beat = tt > 2600 && tt < 6400 ? 1 : 0;
    beats.forEach((li, i) => li.classList.toggle('on', i === beat));
  }

  let now = 0, last = 0, raf = 0, seen = true;
  const frameFn = ts => { now += Math.min(50, Math.max(0, ts - last)); last = ts; draw(now); raf = requestAnimationFrame(frameFn); };
  const play = () => { cancelAnimationFrame(raf); if (!seen || document.hidden || reduce.matches) return; last = performance.now(); raf = requestAnimationFrame(frameFn); };
  const pause = () => cancelAnimationFrame(raf);

  function start() {
    place(); hero.classList.add('is-live');
    const at = new URLSearchParams(location.search).get('t');
    if (at !== null) { pause(); now = +at || 0; draw(now); return; }
    if (reduce.matches) { pause(); now = 4200; draw(now); beats.forEach(b => b.classList.add('on')); return; }   // 움직임 줄이기: 상태창이 화면 안에 든 한 장면으로 멈춤
    draw(now); play();
  }
  new IntersectionObserver(es => { seen = es[0].isIntersecting; seen ? play() : pause(); }).observe(band);
  document.addEventListener('visibilitychange', () => document.hidden ? pause() : play());
  addEventListener('resize', () => { place(); draw(now); });
  reduce.addEventListener?.('change', start);
  window.breezeScene = { seek: t => { pause(); now = t; draw(now); }, play, pause, get duration() { return LOOP; }, get time() { return now; } };
  start();
})();
